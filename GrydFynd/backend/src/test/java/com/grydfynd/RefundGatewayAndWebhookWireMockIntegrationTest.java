package com.grydfynd;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.client.WireMock;
import com.github.tomakehurst.wiremock.junit5.WireMockExtension;
import com.github.tomakehurst.wiremock.stubbing.Scenario;
import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.enums.RoleType;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.auth.security.JwtService;
import com.grydfynd.booking.dto.CreateHoldRequest;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.service.BookingHoldService;
import com.grydfynd.payment.config.PaymentProperties;
import com.grydfynd.payment.entity.PaymentRecord;
import com.grydfynd.payment.entity.Refund;
import com.grydfynd.payment.enums.ReconciliationCaseType;
import com.grydfynd.payment.enums.RefundStatus;
import com.grydfynd.payment.gateway.HmacSignatureVerifier;
import com.grydfynd.payment.repository.PaymentRecordRepository;
import com.grydfynd.payment.repository.ReconciliationCaseRepository;
import com.grydfynd.payment.repository.RefundRepository;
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

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.wireMockConfig;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class RefundGatewayAndWebhookWireMockIntegrationTest {

    private static final String APP_ID = "cf_test_rf_app_id";
    private static final String SECRET_KEY = "cf_test_rf_secret_123456";
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    @RegisterExtension
    static WireMockExtension wireMock = WireMockExtension.newInstance()
            .options(wireMockConfig().dynamicPort())
            .build();

    @DynamicPropertySource
    static void overrideGatewayProps(DynamicPropertyRegistry registry) {
        registry.add("grydfynd.payment.gateway-enabled", () -> "true");
        registry.add("grydfynd.payment.simulated-gateway-enabled", () -> "false");
        registry.add("grydfynd.payment.production-refund-enabled", () -> "false");
        registry.add("grydfynd.payment.cashfree.mode", () -> "sandbox");
        registry.add("grydfynd.payment.cashfree.base-url", () -> wireMock.baseUrl());
        registry.add("grydfynd.payment.cashfree.api-version", () -> "2025-01-01");
        registry.add("grydfynd.payment.cashfree.app-id", () -> APP_ID);
        registry.add("grydfynd.payment.cashfree.secret-key", () -> SECRET_KEY);
        registry.add("grydfynd.payment.cashfree.webhook-secret", () -> SECRET_KEY);
        registry.add("grydfynd.payment.cashfree.connect-timeout-ms", () -> "500");
        registry.add("grydfynd.payment.cashfree.read-timeout-ms", () -> "600");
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
    @Autowired private ReconciliationCaseRepository caseRepository;
    @Autowired private PaymentProperties paymentProperties;

    private User owner;
    private User customer;
    private Tenant tenant;
    private Ground ground;
    private String tokOwner;
    private String tokCustomer;
    private LocalDate openDay;

    @BeforeEach
    void setUp() {
        wireMock.resetAll();
        String sfx = UUID.randomUUID().toString().substring(0, 8);

        owner = createUser("rf-owner-" + sfx + "@test.com", "RF Owner", Set.of(RoleType.VENUE_OWNER));
        customer = createUser("rf-cust-" + sfx + "@test.com", "RF Customer", Set.of(RoleType.CUSTOMER));

        tenant = tenantRepository.save(new Tenant(owner, "RF Turf " + sfx, "rf@" + sfx + ".com", "9999999999", "Bengaluru", "Karnataka"));
        membershipRepository.save(new TenantMembership(tenant, owner, RoleType.VENUE_OWNER));

        tokOwner = jwtService.generateAccessToken(owner);
        tokCustomer = jwtService.generateAccessToken(customer);

        Sport football = sportRepository.findByCodeIgnoreCase("FOOTBALL").orElseThrow();
        Venue venue = venueRepository.save(new Venue(
                tenant, "RF Venue " + sfx, "rf-" + sfx, "Desc",
                "Street 1", null, "Bengaluru", "Karnataka", "560001",
                null, null, null, null, "Asia/Kolkata"
        ));
        ground = groundRepository.save(new Ground(venue, tenant, football, "RF Ground " + sfx, null, GroundType.OUTDOOR, "FIFA Turf", 10));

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

    private record PaidSetup(BookingDetails booking, PaymentRecord paymentRecord, String gwOrderId, String gwPayId) {}

    private PaidSetup createCapturedGatewayBooking(int hour, String sfx) throws Exception {
        BookingDetails booking = createHoldFor(customer, hour);

        String uid = UUID.randomUUID().toString().substring(0, 6);
        String gwOrderId = "cf_ord_rf_" + sfx + "_" + uid;
        String gwPayId = "9100" + Math.abs(uid.hashCode() % 100000);

        wireMock.stubFor(WireMock.post(urlEqualTo("/orders"))
                .willReturn(okJson("{\"order_id\":\"" + gwOrderId + "\",\"payment_session_id\":\"sess_" + uid + "\",\"order_amount\":1000.00,\"order_currency\":\"INR\",\"order_status\":\"ACTIVE\"}")));
        wireMock.stubFor(WireMock.get(urlEqualTo("/orders/" + gwOrderId + "/payments"))
                .willReturn(okJson("[{\"cf_payment_id\":" + gwPayId + ",\"order_id\":\"" + gwOrderId + "\",\"payment_amount\":1000.00,\"payment_currency\":\"INR\",\"payment_status\":\"SUCCESS\",\"is_captured\":true,\"payment_group\":\"upi\"}]")));

        mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokCustomer)
                        .header("Idempotency-Key", "ord-" + sfx)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + booking.getId() + "\"}"))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/v1/payments/verify")
                        .header("Authorization", "Bearer " + tokCustomer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + booking.getId() + "\",\"gatewayOrderId\":\"" + gwOrderId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingStatus").value("CONFIRMED"));

        PaymentRecord pr = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(booking.getId()).get(0);
        return new PaidSetup(booking, pr, gwOrderId, gwPayId);
    }

    @Test
    void paidCancellation_dispatchesCashfreeRefund_releasesSlot_andAllowsRebooking() throws Exception {
        PaidSetup setup = createCapturedGatewayBooking(8, "cxl1");
        String cfRefundId = "1553" + new Random().nextInt(1000, 9999);

        wireMock.stubFor(WireMock.post(urlEqualTo("/orders/" + setup.gwOrderId() + "/refunds"))
                .willReturn(okJson("{\"cf_refund_id\":\"" + cfRefundId + "\",\"cf_payment_id\":\"" + setup.gwPayId()
                        + "\",\"order_id\":\"" + setup.gwOrderId() + "\",\"refund_id\":\"RFND-TEST\",\"refund_amount\":1000.00,\"refund_currency\":\"INR\",\"refund_status\":\"SUCCESS\",\"processed_at\":\"2026-01-11T18:10:00+05:30\"}")));

        mockMvc.perform(post("/api/v1/bookings/" + setup.booking().getId() + "/cancellation-preview")
                        .header("Authorization", "Bearer " + tokCustomer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.expectedRefundPaise").value(100000))
                .andExpect(jsonPath("$.matchedRefundBps").value(10000));

        mockMvc.perform(post("/api/v1/bookings/" + setup.booking().getId() + "/cancel")
                        .header("Authorization", "Bearer " + tokCustomer)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Schedule conflict\",\"expectedRefundPaise\":100000}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingStatus").value("CANCELLED"));

        mockMvc.perform(get("/api/v1/bookings/" + setup.booking().getId() + "/refunds")
                        .header("Authorization", "Bearer " + tokCustomer))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].refundStatus").value("PROCESSED"))
                .andExpect(jsonPath("$[0].gatewayRefundId").value(cfRefundId))
                .andExpect(jsonPath("$[0].verificationType").value("GATEWAY_VERIFIED"));

        BookingDetails rebooked = createHoldFor(customer, 8);
        assertThat(rebooked.getId()).isNotEqualTo(setup.booking().getId());

        mockMvc.perform(post("/api/v1/tenants/" + tenant.getId() + "/payments/" + setup.paymentRecord().getId() + "/corrections")
                        .header("Authorization", "Bearer " + tokOwner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"correctionType\":\"VOID_FULL_ENTRY\",\"correctionDeltaPaise\":10000,\"reason\":\"Should fail\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void gatewayTimeoutDuringRefundDispatch_marksReconciliationRequired_andRecoversWithoutDuplicateRefund() throws Exception {
        PaidSetup setup = createCapturedGatewayBooking(10, "tmo1");
        String cfRefundId = "1554" + new Random().nextInt(1000, 9999);

        wireMock.stubFor(WireMock.post(urlEqualTo("/orders/" + setup.gwOrderId() + "/refunds"))
                .inScenario("RefundTimeout")
                .whenScenarioStateIs(Scenario.STARTED)
                .willReturn(aResponse().withFixedDelay(1200).withStatus(200).withBody("{\"cf_refund_id\":\"late\"}")));

        MvcResult createRes = mockMvc.perform(post("/api/v1/tenants/" + tenant.getId() + "/refunds/gateway")
                        .header("Authorization", "Bearer " + tokOwner)
                        .header("Idempotency-Key", "tmo-ref-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + setup.booking().getId() + "\",\"paymentRecordId\":\""
                                + setup.paymentRecord().getId() + "\",\"amountPaise\":40000,\"notes\":\"Partial refund timeout test\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.refundStatus").value("RECONCILIATION_REQUIRED"))
                .andReturn();

        JsonNode createdJson = objectMapper.readTree(createRes.getResponse().getContentAsString());
        String refundRef = createdJson.path("refundReference").asText();
        UUID refundId = UUID.fromString(createdJson.path("refundId").asText());

        wireMock.stubFor(WireMock.get(urlEqualTo("/orders/" + setup.gwOrderId() + "/refunds/" + refundRef))
                .willReturn(okJson("{\"cf_refund_id\":\"" + cfRefundId + "\",\"cf_payment_id\":\"" + setup.gwPayId()
                        + "\",\"order_id\":\"" + setup.gwOrderId() + "\",\"refund_id\":\"" + refundRef
                        + "\",\"refund_amount\":400.00,\"refund_currency\":\"INR\",\"refund_status\":\"SUCCESS\"}")));

        mockMvc.perform(post("/api/v1/tenants/" + tenant.getId() + "/refunds/" + refundId + "/reconcile")
                        .header("Authorization", "Bearer " + tokOwner))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.refundStatus").value("PROCESSED"))
                .andExpect(jsonPath("$.gatewayRefundId").value(cfRefundId));

        wireMock.verify(1, postRequestedFor(urlEqualTo("/orders/" + setup.gwOrderId() + "/refunds")));

        mockMvc.perform(post("/api/v1/tenants/" + tenant.getId() + "/refunds/gateway")
                        .header("Authorization", "Bearer " + tokOwner)
                        .header("Idempotency-Key", "tmo-ref-over")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + setup.booking().getId() + "\",\"paymentRecordId\":\""
                                + setup.paymentRecord().getId() + "\",\"amountPaise\":60001,\"notes\":\"Over refund attempt\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void pendingRefundWebhook_nonRegression_forgedSignatureRejection_andRetryAfterFailure() throws Exception {
        PaidSetup setup = createCapturedGatewayBooking(12, "wh1");
        String uidWh = UUID.randomUUID().toString().substring(0, 6);
        String cfRefundIdFail = "1555" + new Random().nextInt(1000, 9999);
        String cfRefundIdRetry = "1556" + new Random().nextInt(1000, 9999);

        wireMock.stubFor(WireMock.post(urlEqualTo("/orders/" + setup.gwOrderId() + "/refunds"))
                .willReturn(okJson("{\"cf_refund_id\":\"" + cfRefundIdFail + "\",\"cf_payment_id\":\"" + setup.gwPayId()
                        + "\",\"order_id\":\"" + setup.gwOrderId() + "\",\"refund_id\":\"RFND-PEND-1\",\"refund_amount\":500.00,\"refund_currency\":\"INR\",\"refund_status\":\"PENDING\"}")));

        MvcResult pendingRes = mockMvc.perform(post("/api/v1/tenants/" + tenant.getId() + "/refunds/gateway")
                        .header("Authorization", "Bearer " + tokOwner)
                        .header("Idempotency-Key", "wh-pend-1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"bookingId\":\"" + setup.booking().getId() + "\",\"paymentRecordId\":\""
                                + setup.paymentRecord().getId() + "\",\"amountPaise\":50000,\"notes\":\"Pending test\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.refundStatus").value("PROCESSING"))
                .andReturn();

        JsonNode pendingJson = objectMapper.readTree(pendingRes.getResponse().getContentAsString());
        UUID failedRefundId = UUID.fromString(pendingJson.path("refundId").asText());
        String failedRefundRef = pendingJson.path("refundReference").asText();

        String ts = "1733050000000";
        String failedWebhookBody = "{\"type\":\"REFUND_STATUS_WEBHOOK\",\"data\":{\"refund\":{\"cf_refund_id\":"
                + cfRefundIdFail + ",\"cf_payment_id\":" + setup.gwPayId() + ",\"order_id\":\"" + setup.gwOrderId()
                + "\",\"refund_id\":\"" + failedRefundRef + "\",\"refund_amount\":500.00,\"refund_currency\":\"INR\",\"refund_status\":\"CANCELLED\",\"status_description\":\"Beneficiary account closed\"}}}";

        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-webhook-signature", "forged_bad_sig")
                        .header("x-webhook-timestamp", ts)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(failedWebhookBody))
                .andExpect(status().isUnauthorized());

        assertThat(refundRepository.findById(failedRefundId).orElseThrow().getRefundStatus())
                .isEqualTo(RefundStatus.PROCESSING);

        wireMock.stubFor(WireMock.get(urlEqualTo("/orders/" + setup.gwOrderId() + "/refunds/" + failedRefundRef))
                .willReturn(okJson("{\"cf_refund_id\":" + cfRefundIdFail + ",\"cf_payment_id\":" + setup.gwPayId()
                        + ",\"order_id\":\"" + setup.gwOrderId() + "\",\"refund_id\":\"" + failedRefundRef
                        + "\",\"refund_amount\":500.00,\"refund_currency\":\"INR\",\"refund_status\":\"CANCELLED\",\"status_description\":\"Beneficiary account closed\"}")));

        String validSig = HmacSignatureVerifier.computeHmacSha256Base64(ts + failedWebhookBody, SECRET_KEY);
        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-webhook-signature", validSig)
                        .header("x-webhook-timestamp", ts)
                        .header("x-idempotency-key", "evt_rfnd_fail_" + uidWh)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(failedWebhookBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PROCESSED"));

        Refund failedRow = refundRepository.findById(failedRefundId).orElseThrow();
        assertThat(failedRow.getRefundStatus()).isEqualTo(RefundStatus.FAILED);
        assertThat(failedRow.getFailureCode()).isEqualTo("CANCELLED");

        // Out-of-order PENDING webhook must not regress terminal FAILED status
        wireMock.stubFor(WireMock.get(urlEqualTo("/orders/" + setup.gwOrderId() + "/refunds/" + failedRefundRef))
                .willReturn(okJson("{\"cf_refund_id\":" + cfRefundIdFail + ",\"cf_payment_id\":" + setup.gwPayId()
                        + ",\"order_id\":\"" + setup.gwOrderId() + "\",\"refund_id\":\"" + failedRefundRef
                        + "\",\"refund_amount\":500.00,\"refund_currency\":\"INR\",\"refund_status\":\"PENDING\"}")));
        String pendingBody = "{\"type\":\"REFUND_STATUS_WEBHOOK\",\"data\":{\"refund\":{\"cf_refund_id\":"
                + cfRefundIdFail + ",\"cf_payment_id\":" + setup.gwPayId() + ",\"order_id\":\"" + setup.gwOrderId()
                + "\",\"refund_id\":\"" + failedRefundRef + "\",\"refund_amount\":500.00,\"refund_currency\":\"INR\",\"refund_status\":\"PENDING\"}}}";
        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-webhook-signature", HmacSignatureVerifier.computeHmacSha256Base64(ts + pendingBody, SECRET_KEY))
                        .header("x-webhook-timestamp", ts)
                        .header("x-idempotency-key", "evt_rfnd_ooo_" + uidWh)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(pendingBody))
                .andExpect(status().isOk());
        assertThat(refundRepository.findById(failedRefundId).orElseThrow().getRefundStatus())
                .isEqualTo(RefundStatus.FAILED);

        wireMock.stubFor(WireMock.post(urlEqualTo("/orders/" + setup.gwOrderId() + "/refunds"))
                .willReturn(okJson("{\"cf_refund_id\":\"" + cfRefundIdRetry + "\",\"cf_payment_id\":\"" + setup.gwPayId()
                        + "\",\"order_id\":\"" + setup.gwOrderId() + "\",\"refund_id\":\"RFND-RETRY-1\",\"refund_amount\":500.00,\"refund_currency\":\"INR\",\"refund_status\":\"SUCCESS\"}")));

        mockMvc.perform(post("/api/v1/tenants/" + tenant.getId() + "/refunds/" + failedRefundId + "/retry")
                        .header("Authorization", "Bearer " + tokOwner)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"notes\":\"Customer updated UPI handle\",\"dispatchImmediately\":true}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.refundStatus").value("PROCESSED"))
                .andExpect(jsonPath("$.gatewayRefundId").value(cfRefundIdRetry));

        String unmatchedGwId = "99999999";
        String unmatchedRef = "RFND-UNMATCHED-999";
        wireMock.stubFor(WireMock.get(urlEqualTo("/orders/" + setup.gwOrderId() + "/refunds/" + unmatchedRef))
                .willReturn(okJson("{\"cf_refund_id\":" + unmatchedGwId + ",\"cf_payment_id\":" + setup.gwPayId()
                        + ",\"order_id\":\"" + setup.gwOrderId() + "\",\"refund_id\":\"" + unmatchedRef
                        + "\",\"refund_amount\":100.00,\"refund_currency\":\"INR\",\"refund_status\":\"SUCCESS\"}")));
        String unmatchedBody = "{\"type\":\"REFUND_STATUS_WEBHOOK\",\"data\":{\"refund\":{\"cf_refund_id\":"
                + unmatchedGwId + ",\"cf_payment_id\":" + setup.gwPayId() + ",\"order_id\":\"" + setup.gwOrderId()
                + "\",\"refund_id\":\"" + unmatchedRef + "\",\"refund_amount\":100.00,\"refund_currency\":\"INR\",\"refund_status\":\"SUCCESS\"}}}";
        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-webhook-signature", HmacSignatureVerifier.computeHmacSha256Base64(ts + unmatchedBody, SECRET_KEY))
                        .header("x-webhook-timestamp", ts)
                        .header("x-idempotency-key", "evt_rfnd_unmatched_999")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(unmatchedBody))
                .andExpect(status().isOk());

        assertThat(caseRepository.findAll())
                .anyMatch(c -> c.getCaseType() == ReconciliationCaseType.UNMATCHED_REFUND_EVENT);
        assertThat(paymentProperties.isProductionRefundEnabled()).isFalse();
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
