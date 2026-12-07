package com.grydfynd;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.client.WireMock;
import com.github.tomakehurst.wiremock.junit5.WireMockExtension;
import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.enums.RoleType;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.auth.security.JwtService;
import com.grydfynd.booking.dto.CreateHoldRequest;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.service.BookingHoldService;
import com.grydfynd.financial.commission.CommissionCalculationService;
import com.grydfynd.financial.commission.CommissionPolicyService;
import com.grydfynd.financial.commission.entity.CommissionPolicy;
import com.grydfynd.financial.commission.entity.CommissionSnapshot;
import com.grydfynd.financial.commission.enums.ApplicablePaymentSources;
import com.grydfynd.financial.commission.enums.CommissionRecognitionEvent;
import com.grydfynd.financial.commission.enums.CommissionSnapshotStatus;
import com.grydfynd.financial.commission.enums.RefundReversalPolicy;
import com.grydfynd.financial.commission.repository.CommissionSnapshotRepository;
import com.grydfynd.financial.ledger.entity.FinancialPostingEvent;
import com.grydfynd.financial.ledger.entity.LedgerEntry;
import com.grydfynd.financial.ledger.entity.LedgerTransaction;
import com.grydfynd.financial.ledger.enums.EntryDirection;
import com.grydfynd.financial.ledger.enums.FinancialPostingEventType;
import com.grydfynd.financial.ledger.enums.FinancialPostingStatus;
import com.grydfynd.financial.ledger.enums.LedgerTransactionType;
import com.grydfynd.financial.ledger.repository.FinancialPostingEventRepository;
import com.grydfynd.financial.ledger.repository.LedgerEntryRepository;
import com.grydfynd.financial.ledger.repository.LedgerTransactionRepository;
import com.grydfynd.financial.ledger.service.TrialBalanceService;
import com.grydfynd.financial.reconciliation.AccountingReconciliationService;
import com.grydfynd.financial.settlement.OwnerFinancialBalanceService;
import com.grydfynd.financial.settlement.entity.SettlementAccrual;
import com.grydfynd.financial.settlement.enums.SettlementEligibilityStatus;
import com.grydfynd.financial.settlement.repository.SettlementAccrualRepository;
import com.grydfynd.inventory.entity.InventoryReservation;
import com.grydfynd.inventory.enums.ReservationStatus;
import com.grydfynd.inventory.repository.InventoryReservationRepository;
import com.grydfynd.payment.entity.PaymentCompensation;
import com.grydfynd.payment.entity.PaymentCorrection;
import com.grydfynd.payment.entity.PaymentRecord;
import com.grydfynd.payment.enums.PaymentVerificationType;
import com.grydfynd.payment.gateway.HmacSignatureVerifier;
import com.grydfynd.payment.repository.PaymentCompensationRepository;
import com.grydfynd.payment.repository.PaymentCorrectionRepository;
import com.grydfynd.payment.repository.PaymentRecordRepository;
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

import static com.github.tomakehurst.wiremock.client.WireMock.*;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.wireMockConfig;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class FinancialAccountingAndCommissionIntegrationTest {

    private static final String APP_ID = "cf_test_fin_app";
    private static final String SECRET_KEY = "cf_test_fin_secret_123456";
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    @RegisterExtension
    static WireMockExtension wireMock = WireMockExtension.newInstance()
            .options(wireMockConfig().dynamicPort())
            .build();

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("grydfynd.payment.gateway-enabled", () -> "true");
        registry.add("grydfynd.payment.simulated-gateway-enabled", () -> "false");
        registry.add("grydfynd.payment.production-refund-enabled", () -> "true");
        registry.add("grydfynd.payment.cashfree.mode", () -> "sandbox");
        registry.add("grydfynd.payment.cashfree.base-url", () -> wireMock.baseUrl());
        registry.add("grydfynd.payment.cashfree.api-version", () -> "2025-01-01");
        registry.add("grydfynd.payment.cashfree.app-id", () -> APP_ID);
        registry.add("grydfynd.payment.cashfree.secret-key", () -> SECRET_KEY);
        registry.add("grydfynd.payment.cashfree.webhook-secret", () -> SECRET_KEY);
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private JwtService jwtService;
    @Autowired private UserRepository userRepository;
    @Autowired private TenantRepository tenantRepository;
    @Autowired private TenantMembershipRepository membershipRepository;
    @Autowired private SportRepository sportRepository;
    @Autowired private VenueRepository venueRepository;
    @Autowired private GroundRepository groundRepository;
    @Autowired private OperatingHoursRepository operatingHoursRepository;
    @Autowired private PricingRuleRepository pricingRuleRepository;
    @Autowired private BookingHoldService holdService;
    @Autowired private InventoryReservationRepository reservationRepository;
    @Autowired private PaymentRecordRepository paymentRecordRepository;
    @Autowired private PaymentCompensationRepository compensationRepository;
    @Autowired private PaymentCorrectionRepository correctionRepository;
    @Autowired private FinancialPostingEventRepository postingEventRepository;
    @Autowired private LedgerTransactionRepository txRepository;
    @Autowired private LedgerEntryRepository entryRepository;
    @Autowired private CommissionPolicyService policyService;
    @Autowired private CommissionCalculationService commissionCalculationService;
    @Autowired private CommissionSnapshotRepository snapshotRepository;
    @Autowired private SettlementAccrualRepository accrualRepository;
    @Autowired private OwnerFinancialBalanceService balanceService;
    @Autowired private TrialBalanceService trialBalanceService;
    @Autowired private AccountingReconciliationService accountingReconciliationService;

    private User owner, financeManager, adminUser, customer;
    private Tenant tenant;
    private Ground ground;
    private String tokOwner, tokFinance, tokAdmin, tokCustomer;
    private LocalDate openDay;

    @BeforeEach
    void setUp() {
        wireMock.resetAll();
        String sfx = UUID.randomUUID().toString().substring(0, 8);
        owner = createUser("fin-own-" + sfx + "@test.in", "Fin Owner", Set.of(RoleType.VENUE_OWNER));
        financeManager = createUser("fin-mgr-" + sfx + "@test.in", "Fin Manager", Set.of(RoleType.FINANCE_MANAGER));
        adminUser = createUser("fin-adm-" + sfx + "@test.in", "Fin Admin", Set.of(RoleType.PLATFORM_ADMIN));
        customer = createUser("fin-cust-" + sfx + "@test.in", "Fin Customer", Set.of(RoleType.CUSTOMER));

        tenant = tenantRepository.save(new Tenant(owner, "Fin Arena " + sfx, "fin@test.in", null, "Mumbai", "MH"));
        membershipRepository.save(new TenantMembership(tenant, owner, RoleType.VENUE_OWNER));
        membershipRepository.save(new TenantMembership(tenant, financeManager, RoleType.FINANCE_MANAGER));

        tokOwner = jwtService.generateAccessToken(owner);
        tokFinance = jwtService.generateAccessToken(financeManager);
        tokAdmin = jwtService.generateAccessToken(adminUser);
        tokCustomer = jwtService.generateAccessToken(customer);

        Venue venue = venueRepository.save(new Venue(
                tenant, "Fin Venue " + sfx, "fv-" + sfx, "Desc", "St 1", null, "Mumbai", "MH", "400001",
                null, null, null, null, "Asia/Kolkata"
        ));
        Sport football = sportRepository.findByCodeIgnoreCase("FOOTBALL").orElseThrow();
        ground = groundRepository.save(new Ground(venue, tenant, football, "Fin Turf " + sfx, null, GroundType.OUTDOOR, "FIFA", 10));

        openDay = LocalDate.now(IST).plusDays(9);
        while (openDay.getDayOfWeek() == DayOfWeek.SUNDAY) openDay = openDay.plusDays(1);
        for (short dow = 1; dow <= 6; dow++) {
            operatingHoursRepository.save(new OperatingHours(venue, null, dow, LocalTime.of(6, 0), LocalTime.of(22, 0), false));
        }
        pricingRuleRepository.save(new PricingRule(
                ground, football, "Standard 1500", PricingRuleType.REGULAR, null, LocalTime.of(6, 0), LocalTime.of(22, 0), 150000, 0
        ));
    }

    @Test
    void onlinePaymentAndPartialRefunds_postDoubleEntry_commissionSnapshot_andProportionalReversal() throws Exception {
        // Order creation alone must NOT create any posting event or commission snapshot
        BookingDetails booking = createHoldFor(customer, 7);
        String uid = UUID.randomUUID().toString().substring(0, 6);
        String orderId = "order_fin_" + uid;
        String paymentId = "pay_fin_" + uid;

        wireMock.stubFor(WireMock.post(urlEqualTo("/orders"))
                .willReturn(okJson("{\"order_id\":\"" + orderId + "\",\"payment_session_id\":\"sess_fin_1\",\"order_amount\":1500.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}")));
        mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokCustomer)
                        .header("Idempotency-Key", "ord-fin-" + uid)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + booking.getId() + "\"}"))
                .andExpect(status().isCreated());

        assertThat(txRepository.findAll()).noneMatch(t -> booking.getId().equals(t.getBooking() != null ? t.getBooking().getId() : null));

        // Capture online payment via checkout verification
        wireMock.stubFor(WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(okJson("[{\"cf_payment_id\":\"" + paymentId + "\",\"order_id\":\"" + orderId
                        + "\",\"payment_amount\":1500.00,\"payment_currency\":\"INR\",\"payment_status\":\"SUCCESS\",\"is_captured\":true,\"payment_group\":\"upi\"}]")));
        mockMvc.perform(post("/api/v1/payments/verify")
                        .header("Authorization", "Bearer " + tokCustomer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + booking.getId() + "\",\"gatewayOrderId\":\"" + orderId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingStatus").value("CONFIRMED"));

        PaymentRecord pr = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(booking.getId()).get(0);
        assertThat(pr.getVerificationType()).isEqualTo(PaymentVerificationType.GATEWAY_VERIFIED);

        // Verify posting event -> POSTED (default fixture 3% = 4500 paise on 150000)
        FinancialPostingEvent capEv = postingEventRepository
                .findByEventTypeAndSourceIdAndPostingPurpose(FinancialPostingEventType.PAYMENT_CAPTURED_ONLINE, pr.getId(), "PRIMARY")
                .orElseThrow();
        assertThat(capEv.getStatus()).isEqualTo(FinancialPostingStatus.POSTED);

        CommissionSnapshot snap = snapshotRepository.findByPaymentRecordId(pr.getId()).orElseThrow();
        assertThat(snap.getStatus()).isEqualTo(CommissionSnapshotStatus.RECOGNIZED);
        assertThat(snap.getCommissionAmountPaise()).isEqualTo(4500L);
        assertThat(snap.getRateBasisPoints()).isEqualTo(300);

        SettlementAccrual accrual = accrualRepository.findByPaymentRecordId(pr.getId()).orElseThrow();
        assertThat(accrual.getEligibilityStatus()).isEqualTo(SettlementEligibilityStatus.PENDING_ELIGIBILITY);
        assertThat(accrual.getNetAccrualPaise()).isEqualTo(145500L);

        // Subsequent tenant policy change must NOT alter existing immutable CommissionSnapshot
        CommissionPolicy newPolicy = policyService.createPolicy(
                tenant.getId(), "OVERRIDE_700", 700,
                ApplicablePaymentSources.ONLINE_ONLY, CommissionRecognitionEvent.ON_CAPTURE, RefundReversalPolicy.PROPORTIONAL,
                Instant.now().plusSeconds(3600), null, true, adminUser
        );
        assertThat(newPolicy.getRateBasisPoints()).isEqualTo(700);
        assertThat(snapshotRepository.findByPaymentRecordId(pr.getId()).orElseThrow().getCommissionAmountPaise()).isEqualTo(4500L);

        // Partial refund #1 (50000 paise = 1/3 -> proportional commission reversal = 1500 paise)
        String rfId1 = "1551" + uid;
        wireMock.stubFor(WireMock.post(urlEqualTo("/orders/" + orderId + "/refunds"))
                .willReturn(okJson("{\"cf_refund_id\":\"" + rfId1 + "\",\"cf_payment_id\":\"" + paymentId
                        + "\",\"order_id\":\"" + orderId + "\",\"refund_id\":\"RFND-FIN-1\",\"refund_amount\":500.00,\"refund_currency\":\"INR\",\"refund_status\":\"SUCCESS\"}")));
        mockMvc.perform(post("/api/v1/tenants/" + tenant.getId() + "/refunds/gateway")
                        .header("Authorization", "Bearer " + tokOwner)
                        .header("Idempotency-Key", "rf-fin-1-" + uid)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + booking.getId() + "\",\"paymentRecordId\":\"" + pr.getId()
                                + "\",\"amountPaise\":50000,\"notes\":\"Partial refund 1\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.refundStatus").value("PROCESSED"));

        // Partial refund #2 remaining 100000 paise -> remaining 3000 paise commission reversed (total reversed == 4500)
        String rfId2 = "1552" + uid;
        wireMock.stubFor(WireMock.post(urlEqualTo("/orders/" + orderId + "/refunds"))
                .willReturn(okJson("{\"cf_refund_id\":\"" + rfId2 + "\",\"cf_payment_id\":\"" + paymentId
                        + "\",\"order_id\":\"" + orderId + "\",\"refund_id\":\"RFND-FIN-2\",\"refund_amount\":1000.00,\"refund_currency\":\"INR\",\"refund_status\":\"SUCCESS\"}")));
        mockMvc.perform(post("/api/v1/tenants/" + tenant.getId() + "/refunds/gateway")
                        .header("Authorization", "Bearer " + tokOwner)
                        .header("Idempotency-Key", "rf-fin-2-" + uid)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + booking.getId() + "\",\"paymentRecordId\":\"" + pr.getId()
                                + "\",\"amountPaise\":100000,\"notes\":\"Partial refund 2\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.refundStatus").value("PROCESSED"));

        // Check CommissionSnapshot capped cleanly at recognized commission
        CommissionSnapshot afterRefunds = snapshotRepository.findByPaymentRecordId(pr.getId()).orElseThrow();
        assertThat(afterRefunds.getReversedCommissionPaise()).isEqualTo(4500L);

        // Attempting excessive reversal must fail
        assertThatThrownBy(() -> commissionCalculationService.recordCommissionReversal(
                afterRefunds, 100L, adminUser, com.grydfynd.booking.enums.ActorType.SYSTEM, "excess"))
                .isInstanceOf(IllegalStateException.class);

        // Owner balance check: 150000 collected - 150000 refunded = 0 payable; netCommission = 0
        OwnerFinancialBalanceService.OwnerBalanceSummary summary = balanceService.computeTenantBalances(tenant.getId(), "INR");
        assertThat(summary.platformCollectedGrossPaise()).isEqualTo(150000L);
        assertThat(summary.commissionRecognizedPaise()).isEqualTo(4500L);
        assertThat(summary.commissionReversedPaise()).isEqualTo(4500L);
        assertThat(summary.netCommissionPaise()).isZero();
        assertThat(summary.ownerPayableBalancePaise()).isZero();
        assertThat(summary.unresolvedPostingCount()).isZero();

        // Settlement accrual net is reduced to 0 / NOT_SETTLEABLE
        SettlementAccrual finalAccrual = accrualRepository.findByPaymentRecordId(pr.getId()).orElseThrow();
        assertThat(finalAccrual.getNetAccrualPaise()).isZero();
        assertThat(finalAccrual.getEligibilityStatus()).isEqualTo(SettlementEligibilityStatus.NOT_SETTLEABLE);

        assertThat(accountingReconciliationService.generateIntegrityReport(tenant.getId(), "INR").clean()).isTrue();
    }

    @Test
    void offlineCashAndCorrections_distinguishOwnerHeldAndReceivableAndPreserveHistory() throws Exception {
        // 1. Offline walk-in payment under default ONLINE_ONLY policy -> NOOP, zero commission, zero OWNER_PAYABLE
        MvcResult pos1 = mockMvc.perform(post("/api/v1/tenants/" + tenant.getId() + "/pos/bookings")
                        .header("Authorization", "Bearer " + tokOwner)
                        .header("Idempotency-Key", "pos-noop-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "groundId", ground.getId(),
                                "startTime", ZonedDateTime.of(openDay, LocalTime.of(9, 0), IST).toInstant(),
                                "endTime", ZonedDateTime.of(openDay, LocalTime.of(10, 0), IST).toInstant(),
                                "source", "WALK_IN",
                                "customer", Map.of("name", "Cash Walkin", "phone", "9876543211"),
                                "initialPayment", Map.of("method", "CASH", "amountPaise", 150000)
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        UUID booking1Id = UUID.fromString(objectMapper.readTree(pos1.getResponse().getContentAsString()).path("bookingId").asText());
        PaymentRecord pr1 = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(booking1Id).get(0);

        FinancialPostingEvent ev1 = postingEventRepository
                .findByEventTypeAndSourceIdAndPostingPurpose(FinancialPostingEventType.PAYMENT_RECORDED_OFFLINE, pr1.getId(), "PRIMARY")
                .orElseThrow();
        assertThat(ev1.getStatus()).isEqualTo(FinancialPostingStatus.NOOP);
        assertThat(accrualRepository.findByPaymentRecordId(pr1.getId())).isEmpty();

        // 2. Payment correction of 50000 paise preserves original payment_records row and records ledger/posting event
        MvcResult corrRes = mockMvc.perform(post("/api/v1/tenants/" + tenant.getId() + "/payments/" + pr1.getId() + "/corrections")
                        .header("Authorization", "Bearer " + tokFinance)
                        .header("Idempotency-Key", "corr-k-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"correctionType\":\"AMOUNT_ADJUSTMENT_DOWN\",\"correctionDeltaPaise\":50000,\"reason\":\"Cash mistyped\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        UUID corrId = UUID.fromString(objectMapper.readTree(corrRes.getResponse().getContentAsString()).path("correctionId").asText());
        PaymentCorrection corr = correctionRepository.findById(corrId).orElseThrow();
        assertThat(corr.getCorrectionDeltaPaise()).isEqualTo(50000);
        // Original recorded amount preserved on original record row
        assertThat(paymentRecordRepository.findById(pr1.getId()).orElseThrow().getAmountPaise()).isEqualTo(150000);

        FinancialPostingEvent corrEv = postingEventRepository
                .findByEventTypeAndSourceIdAndPostingPurpose(FinancialPostingEventType.PAYMENT_CORRECTION_RECORDED, corrId, "PRIMARY")
                .orElseThrow();
        assertThat(corrEv.getStatus()).isEqualTo(FinancialPostingStatus.NOOP); // NOOP because original offline tx was owner-held

        // 3. Tenant-specific ALL_SOURCES policy (500 bps = 5%) -> offline cash generates OWNER_COMMISSION_RECEIVABLE (7500 paise)
        policyService.createPolicy(
                tenant.getId(), "TENANT_ALL_500", 500,
                ApplicablePaymentSources.ALL_SOURCES, CommissionRecognitionEvent.ON_CAPTURE, RefundReversalPolicy.PROPORTIONAL,
                Instant.now().minusSeconds(60), null, true, adminUser
        );
        MvcResult pos2 = mockMvc.perform(post("/api/v1/tenants/" + tenant.getId() + "/pos/bookings")
                        .header("Authorization", "Bearer " + tokOwner)
                        .header("Idempotency-Key", "pos-all-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "groundId", ground.getId(),
                                "startTime", ZonedDateTime.of(openDay, LocalTime.of(10, 0), IST).toInstant(),
                                "endTime", ZonedDateTime.of(openDay, LocalTime.of(11, 0), IST).toInstant(),
                                "source", "WALK_IN",
                                "customer", Map.of("name", "Cash Comm", "phone", "9876543212"),
                                "initialPayment", Map.of("method", "CASH", "amountPaise", 150000)
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        UUID booking2Id = UUID.fromString(objectMapper.readTree(pos2.getResponse().getContentAsString()).path("bookingId").asText());
        PaymentRecord pr2 = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(booking2Id).get(0);

        FinancialPostingEvent ev2 = postingEventRepository
                .findByEventTypeAndSourceIdAndPostingPurpose(FinancialPostingEventType.PAYMENT_RECORDED_OFFLINE, pr2.getId(), "PRIMARY")
                .orElseThrow();
        assertThat(ev2.getStatus()).isEqualTo(FinancialPostingStatus.POSTED);

        // Verify entries debit OWNER_COMMISSION_RECEIVABLE and credit PLATFORM_COMMISSION_REVENUE 7500 paise
        List<LedgerEntry> ev2Entries = entryRepository.findAllByTransactionIdWithAccount(ev2.getLedgerTransactionId());
        assertThat(ev2Entries).anyMatch(e -> e.getLedgerAccount().getAccountCode().equals("OWNER_COMMISSION_RECEIVABLE")
                && e.getEntryDirection() == EntryDirection.DEBIT && e.getAmountPaise() == 7500L);
        assertThat(ev2Entries).anyMatch(e -> e.getLedgerAccount().getAccountCode().equals("PLATFORM_COMMISSION_REVENUE")
                && e.getEntryDirection() == EntryDirection.CREDIT && e.getAmountPaise() == 7500L);

        OwnerFinancialBalanceService.OwnerBalanceSummary summary = balanceService.computeTenantBalances(tenant.getId(), "INR");
        assertThat(summary.ownerHeldOfflineNetPaise()).isEqualTo(250000L); // (150000 - 50000) + 150000
        assertThat(summary.ownerPayableBalancePaise()).isZero();
        assertThat(summary.ownerCommissionReceivableBalancePaise()).isEqualTo(7500L);
        assertThat(accrualRepository.findByPaymentRecordId(pr2.getId())).isEmpty();
    }

    @Test
    void lateCaptureAfterExpiry_postsToCustomerUnallocatedFunds_withoutCommissionOrInventoryResurrection() throws Exception {
        BookingDetails booking = createHoldFor(customer, 14);
        String uid = UUID.randomUUID().toString().substring(0, 6);
        String orderId = "order_late_" + uid;
        String paymentId = "pay_late_" + uid;

        wireMock.stubFor(WireMock.post(urlEqualTo("/orders"))
                .willReturn(okJson("{\"order_id\":\"" + orderId + "\",\"payment_session_id\":\"sess_late_fin\",\"order_amount\":1500.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}")));
        mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokCustomer)
                        .header("Idempotency-Key", "ord-late-" + uid)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + booking.getId() + "\"}"))
                .andExpect(status().isCreated());

        // Expire the reservation before webhook/verify capture arrives
        InventoryReservation res = reservationRepository.findById(booking.getReservation().getId()).orElseThrow();
        res.setReservationStatus(ReservationStatus.EXPIRED);
        res.setExpiresAt(Instant.now().minusSeconds(120));
        reservationRepository.saveAndFlush(res);

        wireMock.stubFor(WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(okJson("[{\"cf_payment_id\":\"" + paymentId + "\",\"order_id\":\"" + orderId
                        + "\",\"payment_amount\":1500.00,\"payment_currency\":\"INR\",\"payment_status\":\"SUCCESS\",\"is_captured\":true,\"payment_group\":\"upi\"}]")));
        String ts = "1733050000000";
        String whPayload = """
                {"type":"PAYMENT_SUCCESS_WEBHOOK","data":{"order":{"order_id":"%s","order_amount":1500.00,"order_currency":"INR"},"payment":{"cf_payment_id":"%s","payment_status":"SUCCESS","payment_amount":1500.00,"payment_currency":"INR","payment_group":"upi"}}}
                """.formatted(orderId, paymentId).trim();
        String whSig = HmacSignatureVerifier.computeHmacSha256Base64(ts + whPayload, SECRET_KEY);

        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-idempotency-key", "evt_late_" + uid)
                        .header("x-webhook-signature", whSig)
                        .header("x-webhook-timestamp", ts)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(whPayload))
                .andExpect(status().isOk());

        // Inventory must stay EXPIRED (Calendar is King - no resurrection!)
        InventoryReservation afterRes = reservationRepository.findById(res.getId()).orElseThrow();
        assertThat(afterRes.getReservationStatus()).isEqualTo(ReservationStatus.EXPIRED);

        PaymentRecord pr = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(booking.getId()).get(0);
        assertThat(pr.isLateCapture()).isTrue();
        PaymentCompensation comp = compensationRepository.findByPaymentRecordId(pr.getId()).orElseThrow();
        assertThat(comp).isNotNull();

        // Must post to LATE_CAPTURE_UNALLOCATED -> CUSTOMER_UNALLOCATED_FUNDS, zero OWNER_PAYABLE, zero commission
        FinancialPostingEvent ev = postingEventRepository
                .findByEventTypeAndSourceIdAndPostingPurpose(FinancialPostingEventType.LATE_CAPTURE_UNALLOCATED, pr.getId(), "PRIMARY")
                .orElseThrow();
        assertThat(ev.getStatus()).isEqualTo(FinancialPostingStatus.POSTED);

        LedgerTransaction tx = txRepository.findById(ev.getLedgerTransactionId()).orElseThrow();
        assertThat(tx.getTransactionType()).isEqualTo(LedgerTransactionType.LATE_UNALLOCATED_CAPTURE);
        List<LedgerEntry> entries = entryRepository.findAllByTransactionIdWithAccount(tx.getId());
        assertThat(entries).anyMatch(e -> e.getLedgerAccount().getAccountCode().equals("CUSTOMER_UNALLOCATED_FUNDS")
                && e.getEntryDirection() == EntryDirection.CREDIT && e.getAmountPaise() == 150000L);
        assertThat(entries).noneMatch(e -> e.getLedgerAccount().getAccountCode().equals("OWNER_PAYABLE"));

        CommissionSnapshot snap = snapshotRepository.findByPaymentRecordId(pr.getId()).orElseThrow();
        assertThat(snap.getStatus()).isEqualTo(CommissionSnapshotStatus.NOT_APPLICABLE);
        assertThat(snap.getCommissionAmountPaise()).isZero();
        assertThat(accrualRepository.findByPaymentRecordId(pr.getId())).isEmpty();

        OwnerFinancialBalanceService.OwnerBalanceSummary balBeforeRefund = balanceService.computeTenantBalances(tenant.getId(), "INR");
        assertThat(balBeforeRefund.unallocatedCustomerFundsPaise()).isEqualTo(150000L);
        assertThat(balBeforeRefund.ownerPayableBalancePaise()).isZero();

        // Refund the compensation payment via gateway -> clears CUSTOMER_UNALLOCATED_FUNDS cleanly!
        String rfId = "rfnd_late_" + uid;
        wireMock.stubFor(WireMock.post(urlEqualTo("/orders/" + orderId + "/refunds"))
                .willReturn(okJson("{\"cf_refund_id\":\"" + rfId + "\",\"cf_payment_id\":\"" + paymentId
                        + "\",\"order_id\":\"" + orderId + "\",\"refund_id\":\"RFND-LATE\",\"refund_amount\":1500.00,\"refund_currency\":\"INR\",\"refund_status\":\"SUCCESS\"}")));
        mockMvc.perform(post("/api/v1/admin/finance/reconciliation/compensations/" + comp.getId() + "/execute")
                        .header("Authorization", "Bearer " + tokAdmin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.refundStatus").value("PROCESSED"));

        OwnerFinancialBalanceService.OwnerBalanceSummary balAfterRefund = balanceService.computeTenantBalances(tenant.getId(), "INR");
        assertThat(balAfterRefund.unallocatedCustomerFundsPaise()).isZero();
        assertThat(balAfterRefund.ownerPayableBalancePaise()).isZero();

        mockMvc.perform(get("/api/v1/admin/finance/ledger/trial-balance")
                        .param("tenantId", tenant.getId().toString())
                        .header("Authorization", "Bearer " + tokFinance))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.balanced").value(true))
                .andExpect(jsonPath("$.closingDifferencePaise").value(0));
    }

    private BookingDetails createHoldFor(User user, int hour) {
        CreateHoldRequest req = new CreateHoldRequest();
        req.setGroundId(ground.getId());
        req.setStartTime(openDay.atTime(hour, 0).atZone(IST).toInstant());
        req.setEndTime(openDay.atTime(hour + 1, 0).atZone(IST).toInstant());
        return holdService.createHold(req, user.getId(), UUID.randomUUID().toString());
    }

    private User createUser(String email, String name, Set<RoleType> roles) {
        User u = new User(email, name, "hash");
        u.getGlobalRoles().addAll(roles);
        return userRepository.save(u);
    }
}
