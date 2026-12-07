package com.grydfynd.payment.gateway;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.HexFormat;

/**
 * Constant-time HMAC-SHA256 verification helper for gateway callbacks and webhooks.
 * Supports Cashfree Base64(HMAC-SHA256(timestamp + rawBody, secret)) as well as
 * hex-encoded HMAC-SHA256 signatures for the isolated simulated dev gateway.
 */
public final class HmacSignatureVerifier {

    private HmacSignatureVerifier() {}

    public static String computeHmacSha256Hex(String payload, String secret) {
        return HexFormat.of().formatHex(computeHmacSha256Bytes(payload, secret));
    }

    public static String computeHmacSha256Base64(String payload, String secret) {
        return Base64.getEncoder().encodeToString(computeHmacSha256Bytes(payload, secret));
    }

    private static byte[] computeHmacSha256Bytes(String payload, String secret) {
        if (payload == null || secret == null || secret.isBlank()) {
            throw new IllegalArgumentException("Payload and secret must be non-empty for HMAC signing");
        }
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            SecretKeySpec keySpec = new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
            mac.init(keySpec);
            return mac.doFinal(payload.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to compute HMAC-SHA256 signature", ex);
        }
    }

    public static boolean verifyCheckoutSignature(
            String gatewayOrderId,
            String gatewayPaymentId,
            String providedSignature,
            String secret) {
        if (gatewayOrderId == null || gatewayPaymentId == null || providedSignature == null || secret == null || secret.isBlank()) {
            return false;
        }
        String payload = gatewayOrderId + "|" + gatewayPaymentId;
        String expected = computeHmacSha256Hex(payload, secret);
        return constantTimeEqualsIgnoreCase(expected, providedSignature.trim());
    }

    public static boolean verifyWebhookSignature(String rawBody, String providedSignature, String webhookSecret) {
        if (rawBody == null || providedSignature == null || providedSignature.isBlank()
                || webhookSecret == null || webhookSecret.isBlank()) {
            return false;
        }
        String expected = computeHmacSha256Hex(rawBody, webhookSecret);
        return constantTimeEqualsIgnoreCase(expected, providedSignature.trim());
    }

    /**
     * Cashfree official webhook signature verification:
     * signedPayload = timestamp + rawBody
     * signature = Base64(HMAC_SHA256(signedPayload, secretKey))
     */
    public static boolean verifyCashfreeWebhookSignature(
            String rawBody,
            String providedSignature,
            String timestampHeader,
            String secret) {
        if (rawBody == null
                || providedSignature == null || providedSignature.isBlank()
                || timestampHeader == null || timestampHeader.isBlank()
                || secret == null || secret.isBlank()) {
            return false;
        }
        String signedPayload = timestampHeader.trim() + rawBody;
        String expected = computeHmacSha256Base64(signedPayload, secret);
        return constantTimeEqualsExact(expected, providedSignature.trim());
    }

    public static String sha256Hex(String input) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest((input != null ? input : "").getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to compute SHA-256 hash", ex);
        }
    }

    private static boolean constantTimeEqualsIgnoreCase(String a, String b) {
        byte[] left = a.toLowerCase().getBytes(StandardCharsets.UTF_8);
        byte[] right = b.toLowerCase().getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(left, right);
    }

    private static boolean constantTimeEqualsExact(String a, String b) {
        byte[] left = a.getBytes(StandardCharsets.UTF_8);
        byte[] right = b.getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(left, right);
    }
}
