package com.grydfynd;

import com.github.tomakehurst.wiremock.client.WireMock;
import com.github.tomakehurst.wiremock.junit5.WireMockExtension;
import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.enums.RoleType;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.booking.dto.CreateHoldRequest;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.enums.ActorType;
import com.grydfynd.booking.service.BookingHoldService;
import com.grydfynd.inventory.entity.InventoryReservation;
import com.grydfynd.inventory.enums.ReservationStatus;
import com.grydfynd.inventory.repository.InventoryReservationRepository;
import com.grydfynd.payment.entity.PaymentCompensation;
import com.grydfynd.payment.entity.PaymentRecord;
import com.grydfynd.payment.entity.ReconciliationWork;
import com.grydfynd.payment.entity.Refund;
import com.grydfynd.payment.enums.*;
import com.grydfynd.payment.gateway.GatewayPaymentDetails;
import com.grydfynd.payment.gateway.GatewayPaymentStatus;
import com.grydfynd.payment.repository.*;
import com.grydfynd.payment.service.*;
import com.grydfynd.tenant.entity.Tenant;
import com.grydfynd.tenant.entity.TenantMembership;
import com.grydfynd.tenant.repository.TenantMembershipRepository;
import com.grydfynd.tenant.repository.TenantRepository;
import com.grydfynd.venue.entity.*;
import com.grydfynd.venue.enums.GroundType;
import com.grydfynd.venue.enums.PricingRuleType;
import com.grydfynd.venue.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.wireMockConfig;
import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@ActiveProfiles("test")
class RefundPostgresConcurrencyAndReconciliationIntegrationTest {

    private static final String APP_ID = "cf_test_conc_app";
    private static final String SECRET_KEY = "cf_test_conc_secret_123";
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    @RegisterExtension
    static WireMockExtension wireMock = WireMockExtension.newInstance()
            .options(wireMockConfig().dynamicPort())
            .build();

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("grydfynd.payment.gateway-enabled", () -> "true");
        registry.add("grydfynd.payment.simulated-gateway-enabled", () -> "false");
        registry.add("grydfynd.payment.cashfree.mode", () -> "sandbox");
        registry.add("grydfynd.payment.cashfree.base-url", () -> wireMock.baseUrl());
        registry.add("grydfynd.payment.cashfree.api-version", () -> "2025-01-01");
        registry.add("grydfynd.payment.cashfree.app-id", () -> APP_ID);
        registry.add("grydfynd.payment.cashfree.secret-key", () -> SECRET_KEY);
        registry.add("grydfynd.payment.cashfree.webhook-secret", () -> SECRET_KEY);
        registry.add("grydfynd.payment.reconciliation-initial-delay-seconds", () -> "1");
        registry.add("grydfynd.payment.reconciliation-lease-seconds", () -> "5");
        registry.add("grydfynd.payment.reconciliation-max-attempts", () -> "2");
    }

    @Autowired private UserRepository userRepository;
    @Autowired private TenantRepository tenantRepository;
    @Autowired private TenantMembershipRepository membershipRepository;
    @Autowired private SportRepository sportRepository;
    @Autowired private VenueRepository venueRepository;
    @Autowired private GroundRepository groundRepository;
    @Autowired private OperatingHoursRepository operatingHoursRepository;
    @Autowired private PricingRuleRepository pricingRuleRepository;
    @Autowired private BookingHoldService bookingHoldService;
    @Autowired private InventoryReservationRepository reservationRepository;
    @Autowired private PaymentOrderService paymentOrderService;
    @Autowired private PaymentOrchestrationService paymentOrchestrationService;
    @Autowired private PaymentRecordRepository paymentRecordRepository;
    @Autowired private RefundRepository refundRepository;
    @Autowired private PaymentCompensationRepository compensationRepository;
    @Autowired private ReconciliationWorkRepository workRepository;
    @Autowired private ReconciliationCaseRepository caseRepository;
    @Autowired private RefundOrchestrationService refundOrchestrationService;
    @Autowired private ReconciliationClaimService claimService;
    @Autowired private ReconciliationWorker reconciliationWorker;

    private User owner;
    private User customer;
    private Tenant tenant;
    private Ground ground;
    private LocalDate openDay;

    @BeforeEach
    void setUp() {
        wireMock.resetAll();
        String sfx = UUID.randomUUID().toString().substring(0, 8);

        owner = createUser("conc-owner-" + sfx + "@test.com", "Conc Owner", Set.of(RoleType.VENUE_OWNER));
        customer = createUser("conc-cust-" + sfx + "@test.com", "Conc Cust", Set.of(RoleType.CUSTOMER));

        tenant = tenantRepository.save(new Tenant(owner, "Conc Turf " + sfx, "c@" + sfx + ".com", "9999999999", "Chennai", "TN"));
        membershipRepository.save(new TenantMembership(tenant, owner, RoleType.VENUE_OWNER));

        Sport football = sportRepository.findByCodeIgnoreCase("FOOTBALL").orElseThrow();
        Venue venue = venueRepository.save(new Venue(
                tenant, "Conc Venue " + sfx, "conc-" + sfx, "Desc",
                "Street 1", null, "Chennai", "TN", "600001",
                null, null, null, null, "Asia/Kolkata"
        ));
        ground = groundRepository.save(new Ground(venue, tenant, football, "Conc Ground " + sfx, null, GroundType.OUTDOOR, "FIFA Turf", 10));

        openDay = LocalDate.now(IST).plusDays(5);
        while (openDay.getDayOfWeek() == DayOfWeek.SUNDAY) {
            openDay = openDay.plusDays(1);
        }
        for (short dow = 1; dow <= 6; dow++) {
            operatingHoursRepository.save(new OperatingHours(venue, null, dow, LocalTime.of(6, 0), LocalTime.of(22, 0), false));
        }

        pricingRuleRepository.save(new PricingRule(
                ground, football, "Standard 1000", PricingRuleType.REGULAR, null,
                LocalTime.of(6, 0), LocalTime.of(22, 0), 100000, 0
        ));
    }

    @Test
    void concurrentPartialRefunds_cannotExceedPaymentRecordBalance() throws Exception {
        BookingDetails booking = createHoldFor(customer, 9);

        String gwOrder = "order_conc_" + UUID.randomUUID().toString().substring(0, 6);
        String gwPay = "pay_conc_" + UUID.randomUUID().toString().substring(0, 6);
        wireMock.stubFor(WireMock.post(urlEqualTo("/orders"))
                .willReturn(okJson("{\"order_id\":\"" + gwOrder + "\",\"payment_session_id\":\"sess_conc_1\",\"order_amount\":1000.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}")));
        var orderRes = paymentOrderService.createOrder(booking.getId(), customer.getId(), "ord-conc-1");

        paymentOrchestrationService.recordCapturedPayment(
                orderRes.attemptId(),
                new GatewayPaymentDetails("CASHFREE", gwPay, gwOrder, 100000, "INR",
                        GatewayPaymentStatus.CAPTURED, "upi", null, null, Instant.now(), "{}"),
                null,
                ActorType.USER,
                customer.getId(),
                "CONC_TEST"
        );
        PaymentRecord pr = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(booking.getId()).get(0);

        int threads = 5;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger createdSuccess = new AtomicInteger(0);
        AtomicInteger rejected = new AtomicInteger(0);

        List<Future<?>> futures = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            final int idx = i;
            futures.add(pool.submit(() -> {
                ready.countDown();
                start.await();
                try {
                    refundOrchestrationService.createAndDispatchGatewayRefund(
                            tenant.getId(),
                            booking.getId(),
                            pr.getId(),
                            60000,
                            RefundReason.APPROVED_PARTIAL_REFUND,
                            "Thread " + idx,
                            "conc-k-" + idx,
                            owner.getId(),
                            false
                    );
                    createdSuccess.incrementAndGet();
                } catch (Exception ex) {
                    rejected.incrementAndGet();
                }
                return null;
            }));
        }
        ready.await(5, TimeUnit.SECONDS);
        start.countDown();
        for (Future<?> f : futures) {
            f.get(15, TimeUnit.SECONDS);
        }
        pool.shutdownNow();

        assertThat(createdSuccess.get()).isEqualTo(1);
        assertThat(rejected.get()).isEqualTo(4);
        int reserved = refundRepository.sumReservedAndProcessedByPaymentRecordId(pr.getId());
        assertThat(reserved).isEqualTo(60000);
    }

    @Test
    void lateCaptureAfterExpiry_resolvesCompensationAutomaticallyViaWorker_withoutSlotResurrection() throws Exception {
        BookingDetails booking = createHoldFor(customer, 11);

        String gwOrder = "order_late_" + UUID.randomUUID().toString().substring(0, 6);
        String gwPay = "pay_late_" + UUID.randomUUID().toString().substring(0, 6);
        wireMock.stubFor(WireMock.post(urlEqualTo("/orders"))
                .willReturn(okJson("{\"order_id\":\"" + gwOrder + "\",\"payment_session_id\":\"sess_late_1\",\"order_amount\":1000.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}")));
        var orderRes = paymentOrderService.createOrder(booking.getId(), customer.getId(), "ord-late-1");

        InventoryReservation res = reservationRepository.findById(booking.getReservation().getId()).orElseThrow();
        res.setReservationStatus(ReservationStatus.EXPIRED);
        res.setExpiresAt(null);
        res.setPaymentDeadlineAt(null);
        reservationRepository.save(res);

        paymentOrchestrationService.recordCapturedPayment(
                orderRes.attemptId(),
                new GatewayPaymentDetails("CASHFREE", gwPay, gwOrder, 100000, "INR",
                        GatewayPaymentStatus.CAPTURED, "upi", null, null, Instant.now(), "{}"),
                null,
                ActorType.WEBHOOK,
                null,
                "WEBHOOK:PAYMENT_SUCCESS_WEBHOOK"
        );

        InventoryReservation afterLate = reservationRepository.findById(res.getId()).orElseThrow();
        assertThat(afterLate.getReservationStatus()).isEqualTo(ReservationStatus.EXPIRED);

        PaymentCompensation comp = compensationRepository.findAllByBookingIdOrderByCreatedAtDesc(booking.getId()).get(0);
        assertThat(comp.getStatus()).isEqualTo(CompensationStatus.REQUIRED);

        ReconciliationWork work = workRepository.findByWorkTypeAndResourceIdAndStatusIn(
                ReconciliationWorkType.COMPENSATION_EXECUTION,
                comp.getId(),
                List.of(ReconciliationWorkStatus.PENDING, ReconciliationWorkStatus.PROCESSING)
        ).orElseThrow();
        work.setNextAttemptAt(Instant.now().minusSeconds(86400));
        workRepository.save(work);

        String gwCompRefundId = "1559" + UUID.randomUUID().toString().substring(0, 4);
        wireMock.stubFor(WireMock.post(urlEqualTo("/orders/" + gwOrder + "/refunds"))
                .willReturn(okJson("{\"cf_refund_id\":\"" + gwCompRefundId + "\",\"cf_payment_id\":\"" + gwPay
                        + "\",\"order_id\":\"" + gwOrder + "\",\"refund_id\":\"RFND-COMP\",\"refund_amount\":1000.00,\"refund_currency\":\"INR\",\"refund_status\":\"SUCCESS\"}")));

        int processed = reconciliationWorker.processBatch();
        assertThat(processed).isGreaterThanOrEqualTo(1);

        PaymentCompensation resolvedComp = compensationRepository.findById(comp.getId()).orElseThrow();
        assertThat(resolvedComp.getStatus()).isEqualTo(CompensationStatus.COMPLETED);
        assertThat(resolvedComp.getRefund()).isNotNull();
        Refund compRefund = refundRepository.findById(resolvedComp.getRefund().getId()).orElseThrow();
        assertThat(compRefund.getAmountPaise()).isEqualTo(100000);
        assertThat(compRefund.getRefundStatus()).isEqualTo(RefundStatus.PROCESSED);
        assertThat(reservationRepository.findById(res.getId()).orElseThrow().getReservationStatus())
                .isEqualTo(ReservationStatus.EXPIRED);
    }

    @Test
    void skipLockedLeaseClaiming_noDoubleClaim_staleLeaseReclaim_andRetryExhaustionManualReview() throws Exception {
        BookingDetails booking = createHoldFor(customer, 15);

        String gwOrder = "order_ls_" + UUID.randomUUID().toString().substring(0, 6);
        String gwPay = "pay_ls_" + UUID.randomUUID().toString().substring(0, 6);
        wireMock.stubFor(WireMock.post(urlEqualTo("/orders"))
                .willReturn(okJson("{\"order_id\":\"" + gwOrder + "\",\"payment_session_id\":\"sess_ls_1\",\"order_amount\":1000.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}")));
        var orderRes = paymentOrderService.createOrder(booking.getId(), customer.getId(), "ord-ls-1");
        paymentOrchestrationService.recordCapturedPayment(
                orderRes.attemptId(),
                new GatewayPaymentDetails("CASHFREE", gwPay, gwOrder, 100000, "INR",
                        GatewayPaymentStatus.CAPTURED, "upi", null, null, Instant.now(), "{}"),
                null, ActorType.USER, customer.getId(), "LEASE_TEST"
        );
        PaymentRecord pr = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(booking.getId()).get(0);

        Refund pending = refundOrchestrationService.createAndDispatchGatewayRefund(
                tenant.getId(), booking.getId(), pr.getId(), 50000,
                RefundReason.APPROVED_PARTIAL_REFUND, "Lease test", "ls-k-1", owner.getId(), false
        );

        ReconciliationWork w = workRepository.findByWorkTypeAndResourceIdAndStatusIn(
                ReconciliationWorkType.REFUND_DISPATCH, pending.getId(), List.of(ReconciliationWorkStatus.PENDING)
        ).orElseThrow();
        w.setNextAttemptAt(Instant.now().minusSeconds(86400));
        workRepository.save(w);

        var batchA = claimService.claimBatch("worker-A", 10);
        assertThat(batchA).extracting(ReconciliationClaimService.ClaimedWork::workId).contains(w.getId());
        var batchB = claimService.claimBatch("worker-B", 10);
        assertThat(batchB).extracting(ReconciliationClaimService.ClaimedWork::workId).doesNotContain(w.getId());

        ReconciliationWork locked = workRepository.findById(w.getId()).orElseThrow();
        locked.setLeaseExpiresAt(Instant.now().minusSeconds(10));
        workRepository.save(locked);

        var batchC = claimService.claimBatch("worker-C", 10);
        var reclaimed = batchC.stream().filter(c -> c.workId().equals(w.getId())).findFirst().orElseThrow();
        assertThat(reclaimed.attemptCount()).isEqualTo(2);

        claimService.handleRetryOrExhaustion(w.getId(), reclaimed.claimToken(), "TIMEOUT", "Exhausted", false);

        ReconciliationWork afterExhaust = workRepository.findById(w.getId()).orElseThrow();
        assertThat(afterExhaust.getStatus()).isEqualTo(ReconciliationWorkStatus.MANUAL_REVIEW);
        assertThat(caseRepository.findByReconciliationWorkIdAndStatusIn(
                w.getId(), List.of(ReconciliationCaseStatus.OPEN)
        )).isPresent();
    }

    private BookingDetails createHoldFor(User user, int startHourIst) {
        CreateHoldRequest req = new CreateHoldRequest();
        req.setGroundId(ground.getId());
        req.setStartTime(ZonedDateTime.of(openDay, LocalTime.of(startHourIst, 0), IST).toInstant());
        req.setEndTime(ZonedDateTime.of(openDay, LocalTime.of(startHourIst + 1, 0), IST).toInstant());
        return bookingHoldService.createHold(req, user.getId(), UUID.randomUUID().toString());
    }

    private User createUser(String email, String name, Set<RoleType> roles) {
        User u = new User(email, name, "hash");
        u.getGlobalRoles().addAll(roles);
        return userRepository.save(u);
    }
}
