package com.grydfynd;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.junit5.WireMockExtension;
import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.enums.RoleType;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.auth.security.JwtService;
import com.grydfynd.auth.service.AuthService;
import com.grydfynd.auth.service.RefreshTokenService;
import com.grydfynd.tenant.repository.TenantMembershipRepository;
import org.springframework.security.crypto.password.PasswordEncoder;
import com.grydfynd.booking.dto.CreateHoldRequest;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.repository.BookingDetailsRepository;
import com.grydfynd.booking.service.BookingHoldService;
import com.grydfynd.inventory.entity.InventoryReservation;
import com.grydfynd.inventory.enums.ReservationStatus;
import com.grydfynd.inventory.repository.InventoryReservationRepository;
import com.grydfynd.payment.config.PaymentProperties;
import com.grydfynd.payment.entity.PaymentAttempt;
import com.grydfynd.payment.entity.PaymentRecord;
import com.grydfynd.payment.entity.WebhookEvent;
import com.grydfynd.payment.enums.BookingPaymentOutcome;
import com.grydfynd.payment.enums.PaymentAttemptStatus;
import com.grydfynd.payment.enums.PaymentVerificationType;
import com.grydfynd.payment.enums.WebhookEventStatus;
import com.grydfynd.payment.gateway.HmacSignatureVerifier;
import com.grydfynd.payment.repository.PaymentAttemptRepository;
import com.grydfynd.payment.repository.PaymentRecordRepository;
import com.grydfynd.payment.repository.WebhookEventRepository;
import com.grydfynd.payment.service.PaymentRecoveryScheduler;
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
import org.springframework.mock.env.MockEnvironment;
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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class PaymentGatewayWireMockIntegrationTest {

    private static final String APP_ID = "cf_test_wm_app_id";
    private static final String SECRET_KEY = "cf_test_wm_secret_123456";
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
        registry.add("grydfynd.payment.cashfree.connect-timeout-ms", () -> "500");
        registry.add("grydfynd.payment.cashfree.read-timeout-ms", () -> "600");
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
    @Autowired private BookingDetailsRepository bookingDetailsRepository;
    @Autowired private InventoryReservationRepository reservationRepository;
    @Autowired private PaymentAttemptRepository attemptRepository;
    @Autowired private PaymentRecordRepository paymentRecordRepository;
    @Autowired private WebhookEventRepository webhookEventRepository;
    @Autowired private PaymentRecoveryScheduler recoveryScheduler;
    @Autowired private TenantMembershipRepository tenantMembershipRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private RefreshTokenService refreshTokenService;

    private User customerA;
    private Ground ground;
    private LocalDate openDay;
    private String tokA;
    private String tokB;

    @BeforeEach
    void setUp() {
        wireMock.resetAll();
        String sfx = UUID.randomUUID().toString().substring(0, 8);
        User owner = createUser("wm-own-" + sfx + "@test.in", "WM Owner", Set.of(RoleType.VENUE_OWNER));
        customerA = createUser("wm-ca-" + sfx + "@test.in", "Player A", Set.of(RoleType.CUSTOMER));
        User customerB = createUser("wm-cb-" + sfx + "@test.in", "Player B", Set.of(RoleType.CUSTOMER));

        Tenant tenant = tenantRepository.save(new Tenant(owner, "WM Arena " + sfx, "wm@test.in", null, "Mumbai", "Maharashtra"));
        membershipRepository.save(new TenantMembership(tenant, owner, RoleType.VENUE_OWNER));

        Venue venue = venueRepository.save(new Venue(
                tenant, "WM Turf " + sfx, "wm-" + sfx, "Desc",
                "Street 1", null, "Mumbai", "Maharashtra", "400001",
                null, null, null, null, "Asia/Kolkata"
        ));

        Sport sport = sportRepository.findByCodeIgnoreCase("FOOTBALL").orElseThrow();
        ground = groundRepository.save(new Ground(venue, tenant, sport, "Court 1 " + sfx, null, GroundType.OUTDOOR, "FIFA Turf", 10));

        openDay = LocalDate.now(IST).plusDays(7);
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
        tokB = jwtService.generateAccessToken(customerB);
    }

    @Test
    void orderCreation_validAndUnauthorizedAndExpired_andIdempotency_andBoundedDeadline() throws Exception {
        BookingDetails hold = createHoldFor(customerA, 8);
        String orderId = "cf_order_wm_" + UUID.randomUUID().toString().substring(0, 8);
        String sessionId = "session_wm_" + UUID.randomUUID().toString().substring(0, 12);

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .withHeader("x-client-id", equalTo(APP_ID))
                .withHeader("x-client-secret", equalTo(SECRET_KEY))
                .withHeader("x-api-version", equalTo("2025-01-01"))
                .willReturn(aResponse()
                        .withStatus(200)
                        .withHeader("Content-Type", "application/json")
                        .withBody("""
                                {"cf_order_id":"2149460581","order_id":"%s","payment_session_id":"%s","order_amount":1500.00,"order_currency":"INR","order_status":"ACTIVE","created_at":"2026-01-11T18:02:46+05:30"}
                                """.formatted(orderId, sessionId))));

        mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokB)
                        .header("Idempotency-Key", "unauth-k1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", hold.getId()))))
                .andExpect(status().isForbidden());

        MvcResult r1 = mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA)
                        .header("Idempotency-Key", "order-k1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", hold.getId()))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.gatewayName").value("CASHFREE"))
                .andExpect(jsonPath("$.simulated").value(false))
                .andExpect(jsonPath("$.gatewayOrderId").value(orderId))
                .andExpect(jsonPath("$.paymentSessionId").value(sessionId))
                .andExpect(jsonPath("$.checkoutKey").value("sandbox"))
                .andExpect(jsonPath("$.amountPaise").value(150000))
                .andExpect(jsonPath("$.bookingStatus").value("PAYMENT_PENDING"))
                .andReturn();

        JsonNode n1 = objectMapper.readTree(r1.getResponse().getContentAsString());
        UUID attemptId = UUID.fromString(n1.path("attemptId").asText());

        mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA)
                        .header("Idempotency-Key", "order-k1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", hold.getId()))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.attemptId").value(attemptId.toString()))
                .andExpect(jsonPath("$.gatewayOrderId").value(orderId))
                .andExpect(jsonPath("$.paymentSessionId").value(sessionId));

        wireMock.verify(1, postRequestedFor(urlEqualTo("/orders")));

        InventoryReservation afterOrder = reservationRepository.findById(hold.getReservation().getId()).orElseThrow();
        assertThat(afterOrder.getReservationStatus()).isEqualTo(ReservationStatus.PAYMENT_PENDING);
        assertThat(afterOrder.getPaymentDeadlineAt()).isNotNull();
        assertThat(afterOrder.getPaymentDeadlineAt())
                .isBeforeOrEqualTo(afterOrder.getOriginalExpiresAt().plusSeconds(5 * 60L));

        BookingDetails expiredHold = createHoldFor(customerA, 10);
        InventoryReservation expiredRes = reservationRepository.findById(expiredHold.getReservation().getId()).orElseThrow();
        expiredRes.setExpiresAt(Instant.now().minusSeconds(60));
        reservationRepository.save(expiredRes);

        mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA)
                        .header("Idempotency-Key", "exp-k1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", expiredHold.getId()))))
                .andExpect(status().isConflict());
    }

    @Test
    void orderCreation_timeoutMarksAmbiguous_andRecoveryReconciles() throws Exception {
        BookingDetails hold = createHoldFor(customerA, 9);

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .willReturn(aResponse()
                        .withStatus(200)
                        .withFixedDelay(1200)
                        .withHeader("Content-Type", "application/json")
                        .withBody("{\"order_id\":\"order_delayed\",\"payment_session_id\":\"sess_delayed\"}")));

        mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA)
                        .header("Idempotency-Key", "timeout-k1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", hold.getId()))))
                .andExpect(status().isGatewayTimeout());

        PaymentAttempt ambiguous = attemptRepository.findByBookingIdAndIdempotencyKey(hold.getId(), "timeout-k1").orElseThrow();
        assertThat(ambiguous.getStatus()).isEqualTo(PaymentAttemptStatus.AMBIGUOUS);
        assertThat(ambiguous.getFailureCode()).isEqualTo("GATEWAY_TIMEOUT");

        String orderId = "cf_order_rec_" + UUID.randomUUID().toString().substring(0, 8);
        String paymentId = "150428" + new Random().nextInt(1000, 9999);
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .willReturn(aResponse()
                        .withStatus(200)
                        .withHeader("Content-Type", "application/json")
                        .withBody("""
                                {"order_id":"%s","payment_session_id":"session_rec_1","order_amount":1500.00,"order_currency":"INR","order_status":"ACTIVE"}
                                """.formatted(orderId))));

        MvcResult created = mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA)
                        .header("Idempotency-Key", "rec-k2")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", hold.getId()))))
                .andExpect(status().isCreated())
                .andReturn();
        UUID attempt2Id = UUID.fromString(objectMapper.readTree(created.getResponse().getContentAsString()).path("attemptId").asText());

        PaymentAttempt attempt2 = attemptRepository.findById(attempt2Id).orElseThrow();
        attempt2.setStatus(PaymentAttemptStatus.AMBIGUOUS);
        attempt2.setNextRecoveryAt(Instant.now().minusSeconds(5));
        attemptRepository.save(attempt2);

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(aResponse()
                        .withStatus(200)
                        .withHeader("Content-Type", "application/json")
                        .withBody("""
                                [{"cf_payment_id":%s,"order_id":"%s","payment_amount":1500.00,"payment_currency":"INR","payment_status":"SUCCESS","is_captured":true,"payment_group":"upi","payment_completion_time":"2026-01-11T18:05:00+05:30"}]
                                """.formatted(paymentId, orderId))));

        recoveryScheduler.recoverPendingWork();

        InventoryReservation confirmed = reservationRepository.findById(hold.getReservation().getId()).orElseThrow();
        assertThat(confirmed.getReservationStatus()).isEqualTo(ReservationStatus.CONFIRMED);
        List<PaymentRecord> payments = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(hold.getId());
        assertThat(payments).hasSize(1);
        assertThat(payments.get(0).getVerificationType()).isEqualTo(PaymentVerificationType.GATEWAY_VERIFIED);
        assertThat(payments.get(0).getGatewayPaymentId()).isEqualTo(paymentId);
    }

    @Test
    void verification_checksOrderAssociation_amount_currency_pendingVsSuccess_andDuplicateIdempotency() throws Exception {
        BookingDetails hold = createHoldFor(customerA, 11);
        String orderId = "cf_order_ver_" + UUID.randomUUID().toString().substring(0, 8);
        String paymentId = "150429" + new Random().nextInt(1000, 9999);

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("""
                                {"order_id":"%s","payment_session_id":"session_ver_1","order_amount":1500.00,"order_currency":"INR","order_status":"ACTIVE"}
                                """.formatted(orderId))));

        MvcResult ordRes = mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA)
                        .header("Idempotency-Key", "ver-k1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", hold.getId()))))
                .andExpect(status().isCreated())
                .andReturn();
        String attemptId = objectMapper.readTree(ordRes.getResponse().getContentAsString()).path("attemptId").asText();

        // Order mismatch from Cashfree API
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("""
                                [{"cf_payment_id":%s,"order_id":"order_WRONG","payment_amount":1500.00,"payment_currency":"INR","payment_status":"SUCCESS","is_captured":true}]
                                """.formatted(paymentId))));
        mockMvc.perform(post("/api/v1/payments/verify")
                        .header("Authorization", "Bearer " + tokA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "bookingId", hold.getId(),
                                "attemptId", attemptId,
                                "gatewayOrderId", orderId))))
                .andExpect(status().isBadRequest());

        // Amount mismatch
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("""
                                [{"cf_payment_id":%s,"order_id":"%s","payment_amount":1000.00,"payment_currency":"INR","payment_status":"SUCCESS","is_captured":true}]
                                """.formatted(paymentId, orderId))));
        mockMvc.perform(post("/api/v1/payments/verify")
                        .header("Authorization", "Bearer " + tokA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "bookingId", hold.getId(),
                                "attemptId", attemptId,
                                "gatewayOrderId", orderId))))
                .andExpect(status().isBadRequest());

        // Currency mismatch
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("""
                                [{"cf_payment_id":%s,"order_id":"%s","payment_amount":1500.00,"payment_currency":"USD","payment_status":"SUCCESS","is_captured":true}]
                                """.formatted(paymentId, orderId))));
        mockMvc.perform(post("/api/v1/payments/verify")
                        .header("Authorization", "Bearer " + tokA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "bookingId", hold.getId(),
                                "attemptId", attemptId,
                                "gatewayOrderId", orderId))))
                .andExpect(status().isBadRequest());

        // PENDING status does NOT confirm booking
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("""
                                [{"cf_payment_id":%s,"order_id":"%s","payment_amount":1500.00,"payment_currency":"INR","payment_status":"PENDING","payment_group":"debit_card"}]
                                """.formatted(paymentId, orderId))));
        mockMvc.perform(post("/api/v1/payments/verify")
                        .header("Authorization", "Bearer " + tokA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "bookingId", hold.getId(),
                                "attemptId", attemptId,
                                "gatewayOrderId", orderId))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingStatus").value("PAYMENT_PENDING"))
                .andExpect(jsonPath("$.latestAttempt.status").value("PENDING"));

        // SUCCESS status confirms booking and records payment
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("""
                                [{"cf_payment_id":%s,"order_id":"%s","payment_amount":1500.00,"payment_currency":"INR","payment_status":"SUCCESS","is_captured":true,"payment_group":"credit_card"}]
                                """.formatted(paymentId, orderId))));
        mockMvc.perform(post("/api/v1/payments/verify")
                        .header("Authorization", "Bearer " + tokA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "bookingId", hold.getId(),
                                "attemptId", attemptId,
                                "gatewayOrderId", orderId))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingStatus").value("CONFIRMED"))
                .andExpect(jsonPath("$.paidPaise").value(150000));

        // Duplicate verification is idempotent
        mockMvc.perform(post("/api/v1/payments/verify")
                        .header("Authorization", "Bearer " + tokA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "bookingId", hold.getId(),
                                "attemptId", attemptId,
                                "gatewayOrderId", orderId))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bookingStatus").value("CONFIRMED"));

        assertThat(paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(hold.getId())).hasSize(1);
    }

    @Test
    void webhookInbox_signature_tampering_failureRecovery_dedup_andOutOfOrderProtection() throws Exception {
        BookingDetails hold = createHoldFor(customerA, 12);
        String orderId = "cf_order_wh_" + UUID.randomUUID().toString().substring(0, 8);
        String paymentId = "150430" + new Random().nextInt(1000, 9999);

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.post(urlEqualTo("/orders"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("""
                                {"order_id":"%s","payment_session_id":"session_wh_1","order_amount":1500.00,"order_currency":"INR","order_status":"ACTIVE"}
                                """.formatted(orderId))));

        mockMvc.perform(post("/api/v1/payments/orders")
                        .header("Authorization", "Bearer " + tokA)
                        .header("Idempotency-Key", "wh-k1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("bookingId", hold.getId()))))
                .andExpect(status().isCreated());

        String timestamp = "1733050000000";
        String capturedBody = """
                {"type":"PAYMENT_SUCCESS_WEBHOOK","event_time":"2026-01-11T18:05:00+05:30","data":{"order":{"order_id":"%s","order_amount":1500.00,"order_currency":"INR"},"payment":{"cf_payment_id":%s,"payment_status":"SUCCESS","payment_amount":1500.00,"payment_currency":"INR","payment_group":"upi","payment_method":{"upi":{"upi_id":"pii@okhdfcbank"}}},"customer_details":{"customer_email":"pii@secret.test","customer_phone":"9999999999"}}}
                """.formatted(orderId, paymentId).trim();
        String sig = HmacSignatureVerifier.computeHmacSha256Base64(timestamp + capturedBody, SECRET_KEY);

        // Bad signature rejected
        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-webhook-signature", "bad_sig")
                        .header("x-webhook-timestamp", timestamp)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(capturedBody))
                .andExpect(status().isUnauthorized());

        // Missing timestamp rejected
        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-webhook-signature", sig)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(capturedBody))
                .andExpect(status().isUnauthorized());

        // Tampered raw body rejected
        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-webhook-signature", sig)
                        .header("x-webhook-timestamp", timestamp)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(capturedBody + " "))
                .andExpect(status().isUnauthorized());

        // Gateway 503 during authoritative check -> webhook persisted as FAILED for retry
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(aResponse().withStatus(503).withBody("Gateway temporarily down")));

        String eventId = "cf_idem_" + UUID.randomUUID().toString().substring(0, 8);
        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-webhook-signature", sig)
                        .header("x-webhook-timestamp", timestamp)
                        .header("x-idempotency-key", eventId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(capturedBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accepted").value(true))
                .andExpect(jsonPath("$.status").value("FAILED"));

        WebhookEvent storedEvent = webhookEventRepository.findByGatewayNameAndDedupKey("CASHFREE", "EVT:" + eventId).orElseThrow();
        assertThat(storedEvent.getStatus()).isEqualTo(WebhookEventStatus.FAILED);
        assertThat(storedEvent.getSanitizedPayload())
                .doesNotContain("pii@secret.test")
                .doesNotContain("9999999999")
                .doesNotContain("pii@okhdfcbank");

        storedEvent.setNextRetryAt(Instant.now().minusSeconds(5));
        webhookEventRepository.save(storedEvent);

        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("""
                                [{"cf_payment_id":%s,"order_id":"%s","payment_amount":1500.00,"payment_currency":"INR","payment_status":"SUCCESS","is_captured":true,"payment_group":"upi"}]
                                """.formatted(paymentId, orderId))));

        recoveryScheduler.recoverPendingWork();

        WebhookEvent recovered = webhookEventRepository.findById(storedEvent.getId()).orElseThrow();
        assertThat(recovered.getStatus()).isEqualTo(WebhookEventStatus.PROCESSED);
        BookingDetails confirmedBooking = bookingDetailsRepository.findById(hold.getId()).orElseThrow();
        assertThat(confirmedBooking.getPaymentOutcome()).isEqualTo(BookingPaymentOutcome.CAPTURED);
        assertThat(reservationRepository.findById(hold.getReservation().getId()).orElseThrow().getReservationStatus())
                .isEqualTo(ReservationStatus.CONFIRMED);

        // Duplicate webhook ignored idempotently
        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-webhook-signature", sig)
                        .header("x-webhook-timestamp", timestamp)
                        .header("x-idempotency-key", eventId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(capturedBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.duplicate").value(true))
                .andExpect(jsonPath("$.status").value("DUPLICATE_IGNORED"));

        // Out-of-order stale FAILED webhook must not regress CAPTURED attempt
        String staleFailBody = """
                {"type":"PAYMENT_FAILED_WEBHOOK","data":{"order":{"order_id":"%s","order_amount":1500.00,"order_currency":"INR"},"payment":{"cf_payment_id":%s,"payment_status":"FAILED","payment_amount":1500.00,"payment_currency":"INR","payment_message":"Declined"}}}
                """.formatted(orderId, paymentId).trim();
        String staleSig = HmacSignatureVerifier.computeHmacSha256Base64(timestamp + staleFailBody, SECRET_KEY);
        wireMock.stubFor(com.github.tomakehurst.wiremock.client.WireMock.get(urlEqualTo("/orders/" + orderId + "/payments"))
                .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                        .withBody("""
                                [{"cf_payment_id":%s,"order_id":"%s","payment_amount":1500.00,"payment_currency":"INR","payment_status":"FAILED","payment_message":"Declined"}]
                                """.formatted(paymentId, orderId))));

        mockMvc.perform(post("/api/v1/webhooks/cashfree")
                        .header("x-webhook-signature", staleSig)
                        .header("x-webhook-timestamp", timestamp)
                        .header("x-idempotency-key", "evt_stale_" + UUID.randomUUID())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(staleFailBody))
                .andExpect(status().isOk());

        PaymentAttempt attemptAfter = attemptRepository.findByGatewayNameAndGatewayOrderId("CASHFREE", orderId).orElseThrow();
        assertThat(attemptAfter.getStatus()).isEqualTo(PaymentAttemptStatus.CAPTURED);
    }

    @Test
    void configurationValidation_failsSafelyWhenIncompleteOrSimulatedInProd() {
        MockEnvironment prodEnv = new MockEnvironment();
        prodEnv.setActiveProfiles("prod");
        PaymentProperties prodProps = new PaymentProperties(prodEnv);
        prodProps.setSimulatedGatewayEnabled(true);
        assertThatThrownBy(prodProps::validateConfiguration)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("Simulated payment gateway");

        MockEnvironment devEnv = new MockEnvironment();
        devEnv.setActiveProfiles("dev");
        PaymentProperties incomplete = new PaymentProperties(devEnv);
        incomplete.setGatewayEnabled(true);
        assertThatThrownBy(incomplete::validateConfiguration)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("incomplete");

        assertThatThrownBy(() -> new JwtService("short", "grydfynd", 15, prodEnv))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("32 bytes");

        JwtService placeholderProdJwt = new JwtService(
                "grydfynd-local-dev-only-jwt-secret-change-me-32-bytes-minimum", "grydfynd", 15, prodEnv);
        assertThatThrownBy(placeholderProdJwt::validateProductionSecret)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("placeholder");

        AuthService prodAuth = new AuthService(
                userRepository, tenantMembershipRepository, passwordEncoder,
                jwtService, refreshTokenService, prodEnv);
        assertThatThrownBy(prodAuth::validateCookieConfiguration)
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("COOKIE_SECURE");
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
