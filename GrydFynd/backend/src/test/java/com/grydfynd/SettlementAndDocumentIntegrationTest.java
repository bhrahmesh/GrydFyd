package com.grydfynd;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.enums.RoleType;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.auth.security.JwtService;
import com.grydfynd.booking.dto.CreateHoldRequest;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.service.BookingHoldService;
import com.grydfynd.financial.documents.DocumentGenerationService;
import com.grydfynd.financial.documents.DocumentGenerationWorker;
import com.grydfynd.financial.documents.DocumentNumberService;
import com.grydfynd.financial.documents.entity.FinancialDocument;
import com.grydfynd.financial.documents.enums.FinancialDocumentStatus;
import com.grydfynd.financial.documents.enums.FinancialDocumentType;
import com.grydfynd.financial.documents.repository.FinancialDocumentRepository;
import com.grydfynd.financial.settlement.SettlementAccrualService;
import com.grydfynd.financial.settlement.SettlementBatchService;
import com.grydfynd.financial.settlement.entity.SettlementAccrual;
import com.grydfynd.financial.settlement.entity.SettlementBatch;
import com.grydfynd.financial.settlement.enums.SettlementBatchStatus;
import com.grydfynd.financial.settlement.enums.SettlementEligibilityStatus;
import com.grydfynd.financial.settlement.repository.SettlementAccrualRepository;
import com.grydfynd.payment.entity.PaymentRecord;
import com.grydfynd.payment.entity.Refund;
import com.grydfynd.payment.enums.PaymentMethod;
import com.grydfynd.payment.enums.PaymentRecordStatus;
import com.grydfynd.payment.enums.PaymentVerificationType;
import com.grydfynd.payment.enums.RefundReason;
import com.grydfynd.payment.enums.RefundStatus;
import com.grydfynd.payment.repository.PaymentRecordRepository;
import com.grydfynd.payment.repository.RefundRepository;
import com.grydfynd.tenant.entity.Tenant;
import com.grydfynd.tenant.entity.TenantMembership;
import com.grydfynd.tenant.repository.TenantMembershipRepository;
import com.grydfynd.tenant.repository.TenantRepository;
import com.grydfynd.venue.entity.*;
import com.grydfynd.venue.enums.GroundType;
import com.grydfynd.venue.enums.PricingRuleType;
import com.grydfynd.venue.repository.*;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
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

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class SettlementAndDocumentIntegrationTest {

    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    @DynamicPropertySource
    static void enableSimulatedForCheckout(DynamicPropertyRegistry registry) {
        registry.add("grydfynd.payment.gateway-enabled", () -> "false");
        registry.add("grydfynd.payment.simulated-gateway-enabled", () -> "true");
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
    @Autowired private PaymentRecordRepository paymentRecordRepository;
    @Autowired private RefundRepository refundRepository;
    @Autowired private SettlementAccrualRepository accrualRepository;
    @Autowired private SettlementAccrualService accrualService;
    @Autowired private SettlementBatchService batchService;
    @Autowired private DocumentGenerationService documentService;
    @Autowired private DocumentGenerationWorker documentWorker;
    @Autowired private DocumentNumberService documentNumberService;
    @Autowired private FinancialDocumentRepository documentRepository;

    private User owner, staff, financeManager, adminUser, customerA, customerB;
    private Tenant tenantA, tenantB;
    private Ground groundA;
    private String tokOwner, tokStaff, tokFinance, tokAdmin, tokCustomerA, tokCustomerB, tokOtherOwner;
    private LocalDate openDay;

    @BeforeEach
    void setUp() {
        String sfx = UUID.randomUUID().toString().substring(0, 8);
        owner = createUser("sd-own-" + sfx + "@test.in", "SD Owner", Set.of(RoleType.VENUE_OWNER));
        staff = createUser("sd-stf-" + sfx + "@test.in", "SD Staff", Set.of(RoleType.GROUND_STAFF));
        financeManager = createUser("sd-fin-" + sfx + "@test.in", "SD Finance", Set.of(RoleType.FINANCE_MANAGER));
        adminUser = createUser("sd-adm-" + sfx + "@test.in", "SD Admin", Set.of(RoleType.PLATFORM_ADMIN));
        customerA = createUser("sd-ca-" + sfx + "@test.in", "Player A", Set.of(RoleType.CUSTOMER));
        customerB = createUser("sd-cb-" + sfx + "@test.in", "Player B", Set.of(RoleType.CUSTOMER));
        User ownerB = createUser("sd-ob-" + sfx + "@test.in", "Owner B", Set.of(RoleType.VENUE_OWNER));

        tenantA = tenantRepository.save(new Tenant(owner, "SD Arena " + sfx, "sd@test.in", null, "Mumbai", "MH"));
        tenantB = tenantRepository.save(new Tenant(ownerB, "Other Arena " + sfx, "ob@test.in", null, "Pune", "MH"));
        membershipRepository.save(new TenantMembership(tenantA, owner, RoleType.VENUE_OWNER));
        membershipRepository.save(new TenantMembership(tenantA, staff, RoleType.GROUND_STAFF));
        membershipRepository.save(new TenantMembership(tenantA, financeManager, RoleType.FINANCE_MANAGER));
        membershipRepository.save(new TenantMembership(tenantB, ownerB, RoleType.VENUE_OWNER));

        tokOwner = jwtService.generateAccessToken(owner);
        tokStaff = jwtService.generateAccessToken(staff);
        tokFinance = jwtService.generateAccessToken(financeManager);
        tokAdmin = jwtService.generateAccessToken(adminUser);
        tokCustomerA = jwtService.generateAccessToken(customerA);
        tokCustomerB = jwtService.generateAccessToken(customerB);
        tokOtherOwner = jwtService.generateAccessToken(ownerB);

        Venue venueA = venueRepository.save(new Venue(
                tenantA, "SD Venue " + sfx, "sdv-" + sfx, "Desc", "St 1", null, "Mumbai", "MH", "400001",
                null, null, null, null, "Asia/Kolkata"
        ));
        Sport football = sportRepository.findByCodeIgnoreCase("FOOTBALL").orElseThrow();
        groundA = groundRepository.save(new Ground(venueA, tenantA, football, "SD Court " + sfx, null, GroundType.OUTDOOR, "FIFA", 10));

        openDay = LocalDate.now(IST).plusDays(14);
        while (openDay.getDayOfWeek() == DayOfWeek.SUNDAY) openDay = openDay.plusDays(1);
        for (short dow = 1; dow <= 6; dow++) {
            operatingHoursRepository.save(new OperatingHours(venueA, null, dow, LocalTime.of(6, 0), LocalTime.of(22, 0), false));
        }
        pricingRuleRepository.save(new PricingRule(
                groundA, football, "Standard 1200", PricingRuleType.REGULAR, null, LocalTime.of(6, 0), LocalTime.of(22, 0), 120000, 0
        ));
    }

    @Test
    void settlementLifecycle_rbac_duplicateAndConcurrentProtection_andCancellationRelease() throws Exception {
        // Create 2 simulated online paid bookings -> SIMULATED_DEV accruals start ELIGIBLE for M9C testing
        BookingDetails b1 = createAndCompleteSimulatedPayment(customerA, 8);
        BookingDetails b2 = createAndCompleteSimulatedPayment(customerA, 9);

        PaymentRecord pr1 = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(b1.getId()).get(0);
        PaymentRecord pr2 = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(b2.getId()).get(0);

        SettlementAccrual acc1 = accrualRepository.findByPaymentRecordId(pr1.getId()).orElseThrow();
        SettlementAccrual acc2 = accrualRepository.findByPaymentRecordId(pr2.getId()).orElseThrow();
        assertThat(acc1.getEligibilityStatus()).isEqualTo(SettlementEligibilityStatus.ELIGIBLE);
        assertThat(acc1.getNetAccrualPaise()).isEqualTo(116400L); // 120000 - 3600 (3%)

        // RBAC: Owner & Staff cannot prepare/approve batches
        mockMvc.perform(post("/api/v1/admin/finance/settlement-batches")
                        .header("Authorization", "Bearer " + tokOwner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tenantId\":\"" + tenantA.getId() + "\",\"currency\":\"INR\",\"accrualIds\":[\"" + acc1.getId() + "\"]}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/admin/finance/settlement-batches")
                        .header("Authorization", "Bearer " + tokStaff)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tenantId\":\"" + tenantA.getId() + "\",\"currency\":\"INR\",\"accrualIds\":[\"" + acc1.getId() + "\"]}"))
                .andExpect(status().isForbidden());

        // Concurrently prepare batch for acc1: only ONE thread succeeds, the other gets rejected cleanly
        ExecutorService exec = Executors.newFixedThreadPool(2);
        CountDownLatch latch = new CountDownLatch(1);
        Callable<Boolean> attemptPrepare = () -> {
            latch.await(5, TimeUnit.SECONDS);
            try {
                batchService.prepareBatch(tenantA.getId(), "INR", null, null, List.of(acc1.getId()), "Concurrent test", financeManager);
                return true;
            } catch (Exception ex) {
                return false;
            }
        };
        Future<Boolean> f1 = exec.submit(attemptPrepare);
        Future<Boolean> f2 = exec.submit(attemptPrepare);
        latch.countDown();
        int wins = (f1.get(10, TimeUnit.SECONDS) ? 1 : 0) + (f2.get(10, TimeUnit.SECONDS) ? 1 : 0);
        exec.shutdown();
        assertThat(wins).isEqualTo(1);

        // Prepare second batch via REST for acc2 -> review -> approve
        MvcResult createRes = mockMvc.perform(post("/api/v1/admin/finance/settlement-batches")
                        .header("Authorization", "Bearer " + tokFinance)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tenantId\":\"" + tenantA.getId() + "\",\"currency\":\"INR\",\"accrualIds\":[\"" + acc2.getId() + "\"],\"notes\":\"Approved batch\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andReturn();
        UUID batch2Id = UUID.fromString(objectMapper.readTree(createRes.getResponse().getContentAsString()).path("id").asText());

        // Trying to re-allocate acc2 while IN_BATCH fails
        mockMvc.perform(post("/api/v1/admin/finance/settlement-batches")
                        .header("Authorization", "Bearer " + tokFinance)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tenantId\":\"" + tenantA.getId() + "\",\"currency\":\"INR\",\"accrualIds\":[\"" + acc2.getId() + "\"]}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/v1/admin/finance/settlement-batches/" + batch2Id + "/review")
                        .header("Authorization", "Bearer " + tokFinance))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UNDER_REVIEW"));

        mockMvc.perform(post("/api/v1/admin/finance/settlement-batches/" + batch2Id + "/approve")
                        .header("Authorization", "Bearer " + tokFinance)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reviewNotes\":\"Verified by Finance Manager\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("APPROVED"));

        // Owner can view approved batch and generate a settlement statement document + PDF
        mockMvc.perform(get("/api/v1/tenants/" + tenantA.getId() + "/finance/settlement-batches")
                        .header("Authorization", "Bearer " + tokOwner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(2));

        MvcResult stDocRes = mockMvc.perform(post("/api/v1/tenants/" + tenantA.getId() + "/finance/documents/settlement-statement/" + batch2Id)
                        .header("Authorization", "Bearer " + tokOwner))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.documentType").value("SETTLEMENT_STATEMENT"))
                .andReturn();
        UUID stDocId = UUID.fromString(objectMapper.readTree(stDocRes.getResponse().getContentAsString()).path("id").asText());

        mockMvc.perform(get("/api/v1/documents/" + stDocId)
                        .header("Authorization", "Bearer " + tokOwner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.documentStatus").value("GENERATED"));

        byte[] stPdf = mockMvc.perform(get("/api/v1/documents/" + stDocId + "/download")
                        .header("Authorization", "Bearer " + tokOwner))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.APPLICATION_PDF))
                .andReturn().getResponse().getContentAsByteArray();
        try (PDDocument pd = Loader.loadPDF(stPdf)) {
            String text = new PDFTextStripper().getText(pd);
            assertThat(text).contains("SETTLEMENT STATEMENT");
            assertThat(text).contains("payoutTransferExecuted: false");
            assertThat(text.replaceAll("\\s+", " ")).contains("Actual bank transfer / Route payout is DISABLED");
        }

        // Cancel first DRAFT batch -> accrual 1 returns to ELIGIBLE!
        List<UUID> batchIds = objectMapper.readValue(
                mockMvc.perform(get("/api/v1/tenants/" + tenantA.getId() + "/finance/settlement-batches")
                                .header("Authorization", "Bearer " + tokOwner))
                        .andReturn().getResponse().getContentAsString(),
                JsonNode.class
        ).path("content").findValuesAsText("id").stream().map(UUID::fromString).toList();
        UUID draftBatchId = batchIds.stream().filter(id -> !id.equals(batch2Id)).findFirst().orElseThrow();

        mockMvc.perform(post("/api/v1/admin/finance/settlement-batches/" + draftBatchId + "/cancel")
                        .param("reason", "Testing release")
                        .header("Authorization", "Bearer " + tokFinance))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CANCELLED"));

        assertThat(accrualRepository.findById(acc1.getId()).orElseThrow().getEligibilityStatus())
                .isEqualTo(SettlementEligibilityStatus.ELIGIBLE);
    }

    @Test
    void documentNumberingConcurrency_pdfVerification_failureRetry_gstGuard_andIdorProtection() throws Exception {
        // 1. Concurrent sequence allocation yields distinct numbers
        ExecutorService exec = Executors.newFixedThreadPool(4);
        CountDownLatch gate = new CountDownLatch(1);
        List<Future<String>> numFutures = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            numFutures.add(exec.submit(() -> {
                gate.await(5, TimeUnit.SECONDS);
                return documentNumberService.allocateNextNumber(tenantA, FinancialDocumentType.PAYMENT_RECEIPT, Instant.now());
            }));
        }
        gate.countDown();
        Set<String> numbers = new HashSet<>();
        for (Future<String> f : numFutures) {
            numbers.add(f.get(10, TimeUnit.SECONDS));
        }
        exec.shutdown();
        assertThat(numbers).hasSize(4);

        // 2. GST Tax Invoice generation is strictly guarded off by default
        BookingDetails booking = createAndCompleteSimulatedPayment(customerA, 11);
        assertThatThrownBy(() -> documentService.requestTaxInvoiceIfEnabled(tenantA, booking))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("disabled");

        // 3. Payment receipt generated cleanly with PDFBox check, verified against IDOR by customerB & otherOwner
        List<FinancialDocument> docs = documentRepository.findAllByBookingIdOrderByIssuedAtAsc(booking.getId());
        assertThat(docs).hasSize(1);
        FinancialDocument receipt = docs.get(0);
        assertThat(receipt.getDocumentStatus()).isEqualTo(FinancialDocumentStatus.GENERATED);
        assertThat(receipt.isTaxDocument()).isFalse();

        // Cross-customer and cross-tenant IDOR blocked (403)
        mockMvc.perform(get("/api/v1/bookings/" + booking.getId() + "/documents")
                        .header("Authorization", "Bearer " + tokCustomerB))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/documents/" + receipt.getId() + "/download")
                        .header("Authorization", "Bearer " + tokCustomerB))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/documents/" + receipt.getId() + "/download")
                        .header("Authorization", "Bearer " + tokOtherOwner))
                .andExpect(status().isForbidden());

        byte[] receiptPdf = mockMvc.perform(get("/api/v1/documents/" + receipt.getId() + "/download")
                        .header("Authorization", "Bearer " + tokCustomerA))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.APPLICATION_PDF))
                .andReturn().getResponse().getContentAsByteArray();

        try (PDDocument pd = Loader.loadPDF(receiptPdf)) {
            String text = new PDFTextStripper().getText(pd);
            assertThat(text).contains(receipt.getDocumentNumber());
            assertThat(text).contains("Not a statutory GST tax invoice");
            assertThat(text).contains("PAYMENT RECEIPT");
        }

        // 4. Pending refund must NOT receive a REFUND_RECEIPT
        PaymentRecord pr = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(booking.getId()).get(0);
        Refund pendingRefund = new Refund();
        pendingRefund.setRefundReference("RF-PENDING-TEST-" + UUID.randomUUID().toString().substring(0, 6));
        pendingRefund.setTenant(tenantA);
        pendingRefund.setBooking(booking);
        pendingRefund.setPaymentRecord(pr);
        pendingRefund.setAmountPaise(30000);
        pendingRefund.setCurrency("INR");
        pendingRefund.setRefundMethod(PaymentMethod.CASHFREE);
        pendingRefund.setVerificationType(PaymentVerificationType.GATEWAY_VERIFIED);
        pendingRefund.setRefundStatus(RefundStatus.REQUESTED);
        pendingRefund.setRefundReason(RefundReason.APPROVED_PARTIAL_REFUND);
        pendingRefund.setRequestedByUser(owner);
        pendingRefund.setRefundNotes("Pending");
        final Refund savedPending = refundRepository.saveAndFlush(pendingRefund);
        assertThatThrownBy(() -> documentService.enqueueRefundReceipt(savedPending))
                .isInstanceOf(IllegalStateException.class);

        // 5. Simulate document job failure on next refund receipt -> FAILED -> manual retry preserves EXACT documentNumber!
        documentWorker.simulateNextFailureOnce();
        mockMvc.perform(post("/api/v1/tenants/" + tenantA.getId() + "/refunds/offline")
                        .header("Authorization", "Bearer " + tokOwner)
                        .header("Idempotency-Key", "off-ref-doc-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + booking.getId() + "\",\"paymentRecordId\":\"" + pr.getId()
                                + "\",\"amountPaise\":20000,\"method\":\"CASH\",\"notes\":\"Partial refund receipt fail-retry test\"}"))
                .andExpect(status().isCreated());

        List<FinancialDocument> afterSecond = documentRepository.findAllByBookingIdOrderByIssuedAtAsc(booking.getId());
        assertThat(afterSecond).hasSize(2);
        FinancialDocument failedDoc = afterSecond.stream()
                .filter(d -> !d.getId().equals(receipt.getId()))
                .findFirst().orElseThrow();
        assertThat(failedDoc.getDocumentStatus()).isEqualTo(FinancialDocumentStatus.FAILED);
        String originalDocNumber = failedDoc.getDocumentNumber();

        mockMvc.perform(post("/api/v1/admin/finance/documents/" + failedDoc.getId() + "/retry")
                        .header("Authorization", "Bearer " + tokAdmin))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.documentStatus").value("GENERATED"))
                .andExpect(jsonPath("$.documentNumber").value(originalDocNumber));
    }

    private BookingDetails createAndCompleteSimulatedPayment(User customer, int hour) throws Exception {
        CreateHoldRequest req = new CreateHoldRequest();
        req.setGroundId(groundA.getId());
        req.setStartTime(openDay.atTime(hour, 0).atZone(IST).toInstant());
        req.setEndTime(openDay.atTime(hour + 1, 0).atZone(IST).toInstant());
        BookingDetails booking = holdService.createHold(req, customer.getId(), "sd-hold-" + UUID.randomUUID());
        String tok = customer.getId().equals(customerA.getId()) ? tokCustomerA : tokCustomerB;
        MvcResult ordRes = mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tok)
                        .header("Idempotency-Key", "sd-ord-" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + booking.getId() + "\"}"))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode ordNode = objectMapper.readTree(ordRes.getResponse().getContentAsString());
        String attemptId = ordNode.path("attemptId").asText();

        MvcResult simRes = mockMvc.perform(post("/api/v1/payments/simulated/complete")
                        .header("Authorization", "Bearer " + tok)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + booking.getId() + "\",\"attemptId\":\"" + attemptId + "\",\"outcome\":\"CAPTURED\"}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode simNode = objectMapper.readTree(simRes.getResponse().getContentAsString());

        mockMvc.perform(post("/api/v1/payments/verify")
                        .header("Authorization", "Bearer " + tok)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + booking.getId() + "\",\"attemptId\":\"" + attemptId
                                + "\",\"gatewayOrderId\":\"" + simNode.path("gatewayOrderId").asText()
                                + "\",\"gatewayPaymentId\":\"" + simNode.path("gatewayPaymentId").asText()
                                + "\",\"gatewaySignature\":\"" + simNode.path("gatewaySignature").asText() + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingStatus").value("CONFIRMED"));
        return booking;
    }

    private User createUser(String email, String name, Set<RoleType> roles) {
        User u = new User(email, name, "hash");
        u.getGlobalRoles().addAll(roles);
        return userRepository.save(u);
    }
}
