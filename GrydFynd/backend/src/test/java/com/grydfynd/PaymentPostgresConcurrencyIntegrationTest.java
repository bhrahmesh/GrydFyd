package com.grydfynd;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.junit5.WireMockExtension;
import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.enums.RoleType;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.auth.security.JwtService;
import com.grydfynd.booking.dto.CreateHoldRequest;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.enums.ActorType;
import com.grydfynd.booking.enums.BookingSource;
import com.grydfynd.booking.repository.BookingDetailsRepository;
import com.grydfynd.booking.service.BookingCancellationService;
import com.grydfynd.booking.service.BookingHoldService;
import com.grydfynd.booking.service.ReservationExpiryService;
import com.grydfynd.inventory.entity.InventoryReservation;
import com.grydfynd.inventory.enums.ReservationStatus;
import com.grydfynd.inventory.repository.InventoryReservationRepository;
import com.grydfynd.payment.dto.RecordOfflinePaymentRequest;
import com.grydfynd.payment.entity.PaymentAttempt;
import com.grydfynd.payment.entity.PaymentCompensation;
import com.grydfynd.payment.entity.PaymentRecord;
import com.grydfynd.payment.enums.BookingPaymentOutcome;
import com.grydfynd.payment.enums.CompensationStatus;
import com.grydfynd.payment.enums.CompensationType;
import com.grydfynd.payment.enums.PaymentMethod;
import com.grydfynd.payment.enums.PaymentVerificationType;
import com.grydfynd.payment.gateway.GatewayPaymentDetails;
import com.grydfynd.payment.gateway.GatewayPaymentStatus;
import com.grydfynd.payment.gateway.HmacSignatureVerifier;
import com.grydfynd.payment.repository.PaymentAttemptRepository;
import com.grydfynd.payment.repository.PaymentCompensationRepository;
import com.grydfynd.payment.repository.PaymentRecordRepository;
import com.grydfynd.payment.service.OfflinePaymentService;
import com.grydfynd.payment.service.PaymentOrchestrationService;
import com.grydfynd.pos.dto.AssistedBookingResponse;
import com.grydfynd.pos.dto.CreateAssistedBookingRequest;
import com.grydfynd.pos.service.AssistedBookingService;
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
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static com.github.tomakehurst.wiremock.client.WireMock.*;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.wireMockConfig;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PaymentPostgresConcurrencyIntegrationTest {

    private static final String APP_ID = "cf_test_conc_app";
    private static final String SECRET_KEY = "cf_test_conc_secret_123456";
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    @RegisterExtension
    static WireMockExtension wireMock = WireMockExtension.newInstance()
            .options(wireMockConfig().dynamicPort())
            .build();

    @DynamicPropertySource
    static void overrideGatewayProps(DynamicPropertyRegistry registry) {
        registry.add("grydfynd.payment.gateway-enabled", () -> "true");
        registry.add("grydfynd.payment.simulated-gateway-enabled", () -> "false");
        registry.add("grydfynd.payment.cashfree.mode", () -> "sandbox");
        registry.add("grydfynd.payment.cashfree.base-url", () -> wireMock.baseUrl());
        registry.add("grydfynd.payment.cashfree.api-version", () -> "2025-01-01");
        registry.add("grydfynd.payment.cashfree.app-id", () -> APP_ID);
        registry.add("grydfynd.payment.cashfree.secret-key", () -> SECRET_KEY);
        registry.add("grydfynd.payment.cashfree.webhook-secret", () -> SECRET_KEY);
        registry.add("grydfynd.payment.max-payment-pending-extension-minutes", () -> "5");
        registry.add("grydfynd.payment.payment-order-validity-minutes", () -> "5");
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private JwtService jwtService;
    @Autowired private UserRepository userRepository;
    @Autowired private TenantRepository tenantRepository;
    @Autowired private TenantMembershipRepository membershipRepository;
    @Autowired private VenueRepository venueRepository;
    @Autowired private GroundRepository groundRepository;
    @Autowired private SportRepository sportRepository;
    @Autowired private OperatingHoursRepository operatingHoursRepository;
    @Autowired private PricingRuleRepository pricingRuleRepository;
    @Autowired private BookingHoldService holdService;
    @Autowired private BookingCancellationService cancellationService;
    @Autowired private AssistedBookingService assistedBookingService;
    @Autowired private OfflinePaymentService offlinePaymentService;
    @Autowired private ReservationExpiryService expiryService;
    @Autowired private PaymentOrchestrationService orchestrationService;
    @Autowired private BookingDetailsRepository bookingDetailsRepository;
    @Autowired private InventoryReservationRepository reservationRepository;
    @Autowired private PaymentAttemptRepository attemptRepository;
    @Autowired private PaymentRecordRepository paymentRecordRepository;
    @Autowired private PaymentCompensationRepository compensationRepository;

    private User owner;
    private User customerA;
    private User customerB;
    private Tenant tenant;
    private Ground ground;
    private LocalDate openDay;
    private String tokA;

    @BeforeEach
    void setUp() {
        wireMock.resetAll();
        String sfx = UUID.randomUUID().toString().substring(0, 8);
        owner = createUser("pc-own-" + sfx + "@test.in", "Conc Owner", Set.of(RoleType.VENUE_OWNER));
        customerA = createUser("pc-ca-" + sfx + "@test.in", "Conc Player A", Set.of(RoleType.CUSTOMER));
        customerB = createUser("pc-cb-" + sfx + "@test.in", "Conc Player B", Set.of(RoleType.CUSTOMER));

        tenant = tenantRepository.save(new Tenant(owner, "Conc Arena " + sfx, "pc@test.in", null, "Bengaluru", "Karnataka"));
        TenantMembership ownMem = new TenantMembership(tenant, owner, RoleType.VENUE_OWNER);
        ownMem.setCanCollectOfflinePayments(true);
        membershipRepository.save(ownMem);

        Venue venue = venueRepository.save(new Venue(
                tenant, "Conc Turf " + sfx, "conc-" + sfx, "Desc",
                "Main Road", null, "Bengaluru", "Karnataka", "560001",
                null, null, null, null, "Asia/Kolkata"
        ));

        Sport sport = sportRepository.findByCodeIgnoreCase("FOOTBALL").orElseThrow();
        ground = groundRepository.save(new Ground(venue, tenant, sport, "Pitch A " + sfx, null, GroundType.OUTDOOR, "Turf", 10));

        openDay = LocalDate.now(IST).plusDays(9);
        while (openDay.getDayOfWeek() == DayOfWeek.SUNDAY) {
            openDay = openDay.plusDays(1);
        }
        for (short dow = 1; dow <= 6; dow++) {
            operatingHoursRepository.save(new OperatingHours(venue, null, dow, LocalTime.of(6, 0), LocalTime.of(22, 0), false));
        }

        pricingRuleRepository.save(new PricingRule(
                ground, sport, "Standard 1500", PricingRuleType.REGULAR, null,
                LocalTime.of(6, 0), LocalTime.of(22, 0), 150000, 0
        ));

        tokA = jwtService.generateAccessToken(customerA);
    }

    @Test
    void concurrentOrderCreation_sameBooking_preservesBoundedDeadlineAndSingleActiveStatus() throws Exception {
        BookingDetails hold = createHoldFor(customerA, 8);
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("{\"order_id\":\"cf_order_conc_shared_" + UUID.randomUUID().toString().substring(0, 6) + "\",\"payment_session_id\":\"sess_shared_1\",\"order_amount\":1500.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}")));

        int threads = 6;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger successCount = new AtomicInteger();

        List<Future<?>> futures = new ArrayList<>();
        for (int i = 0; i < threads; i++) {
            futures.add(pool.submit(() -> {
                ready.countDown();
                start.await();
                MvcResult res = mockMvc.perform(post("/api/v1/payments/orders")
                                .header("Authorization", "Bearer " + tokA)
                                .header("Idempotency-Key", "shared-conc-key")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(objectMapper.writeValueAsString(Map.of("bookingId", hold.getId()))))
                        .andReturn();
                if (res.getResponse().getStatus() == 201) {
                    successCount.incrementAndGet();
                }
                return null;
            }));
        }

        ready.await(5, TimeUnit.SECONDS);
        start.countDown();
        for (Future<?> f : futures) {
            f.get(15, TimeUnit.SECONDS);
        }
        pool.shutdown();

        List<PaymentAttempt> attempts = attemptRepository.findAllByBookingIdOrderByCreatedAtDesc(hold.getId());
        assertThat(attempts).hasSize(1);
        assertThat(successCount.get()).isGreaterThanOrEqualTo(1);
        InventoryReservation res = reservationRepository.findById(hold.getReservation().getId()).orElseThrow();
        assertThat(res.getReservationStatus()).isEqualTo(ReservationStatus.PAYMENT_PENDING);
        assertThat(res.getPaymentDeadlineAt()).isBeforeOrEqualTo(res.getOriginalExpiresAt().plusSeconds(5 * 60L));
    }

    @Test
    void callbackVsWebhook_racingSamePayment_recordsExactlyOnePaymentAndZeroCompensation() throws Exception {
        BookingDetails hold = createHoldFor(customerA, 9);
        String orderId = "order_race_" + UUID.randomUUID().toString().substring(0, 8);
        String paymentId = "pay_race_" + UUID.randomUUID().toString().substring(0, 8);

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("{\"order_id\":\"%s\",\"payment_session_id\":\"sess_race_1\",\"order_amount\":1500.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}".formatted(orderId))));

        MvcResult created = mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA)
                        .header("Idempotency-Key", "race-cb-wh")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", hold.getId()))))
                .andExpect(status().isCreated())
                .andReturn();
        String attemptId = objectMapper.readTree(created.getResponse().getContentAsString()).path("attemptId").asText();

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("[{\"cf_payment_id\":\"" + paymentId + "\",\"order_id\":\"" + orderId + "\",\"payment_amount\":1500.00,\"payment_currency\":\"INR\",\"payment_status\":\"SUCCESS\",\"is_captured\":true,\"payment_group\":\"upi\"}]")));

        String ts = "1733050000000";
        String webhookBody = """
                {"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"order":{"order_id":"%s","order_amount":1500.00,"order_currency":"INR"},"payment":{"cf_payment_id":"%s","payment_status":"SUCCESS","payment_amount":1500.00,"payment_currency":"INR","payment_group":"upi"}}}
                """.formatted(orderId, paymentId).trim();
        String webhookSig = HmacSignatureVerifier.computeHmacSha256Base64(ts + webhookBody, SECRET_KEY);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch fire = new CountDownLatch(1);

        Future<Integer> cbFuture = pool.submit(() -> {
            ready.countDown();
            fire.await();
            return mockMvc.perform(post("/api/v1/payments/verify")
                            .header("Authorization", "Bearer " + tokA)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "bookingId", hold.getId(),
                                    "attemptId", attemptId,
                                    "gatewayOrderId", orderId))))
                    .andReturn().getResponse().getStatus();
        });

        Future<Integer> whFuture = pool.submit(() -> {
            ready.countDown();
            fire.await();
            return mockMvc.perform(post("/api/v1/webhooks/cashfree")
                            .header("x-webhook-signature", webhookSig)
                            .header("x-webhook-timestamp", ts)
                            .header("x-idempotency-key", "evt_race_" + paymentId)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(webhookBody))
                    .andReturn().getResponse().getStatus();
        });

        ready.await(5, TimeUnit.SECONDS);
        fire.countDown();
        assertThat(cbFuture.get(15, TimeUnit.SECONDS)).isEqualTo(200);
        assertThat(whFuture.get(15, TimeUnit.SECONDS)).isEqualTo(200);
        pool.shutdown();

        assertThat(paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(hold.getId())).hasSize(1);
        assertThat(compensationRepository.findAllByBookingIdOrderByCreatedAtDesc(hold.getId())).isEmpty();
        assertThat(reservationRepository.findById(hold.getReservation().getId()).orElseThrow().getReservationStatus())
                .isEqualTo(ReservationStatus.CONFIRMED);
        assertThat(bookingDetailsRepository.findById(hold.getId()).orElseThrow().getPaymentOutcome())
                .isEqualTo(BookingPaymentOutcome.CAPTURED);
    }

    @Test
    void concurrentDuplicatePaymentEvents_distinctPaymentIds_queuesCompensation() throws Exception {
        BookingDetails hold = createHoldFor(customerA, 10);
        String order1 = "order_dup1_" + UUID.randomUUID().toString().substring(0, 6);
        String order2 = "order_dup2_" + UUID.randomUUID().toString().substring(0, 6);
        String pay1 = "pay_dup1_" + UUID.randomUUID().toString().substring(0, 6);
        String pay2 = "pay_dup2_" + UUID.randomUUID().toString().substring(0, 6);

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .inScenario("dupOrders").whenScenarioStateIs("Started")
                .willSetStateTo("second")
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("{\"order_id\":\"%s\",\"payment_session_id\":\"sess_dup_1\",\"order_amount\":1500.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}".formatted(order1))));
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .inScenario("dupOrders").whenScenarioStateIs("second")
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("{\"order_id\":\"%s\",\"payment_session_id\":\"sess_dup_2\",\"order_amount\":1500.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}".formatted(order2))));

        MvcResult r1 = mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA).header("Idempotency-Key", "dup-k1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", hold.getId()))))
                .andExpect(status().isCreated()).andReturn();
        MvcResult r2 = mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA).header("Idempotency-Key", "dup-k2")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", hold.getId()))))
                .andExpect(status().isCreated()).andReturn();

        UUID att1 = UUID.fromString(objectMapper.readTree(r1.getResponse().getContentAsString()).path("attemptId").asText());
        UUID att2 = UUID.fromString(objectMapper.readTree(r2.getResponse().getContentAsString()).path("attemptId").asText());

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch fire = new CountDownLatch(1);

        Future<?> f1 = pool.submit(() -> {
            ready.countDown();
            fire.await();
            orchestrationService.recordCapturedPayment(att1,
                    new GatewayPaymentDetails("CASHFREE", pay1, order1, 150000, "INR",
                            GatewayPaymentStatus.CAPTURED, "upi", null, null, Instant.now(), "{}"),
                    null, ActorType.WEBHOOK, null, "TEST_DUP_1");
            return null;
        });
        Future<?> f2 = pool.submit(() -> {
            ready.countDown();
            fire.await();
            orchestrationService.recordCapturedPayment(att2,
                    new GatewayPaymentDetails("CASHFREE", pay2, order2, 150000, "INR",
                            GatewayPaymentStatus.CAPTURED, "card", null, null, Instant.now(), "{}"),
                    null, ActorType.WEBHOOK, null, "TEST_DUP_2");
            return null;
        });

        ready.await(5, TimeUnit.SECONDS);
        fire.countDown();
        f1.get(15, TimeUnit.SECONDS);
        f2.get(15, TimeUnit.SECONDS);
        pool.shutdown();

        List<PaymentRecord> records = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(hold.getId());
        assertThat(records).hasSize(2);
        List<PaymentCompensation> comps = compensationRepository.findAllByBookingIdOrderByCreatedAtDesc(hold.getId());
        assertThat(comps).hasSize(1);
        assertThat(comps.get(0).getCompensationType()).isEqualTo(CompensationType.DUPLICATE_CAPTURE);
        assertThat(comps.get(0).getStatus()).isEqualTo(CompensationStatus.REQUIRED);
        assertThat(reservationRepository.findById(hold.getReservation().getId()).orElseThrow().getReservationStatus())
                .isEqualTo(ReservationStatus.CONFIRMED);
        assertThat(bookingDetailsRepository.findById(hold.getId()).orElseThrow().getPaymentOutcome())
                .isEqualTo(BookingPaymentOutcome.CONFLICT_REFUND_REQUIRED);
    }

    @Test
    void lateCaptureAfterExpiry_whenReallocated_andWhenStillAvailable_neverAutoReacquires_andQueuesCompensation() throws Exception {
        BookingDetails holdA = createHoldFor(customerA, 11);
        String orderA = "order_late_re_" + UUID.randomUUID().toString().substring(0, 6);
        String payA = "pay_late_re_" + UUID.randomUUID().toString().substring(0, 6);
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("{\"order_id\":\"%s\",\"payment_session_id\":\"sess_late_a\",\"order_amount\":1500.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}".formatted(orderA))));
        mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA).header("Idempotency-Key", "late-a")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", holdA.getId()))))
                .andExpect(status().isCreated());

        InventoryReservation resA = reservationRepository.findById(holdA.getReservation().getId()).orElseThrow();
        resA.setOriginalExpiresAt(Instant.now().minusSeconds(600));
        resA.setPaymentDeadlineAt(Instant.now().minusSeconds(60));
        resA.setExpiresAt(Instant.now().minusSeconds(60));
        reservationRepository.save(resA);
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderA + "/payments"))
                .willReturn(aResponse().withStatus(503)));

        expiryService.expireStaleHolds();
        assertThat(reservationRepository.findById(resA.getId()).orElseThrow().getReservationStatus())
                .isEqualTo(ReservationStatus.EXPIRED);

        AssistedBookingResponse posB = assistedBookingService.createAssistedBooking(
                tenant.getId(), owner.getId(),
                posRequest(11, customerB.getFullName(), "9876500001"),
                "pos-b-" + UUID.randomUUID());

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderA + "/payments"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("[{\"cf_payment_id\":\"%s\",\"order_id\":\"%s\",\"payment_amount\":1500.00,\"payment_currency\":\"INR\",\"payment_status\":\"SUCCESS\",\"is_captured\":true}]".formatted(payA, orderA))));
        sendWebhook(orderA, payA, "evt_late_re_" + payA);

        assertThat(reservationRepository.findById(resA.getId()).orElseThrow().getReservationStatus())
                .isEqualTo(ReservationStatus.EXPIRED);
        assertThat(reservationRepository.findById(posB.getReservationId()).orElseThrow().getReservationStatus())
                .isEqualTo(ReservationStatus.CONFIRMED);
        assertThat(compensationRepository.findAllByBookingIdOrderByCreatedAtDesc(holdA.getId()))
                .singleElement()
                .satisfies(c -> assertThat(c.getCompensationType()).isEqualTo(CompensationType.LATE_CAPTURE_AFTER_EXPIRY));

        BookingDetails holdFree = createHoldFor(customerA, 13);
        String orderFree = "order_late_free_" + UUID.randomUUID().toString().substring(0, 6);
        String payFree = "pay_late_free_" + UUID.randomUUID().toString().substring(0, 6);
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("{\"order_id\":\"%s\",\"payment_session_id\":\"sess_late_free\",\"order_amount\":1500.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}".formatted(orderFree))));
        mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA).header("Idempotency-Key", "late-free")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", holdFree.getId()))))
                .andExpect(status().isCreated());

        InventoryReservation resFree = reservationRepository.findById(holdFree.getReservation().getId()).orElseThrow();
        resFree.setOriginalExpiresAt(Instant.now().minusSeconds(600));
        resFree.setPaymentDeadlineAt(Instant.now().minusSeconds(60));
        resFree.setExpiresAt(Instant.now().minusSeconds(60));
        reservationRepository.save(resFree);
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderFree + "/payments"))
                .willReturn(aResponse().withStatus(503)));
        expiryService.expireStaleHolds();

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderFree + "/payments"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("[{\"cf_payment_id\":\"%s\",\"order_id\":\"%s\",\"payment_amount\":1500.00,\"payment_currency\":\"INR\",\"payment_status\":\"SUCCESS\",\"is_captured\":true}]".formatted(payFree, orderFree))));
        sendWebhook(orderFree, payFree, "evt_late_free_" + payFree);

        assertThat(reservationRepository.findById(resFree.getId()).orElseThrow().getReservationStatus())
                .isEqualTo(ReservationStatus.EXPIRED);
        assertThat(bookingDetailsRepository.findById(holdFree.getId()).orElseThrow().getPaymentOutcome())
                .isEqualTo(BookingPaymentOutcome.CONFLICT_REFUND_REQUIRED);
        assertThat(paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(holdFree.getId()))
                .singleElement().satisfies(p -> assertThat(p.isLateCapture()).isTrue());
        assertThat(compensationRepository.findAllByBookingIdOrderByCreatedAtDesc(holdFree.getId()))
                .singleElement().satisfies(c -> assertThat(c.getCompensationType()).isEqualTo(CompensationType.LATE_CAPTURE_AFTER_EXPIRY));

        BookingDetails holdB = createHoldFor(customerB, 13);
        assertThat(holdB.getId()).isNotNull();
    }

    @Test
    void confirmationVsCancellation_andOnlineVsOfflineCollection() throws Exception {
        BookingDetails holdCan = createHoldFor(customerA, 15);
        String orderCan = "order_can_" + UUID.randomUUID().toString().substring(0, 6);
        String payCan = "pay_can_" + UUID.randomUUID().toString().substring(0, 6);
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("{\"order_id\":\"%s\",\"payment_session_id\":\"sess_can\",\"order_amount\":1500.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}".formatted(orderCan))));
        mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA).header("Idempotency-Key", "can-k1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", holdCan.getId()))))
                .andExpect(status().isCreated());

        cancellationService.cancelBooking(holdCan.getId(), customerA.getId(), "Cancelled before settlement");

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderCan + "/payments"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("[{\"cf_payment_id\":\"%s\",\"order_id\":\"%s\",\"payment_amount\":1500.00,\"payment_currency\":\"INR\",\"payment_status\":\"SUCCESS\",\"is_captured\":true}]".formatted(payCan, orderCan))));
        sendWebhook(orderCan, payCan, "evt_can_" + payCan);

        assertThat(reservationRepository.findById(holdCan.getReservation().getId()).orElseThrow().getReservationStatus())
                .isEqualTo(ReservationStatus.CANCELLED);
        assertThat(compensationRepository.findAllByBookingIdOrderByCreatedAtDesc(holdCan.getId()))
                .singleElement()
                .satisfies(c -> assertThat(c.getCompensationType()).isEqualTo(CompensationType.LATE_CAPTURE_AFTER_CANCELLATION));

        AssistedBookingResponse posBooked = assistedBookingService.createAssistedBooking(
                tenant.getId(), owner.getId(),
                posRequest(17, "Offline Walkin", "9876500002"),
                "pos-off-" + UUID.randomUUID());
        RecordOfflinePaymentRequest cashReq = new RecordOfflinePaymentRequest();
        cashReq.setMethod(PaymentMethod.CASH);
        cashReq.setAmountPaise(150000);
        cashReq.setCurrency("INR");
        offlinePaymentService.recordAdditionalPayment(
                tenant.getId(), posBooked.getBookingId(), owner.getId(), cashReq, "cash-full-" + UUID.randomUUID());

        String offSuffix = UUID.randomUUID().toString().substring(0, 8);
        String offOrderId = "order_off_race_" + offSuffix;
        String offPayId = "pay_off_race_" + offSuffix;

        PaymentAttempt lateOnlineAttempt = new PaymentAttempt();
        lateOnlineAttempt.setBooking(bookingDetailsRepository.findById(posBooked.getBookingId()).orElseThrow());
        lateOnlineAttempt.setReservation(reservationRepository.findById(posBooked.getReservationId()).orElseThrow());
        lateOnlineAttempt.setTenant(tenant);
        lateOnlineAttempt.setGatewayName("CASHFREE");
        lateOnlineAttempt.setGatewayOrderId(offOrderId);
        lateOnlineAttempt.setAmountPaise(150000);
        lateOnlineAttempt.setCurrency("INR");
        lateOnlineAttempt.setIdempotencyKey("off-race-" + offSuffix);
        lateOnlineAttempt = attemptRepository.save(lateOnlineAttempt);

        orchestrationService.recordCapturedPayment(
                lateOnlineAttempt.getId(),
                new GatewayPaymentDetails("CASHFREE", offPayId, offOrderId,
                        150000, "INR", GatewayPaymentStatus.CAPTURED, "upi", null, null, Instant.now(), "{}"),
                null, ActorType.WEBHOOK, null, "RACE_OFFLINE"
        );

        List<PaymentRecord> both = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(posBooked.getBookingId());
        assertThat(both).hasSize(2);
        assertThat(both).anySatisfy(p -> assertThat(p.getVerificationType()).isEqualTo(PaymentVerificationType.STAFF_RECORDED));
        assertThat(both).anySatisfy(p -> assertThat(p.getVerificationType()).isEqualTo(PaymentVerificationType.GATEWAY_VERIFIED));
        assertThat(compensationRepository.findAllByBookingIdOrderByCreatedAtDesc(posBooked.getBookingId()))
                .singleElement()
                .satisfies(c -> assertThat(c.getCompensationType()).isEqualTo(CompensationType.OVERPAYMENT_AFTER_CONFIRMED));
    }

    private void sendWebhook(String orderId, String paymentId, String eventId) throws Exception {
        String ts = "1733050000000";
        String body = """
                {"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"order":{"order_id":"%s","order_amount":1500.00,"order_currency":"INR"},"payment":{"cf_payment_id":"%s","payment_status":"SUCCESS","payment_amount":1500.00,"payment_currency":"INR","payment_group":"upi"}}}
                """.formatted(orderId, paymentId).trim();
        String sig = HmacSignatureVerifier.computeHmacSha256Base64(ts + body, SECRET_KEY);
        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-webhook-signature", sig)
                        .header("x-webhook-timestamp", ts)
                        .header("x-idempotency-key", eventId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk());
    }

    private CreateAssistedBookingRequest posRequest(int hourIst, String name, String phone) {
        CreateAssistedBookingRequest req = new CreateAssistedBookingRequest();
        req.setGroundId(ground.getId());
        req.setStartTime(ZonedDateTime.of(openDay, LocalTime.of(hourIst, 0), IST).toInstant());
        req.setEndTime(ZonedDateTime.of(openDay, LocalTime.of(hourIst + 1, 0), IST).toInstant());
        req.setSource(BookingSource.WALK_IN);
        CreateAssistedBookingRequest.CustomerInput ci = new CreateAssistedBookingRequest.CustomerInput();
        ci.setName(name);
        ci.setPhone(phone);
        req.setCustomer(ci);
        return req;
    }

    private BookingDetails createHoldFor(User user, int startHourIst) {
        CreateHoldRequest req = new CreateHoldRequest();
        req.setGroundId(ground.getId());
        req.setStartTime(ZonedDateTime.of(openDay, LocalTime.of(startHourIst, 0), IST).toInstant());
        req.setEndTime(ZonedDateTime.of(openDay, LocalTime.of(startHourIst + 1, 0), IST).toInstant());
        return holdService.createHold(req, user.getId(), UUID.randomUUID().toString());
    }

    private User createUser(String email, String name, Set<RoleType> roles) {
        User u = new User(email, name, "hash");
        u.getGlobalRoles().addAll(roles);
        return userRepository.save(u);
    }
}
