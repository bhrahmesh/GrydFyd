package com.grydfynd.payment.gateway;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.grydfynd.payment.config.PaymentProperties;
import com.grydfynd.payment.enums.GatewayType;
import com.grydfynd.payment.exception.GatewayRejectedException;
import com.grydfynd.payment.exception.GatewayTimeoutException;
import com.grydfynd.payment.exception.GatewayUnavailableException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.SocketTimeoutException;
import java.net.http.HttpTimeoutException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.*;

/**
 * Cashfree Payment Gateway (API v2025-01-01) Sandbox/Production REST adapter
 * and HMAC-SHA256 Base64 webhook signature verifier.
 * Never logs client secrets or webhook secrets.
 */
@Component
public class CashfreePaymentGateway implements PaymentGateway {

    private static final Logger log = LoggerFactory.getLogger(CashfreePaymentGateway.class);

    private final PaymentProperties properties;
    private final ObjectMapper objectMapper;

    public CashfreePaymentGateway(PaymentProperties properties, ObjectMapper objectMapper) {
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    @Override
    public String gatewayName() {
        return GatewayType.CASHFREE.name();
    }

    @Override
    public boolean isSimulated() {
        return false;
    }

    @Override
    public boolean isAvailable() {
        PaymentProperties.Cashfree cfg = properties.getCashfree();
        return properties.isGatewayEnabled()
                && cfg != null
                && !isBlank(cfg.getAppId())
                && !isBlank(cfg.getSecretKey());
    }

    @Override
    public String publicCheckoutKey() {
        if (!isAvailable()) {
            throw new GatewayUnavailableException("Cashfree gateway is disabled or not configured.");
        }
        String mode = properties.getCashfree().getMode();
        return isBlank(mode) ? "sandbox" : mode.trim().toLowerCase(Locale.ROOT);
    }

    @Override
    public GatewayOrderResult createOrder(GatewayCreateOrderCommand command) {
        ensureConfigured();
        PaymentProperties.Cashfree cfg = properties.getCashfree();

        String merchantOrderId = generateOrderId(command.bookingReference(), command.attemptNumber());
        BigDecimal orderAmount = paiseToRupees(command.amountPaise());

        Map<String, Object> customerDetails = new LinkedHashMap<>();
        String customerId = command.customerId() != null
                ? sanitizeAlphaNum(command.customerId().toString(), 50)
                : sanitizeAlphaNum("cust_" + command.bookingId(), 50);
        customerDetails.put("customer_id", customerId);
        customerDetails.put("customer_phone", normalizePhone(command.customerPhone()));
        if (!isBlank(command.customerName())) {
            customerDetails.put("customer_name", truncate(command.customerName().trim(), 100));
        }
        if (!isBlank(command.customerEmail())) {
            customerDetails.put("customer_email", truncate(command.customerEmail().trim(), 100));
        }

        String frontendBase = trimTrailingSlash(
                isBlank(cfg.getFrontendBaseUrl()) ? "http://localhost:3000" : cfg.getFrontendBaseUrl().trim());
        String returnUrl = frontendBase + "/checkout/" + command.bookingId() + "/result?order_id={order_id}";

        Map<String, Object> orderMeta = new LinkedHashMap<>();
        orderMeta.put("return_url", returnUrl);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("order_id", merchantOrderId);
        body.put("order_amount", orderAmount);
        body.put("order_currency", isBlank(command.currency()) ? "INR" : command.currency().trim().toUpperCase(Locale.ROOT));
        body.put("customer_details", customerDetails);
        body.put("order_meta", orderMeta);
        body.put("order_note", truncate("GrydFynd Booking " + command.bookingReference(), 200));

        if (command.notes() != null && !command.notes().isEmpty()) {
            Map<String, String> tags = new LinkedHashMap<>();
            int count = 0;
            for (Map.Entry<String, String> entry : command.notes().entrySet()) {
                if (count >= 10) break;
                if (!isBlank(entry.getKey()) && !isBlank(entry.getValue())) {
                    tags.put(truncate(entry.getKey(), 50), truncate(entry.getValue(), 250));
                    count++;
                }
            }
            if (!tags.isEmpty()) {
                body.put("order_tags", tags);
            }
        }

        try {
            String responseBody = buildClient()
                    .post()
                    .uri("/orders")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(String.class);

            JsonNode root = objectMapper.readTree(responseBody);
            String orderId = textOrNull(root, "order_id");
            if (isBlank(orderId)) {
                throw new GatewayRejectedException("Cashfree create order response missing order_id");
            }
            String paymentSessionId = textOrNull(root, "payment_session_id");
            if (isBlank(paymentSessionId)) {
                throw new GatewayRejectedException("Cashfree create order response missing payment_session_id");
            }

            int amountPaise = root.has("order_amount") && !root.get("order_amount").isNull()
                    ? rupeesToPaise(root.get("order_amount"))
                    : command.amountPaise();
            String currency = textOrDefault(root, "order_currency", command.currency());
            String status = textOrDefault(root, "order_status", "ACTIVE");
            Instant createdAt = parseIsoInstant(textOrNull(root, "created_at"), Instant.now());

            return new GatewayOrderResult(
                    gatewayName(),
                    orderId,
                    paymentSessionId,
                    amountPaise,
                    currency,
                    status,
                    command.bookingReference(),
                    createdAt
            );
        } catch (Exception ex) {
            throw translateGatewayException("order creation", command.attemptId(), ex);
        }
    }

    @Override
    public GatewayPaymentDetails fetchPayment(String gatewayPaymentId) {
        throw new UnsupportedOperationException(
                "Cashfree payment lookup requires order_id; use fetchOrderPayments(gatewayOrderId) instead.");
    }

    @Override
    public List<GatewayPaymentDetails> fetchOrderPayments(String gatewayOrderId) {
        ensureConfigured();
        try {
            String responseBody = buildClient()
                    .get()
                    .uri("/orders/{orderId}/payments", gatewayOrderId)
                    .retrieve()
                    .body(String.class);

            JsonNode root = objectMapper.readTree(responseBody);
            JsonNode arrayNode = root.isArray() ? root : root.path("items");
            if (!arrayNode.isArray()) {
                return List.of();
            }
            List<GatewayPaymentDetails> result = new ArrayList<>();
            for (JsonNode item : arrayNode) {
                result.add(mapPaymentNode(item, gatewayOrderId));
            }
            return result;
        } catch (Exception ex) {
            throw translateGatewayException("order payments lookup", null, ex);
        }
    }

    @Override
    public GatewayRefundResult createRefund(GatewayRefundCommand command) {
        ensureConfigured();
        if (isBlank(command.gatewayOrderId())) {
            throw new GatewayRejectedException("Cashfree refund requires gatewayOrderId");
        }
        if (isBlank(command.refundReference())) {
            throw new GatewayRejectedException("Cashfree refund requires refundReference");
        }

        String refundId = truncate(command.refundReference().trim(), 40);
        String refundNote = null;
        if (command.notes() != null) {
            refundNote = command.notes().getOrDefault("refund_note", command.notes().get("booking_reference"));
        }
        if (isBlank(refundNote)) {
            refundNote = "Refund " + refundId;
        }

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("refund_amount", paiseToRupees(command.amountPaise()));
        body.put("refund_id", refundId);
        body.put("refund_note", truncate(refundNote, 250));
        body.put("refund_speed", "STANDARD");

        try {
            String responseBody = buildClient()
                    .post()
                    .uri("/orders/{orderId}/refunds", command.gatewayOrderId())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(body)
                    .retrieve()
                    .body(String.class);

            JsonNode root = objectMapper.readTree(responseBody);
            GatewayRefundResult result = mapRefundNode(root, command.gatewayPaymentId(), refundId);
            if (isBlank(result.gatewayRefundId())) {
                throw new GatewayRejectedException("Cashfree create refund response missing cf_refund_id");
            }
            return result;
        } catch (Exception ex) {
            throw translateGatewayException("refund creation", command.refundId(), ex);
        }
    }

    @Override
    public GatewayRefundResult fetchRefund(String gatewayOrderId, String gatewayRefundId, String refundReference) {
        ensureConfigured();
        if (isBlank(gatewayOrderId)) {
            throw new GatewayRejectedException("Cashfree refund lookup requires gatewayOrderId");
        }
        if (!isBlank(refundReference)) {
            try {
                String responseBody = buildClient()
                        .get()
                        .uri("/orders/{orderId}/refunds/{refundId}", gatewayOrderId, refundReference.trim())
                        .retrieve()
                        .body(String.class);

                JsonNode root = objectMapper.readTree(responseBody);
                return mapRefundNode(root, null, refundReference);
            } catch (Exception ex) {
                throw translateGatewayException("refund lookup", null, ex);
            }
        }
        List<GatewayRefundResult> all = fetchOrderRefunds(gatewayOrderId, null);
        if (!isBlank(gatewayRefundId)) {
            for (GatewayRefundResult r : all) {
                if (gatewayRefundId.equals(r.gatewayRefundId()) || gatewayRefundId.equals(r.refundReferenceNote())) {
                    return r;
                }
            }
        }
        throw new GatewayRejectedException("Cashfree refund not found for order " + gatewayOrderId);
    }

    @Override
    public List<GatewayRefundResult> fetchOrderRefunds(String gatewayOrderId, String gatewayPaymentId) {
        ensureConfigured();
        if (isBlank(gatewayOrderId)) {
            return List.of();
        }
        try {
            String responseBody = buildClient()
                    .get()
                    .uri("/orders/{orderId}/refunds", gatewayOrderId)
                    .retrieve()
                    .body(String.class);

            JsonNode root = objectMapper.readTree(responseBody);
            JsonNode arrayNode = root.isArray() ? root : root.path("items");
            if (!arrayNode.isArray()) {
                return List.of();
            }
            List<GatewayRefundResult> result = new ArrayList<>();
            for (JsonNode item : arrayNode) {
                GatewayRefundResult mapped = mapRefundNode(item, gatewayPaymentId, null);
                if (isBlank(gatewayPaymentId) || isBlank(mapped.gatewayPaymentId())
                        || gatewayPaymentId.equals(mapped.gatewayPaymentId())) {
                    result.add(mapped);
                }
            }
            return result;
        } catch (Exception ex) {
            throw translateGatewayException("order refunds lookup", null, ex);
        }
    }

    @Override
    public boolean verifyCheckoutSignature(String gatewayOrderId, String gatewayPaymentId, String signature) {
        // Cashfree checkout verification never relies on frontend callback signatures;
        // payment verification always queries Cashfree GET /orders/{order_id}/payments server-side.
        return false;
    }

    @Override
    public boolean verifyWebhookSignature(String rawPayload, String signatureHeader) {
        // Cashfree requires both x-webhook-signature and x-webhook-timestamp headers.
        return false;
    }

    @Override
    public boolean verifyWebhookSignature(String rawPayload, String signatureHeader, String timestampHeader) {
        PaymentProperties.Cashfree cfg = properties.getCashfree();
        if (cfg == null) {
            return false;
        }
        String effectiveSecret = !isBlank(cfg.getWebhookSecret()) ? cfg.getWebhookSecret() : cfg.getSecretKey();
        if (isBlank(effectiveSecret)) {
            return false;
        }
        return HmacSignatureVerifier.verifyCashfreeWebhookSignature(
                rawPayload, signatureHeader, timestampHeader, effectiveSecret);
    }

    private GatewayPaymentDetails mapPaymentNode(JsonNode node, String fallbackOrderId) {
        String cfPaymentId = scalarTextOrNull(node, "cf_payment_id");
        if (cfPaymentId == null) {
            cfPaymentId = scalarTextOrNull(node, "id");
        }
        String orderId = textOrDefault(node, "order_id", fallbackOrderId);
        int amountPaise = node.has("payment_amount") && !node.get("payment_amount").isNull()
                ? rupeesToPaise(node.get("payment_amount"))
                : (node.has("order_amount") && !node.get("order_amount").isNull()
                    ? rupeesToPaise(node.get("order_amount"))
                    : 0);
        String currency = textOrDefault(node, "payment_currency", textOrDefault(node, "order_currency", "INR"));
        String rawStatus = textOrDefault(node, "payment_status", "UNKNOWN").toUpperCase(Locale.ROOT);
        boolean isCaptured = !node.has("is_captured") || node.path("is_captured").isNull() || node.path("is_captured").asBoolean(true);

        GatewayPaymentStatus status = mapPaymentStatus(rawStatus, isCaptured);

        String method = textOrNull(node, "payment_group");
        if (method == null && node.path("payment_method").isObject()) {
            Iterator<String> names = node.path("payment_method").fieldNames();
            if (names.hasNext()) {
                method = names.next();
            }
        }

        JsonNode errorDetails = node.path("error_details");
        String errorCode = textOrNull(errorDetails, "error_code");
        if (errorCode == null && ("FAILED".equals(rawStatus) || "USER_DROPPED".equals(rawStatus) || "CANCELLED".equals(rawStatus))) {
            errorCode = rawStatus;
        }
        String errorDescription = textOrNull(errorDetails, "error_description");
        if (errorDescription == null) {
            errorDescription = textOrNull(node, "payment_message");
        }

        Instant capturedAt = null;
        if (status == GatewayPaymentStatus.CAPTURED) {
            capturedAt = parseIsoInstant(
                    textOrDefault(node, "payment_completion_time", textOrNull(node, "payment_time")),
                    Instant.now()
            );
        }

        return new GatewayPaymentDetails(
                gatewayName(),
                cfPaymentId,
                orderId,
                amountPaise,
                currency,
                status,
                method,
                errorCode,
                errorDescription,
                capturedAt,
                sanitizePaymentNode(node)
        );
    }

    private GatewayPaymentStatus mapPaymentStatus(String rawStatus, boolean isCaptured) {
        return switch (rawStatus) {
            case "SUCCESS" -> isCaptured ? GatewayPaymentStatus.CAPTURED : GatewayPaymentStatus.AUTHORIZED;
            case "PENDING", "NOT_ATTEMPTED" -> GatewayPaymentStatus.CREATED;
            case "FAILED", "USER_DROPPED", "CANCELLED", "VOID" -> GatewayPaymentStatus.FAILED;
            default -> GatewayPaymentStatus.UNKNOWN;
        };
    }

    private GatewayRefundResult mapRefundNode(JsonNode node, String fallbackPaymentId, String fallbackReference) {
        String cfRefundId = scalarTextOrNull(node, "cf_refund_id");
        if (cfRefundId == null) {
            cfRefundId = textOrNull(node, "refund_id");
        }
        String cfPaymentId = scalarTextOrNull(node, "cf_payment_id");
        if (cfPaymentId == null) {
            cfPaymentId = fallbackPaymentId;
        }
        int amountPaise = node.has("refund_amount") && !node.get("refund_amount").isNull()
                ? rupeesToPaise(node.get("refund_amount"))
                : 0;
        String currency = textOrDefault(node, "refund_currency", "INR");
        String rawStatus = textOrDefault(node, "refund_status", "UNKNOWN").toUpperCase(Locale.ROOT);
        GatewayRefundStatus status = switch (rawStatus) {
            case "SUCCESS" -> GatewayRefundStatus.PROCESSED;
            case "PENDING", "ONHOLD", "INITIALIZED", "PENDING_APPROVAL" -> GatewayRefundStatus.PENDING;
            case "CANCELLED", "FAILED", "REJECTED" -> GatewayRefundStatus.FAILED;
            default -> GatewayRefundStatus.UNKNOWN;
        };
        String failureCode = status == GatewayRefundStatus.FAILED ? rawStatus : null;
        String failureReason = status == GatewayRefundStatus.FAILED ? textOrNull(node, "status_description") : null;
        Instant processedAt = status == GatewayRefundStatus.PROCESSED
                ? parseIsoInstant(textOrNull(node, "processed_at"), Instant.now())
                : null;
        String merchantRefundId = textOrNull(node, "refund_id");
        if (merchantRefundId == null) {
            merchantRefundId = fallbackReference;
        }

        return new GatewayRefundResult(
                gatewayName(),
                cfRefundId,
                cfPaymentId,
                amountPaise,
                currency,
                status,
                failureCode,
                failureReason,
                processedAt,
                merchantRefundId,
                sanitizeRefundNode(node)
        );
    }

    private String sanitizePaymentNode(JsonNode node) {
        try {
            ObjectNode sanitized = objectMapper.createObjectNode();
            copyIfPresent(node, sanitized, "cf_payment_id");
            copyIfPresent(node, sanitized, "order_id");
            copyIfPresent(node, sanitized, "payment_amount");
            copyIfPresent(node, sanitized, "payment_currency");
            copyIfPresent(node, sanitized, "payment_status");
            copyIfPresent(node, sanitized, "payment_group");
            copyIfPresent(node, sanitized, "is_captured");
            copyIfPresent(node, sanitized, "payment_time");
            copyIfPresent(node, sanitized, "payment_completion_time");
            copyIfPresent(node, sanitized, "payment_message");
            copyIfPresent(node, sanitized, "error_details");
            return objectMapper.writeValueAsString(sanitized);
        } catch (Exception ex) {
            return "{}";
        }
    }

    private String sanitizeRefundNode(JsonNode node) {
        try {
            ObjectNode sanitized = objectMapper.createObjectNode();
            copyIfPresent(node, sanitized, "cf_refund_id");
            copyIfPresent(node, sanitized, "cf_payment_id");
            copyIfPresent(node, sanitized, "refund_id");
            copyIfPresent(node, sanitized, "order_id");
            copyIfPresent(node, sanitized, "refund_amount");
            copyIfPresent(node, sanitized, "refund_currency");
            copyIfPresent(node, sanitized, "refund_status");
            copyIfPresent(node, sanitized, "status_description");
            copyIfPresent(node, sanitized, "refund_arn");
            copyIfPresent(node, sanitized, "refund_mode");
            copyIfPresent(node, sanitized, "created_at");
            copyIfPresent(node, sanitized, "processed_at");
            return objectMapper.writeValueAsString(sanitized);
        } catch (Exception ex) {
            return "{}";
        }
    }

    private void copyIfPresent(JsonNode source, ObjectNode target, String field) {
        if (source.has(field) && !source.get(field).isNull()) {
            target.set(field, source.get(field));
        }
    }

    private RestClient buildClient() {
        PaymentProperties.Cashfree cfg = properties.getCashfree();
        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(cfg.getConnectTimeoutMs());
        rf.setReadTimeout(cfg.getReadTimeoutMs());
        String baseUrl = trimTrailingSlash(
                isBlank(cfg.getBaseUrl()) ? "https://sandbox.cashfree.com/pg" : cfg.getBaseUrl().trim());
        String apiVersion = isBlank(cfg.getApiVersion()) ? "2025-01-01" : cfg.getApiVersion().trim();

        return RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(rf)
                .defaultHeader("x-client-id", cfg.getAppId().trim())
                .defaultHeader("x-client-secret", cfg.getSecretKey().trim())
                .defaultHeader("x-api-version", apiVersion)
                .defaultHeader("Accept", MediaType.APPLICATION_JSON_VALUE)
                .build();
    }

    private RuntimeException translateGatewayException(String op, UUID attemptId, Exception ex) {
        if (ex instanceof GatewayRejectedException || ex instanceof GatewayTimeoutException || ex instanceof GatewayUnavailableException) {
            return (RuntimeException) ex;
        }
        if (isTimeout(ex)) {
            log.warn("Cashfree {} timed out [attemptId={}]", op, attemptId);
            return new GatewayTimeoutException("Cashfree " + op + " timed out", ex);
        }
        if (ex instanceof HttpClientErrorException clientEx) {
            log.warn("Cashfree rejected {} [attemptId={}, httpStatus={}]", op, attemptId, clientEx.getStatusCode().value());
            return new GatewayRejectedException("Cashfree rejected " + op + " (" + clientEx.getStatusCode().value() + ")", ex);
        }
        if (ex instanceof HttpServerErrorException serverEx) {
            log.warn("Cashfree unavailable during {} [attemptId={}, httpStatus={}]", op, attemptId, serverEx.getStatusCode().value());
            return new GatewayUnavailableException("Cashfree unavailable during " + op + " (" + serverEx.getStatusCode().value() + ")", ex);
        }
        if (ex instanceof ResourceAccessException) {
            log.warn("Cashfree unreachable during {} [attemptId={}]", op, attemptId);
            return new GatewayUnavailableException("Cashfree gateway unreachable during " + op, ex);
        }
        return new GatewayUnavailableException("Unexpected Cashfree error during " + op, ex);
    }

    private void ensureConfigured() {
        if (!isAvailable()) {
            throw new GatewayUnavailableException("Cashfree gateway is disabled or missing credentials.");
        }
    }

    private boolean isTimeout(Throwable ex) {
        Throwable cursor = ex;
        while (cursor != null) {
            if (cursor instanceof SocketTimeoutException || cursor instanceof HttpTimeoutException) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
    }

    private static BigDecimal paiseToRupees(int paise) {
        return BigDecimal.valueOf(paise, 2);
    }

    private static int rupeesToPaise(JsonNode node) {
        if (node == null || node.isNull() || node.isMissingNode()) {
            return 0;
        }
        BigDecimal bd = node.isNumber() ? node.decimalValue() : new BigDecimal(node.asText().trim());
        return bd.movePointRight(2).setScale(0, RoundingMode.HALF_UP).intValueExact();
    }

    private static Instant parseIsoInstant(String iso, Instant fallback) {
        if (isBlank(iso)) {
            return fallback;
        }
        try {
            return OffsetDateTime.parse(iso.trim()).toInstant();
        } catch (Exception ex) {
            try {
                return Instant.parse(iso.trim());
            } catch (Exception ignored) {
                return fallback;
            }
        }
    }

    private static String generateOrderId(String bookingReference, int attemptNumber) {
        String refPart = sanitizeAlphaNum(bookingReference != null ? bookingReference : "BK", 18);
        String rand = UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        return truncate("gf_" + refPart + "_a" + Math.max(1, attemptNumber) + "_" + rand, 50);
    }

    private static String normalizePhone(String rawPhone) {
        if (!isBlank(rawPhone)) {
            String digits = rawPhone.replaceAll("\\D", "");
            if (digits.length() >= 10) {
                return digits.substring(digits.length() - 10);
            }
        }
        return "9999999999";
    }

    private static String sanitizeAlphaNum(String input, int maxLen) {
        String cleaned = input.replaceAll("[^a-zA-Z0-9_-]", "_");
        return truncate(cleaned, maxLen);
    }

    private static String trimTrailingSlash(String url) {
        return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
    }

    private static String scalarTextOrNull(JsonNode node, String field) {
        JsonNode val = node.path(field);
        if (val.isMissingNode() || val.isNull()) {
            return null;
        }
        String text = val.asText();
        return text == null || text.isBlank() ? null : text.trim();
    }

    private static String textOrNull(JsonNode node, String field) {
        JsonNode val = node.path(field);
        return (val.isMissingNode() || val.isNull() || val.asText().isBlank()) ? null : val.asText();
    }

    private static String textOrDefault(JsonNode node, String field, String fallback) {
        String v = textOrNull(node, field);
        return v != null ? v : fallback;
    }

    private static String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static boolean isBlank(String s) {
        return s == null || s.trim().isEmpty();
    }
}
