package com.grydfynd.payment.gateway;

import com.grydfynd.payment.config.PaymentProperties;
import com.grydfynd.payment.enums.GatewayType;
import com.grydfynd.payment.exception.GatewayRejectedException;
import com.grydfynd.payment.exception.GatewayUnavailableException;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Explicitly isolated development/test-only simulated gateway for browser E2E verification.
 * Forbidden under production profiles; transactions are flagged SIMULATED_DEV, never GATEWAY_VERIFIED.
 */
@Component
@Profile({"dev", "test"})
public class SimulatedPaymentGateway implements PaymentGateway {

    private static final String SIM_SECRET = "grydfynd-dev-sim-secret-not-for-prod";
    private static final String SIM_WEBHOOK_SECRET = "grydfynd-dev-sim-webhook-not-for-prod";

    private final PaymentProperties properties;
    private final AtomicLong seq = new AtomicLong(System.currentTimeMillis());

    private String nextSuffix() {
        return seq.incrementAndGet() + "_" + UUID.randomUUID().toString().replace("-", "").substring(0, 6);
    }
    private final Map<String, GatewayOrderResult> orders = new ConcurrentHashMap<>();
    private final Map<String, List<GatewayPaymentDetails>> paymentsByOrder = new ConcurrentHashMap<>();
    private final Map<String, GatewayPaymentDetails> paymentsById = new ConcurrentHashMap<>();
    private final Map<String, GatewayRefundResult> refundsById = new ConcurrentHashMap<>();
    private final Map<String, List<GatewayRefundResult>> refundsByPayment = new ConcurrentHashMap<>();
    private final Map<String, GatewayRefundResult> refundsByReference = new ConcurrentHashMap<>();
    private final AtomicReference<GatewayRefundStatus> nextRefundOutcome = new AtomicReference<>();

    public SimulatedPaymentGateway(PaymentProperties properties) {
        this.properties = properties;
    }

    @Override
    public String gatewayName() {
        return GatewayType.SIMULATED_DEV.name();
    }

    @Override
    public boolean isSimulated() {
        return true;
    }

    @Override
    public boolean isAvailable() {
        return properties.isSimulatedGatewayEnabled();
    }

    @Override
    public String publicCheckoutKey() {
        if (!isAvailable()) {
            throw new GatewayUnavailableException("Simulated payment gateway is disabled.");
        }
        return "sim_dev_key_not_cashfree";
    }

    @Override
    public GatewayOrderResult createOrder(GatewayCreateOrderCommand command) {
        if (!isAvailable()) {
            throw new GatewayUnavailableException("Simulated payment gateway is disabled.");
        }
        String orderId = "sim_order_" + nextSuffix();
        String sessionId = "sim_session_" + orderId;
        GatewayOrderResult result = new GatewayOrderResult(
                gatewayName(),
                orderId,
                sessionId,
                command.amountPaise(),
                command.currency(),
                "created",
                command.bookingReference(),
                Instant.now()
        );
        orders.put(orderId, result);
        paymentsByOrder.put(orderId, new ArrayList<>());
        return result;
    }

    @Override
    public GatewayPaymentDetails fetchPayment(String gatewayPaymentId) {
        if (!isAvailable()) {
            throw new GatewayUnavailableException("Simulated payment gateway is disabled.");
        }
        GatewayPaymentDetails found = paymentsById.get(gatewayPaymentId);
        if (found == null) {
            return new GatewayPaymentDetails(
                    gatewayName(),
                    gatewayPaymentId,
                    null,
                    0,
                    "INR",
                    GatewayPaymentStatus.UNKNOWN,
                    "simulated",
                    "NOT_FOUND",
                    "Simulated payment not found",
                    null,
                    "{}"
            );
        }
        return found;
    }

    @Override
    public List<GatewayPaymentDetails> fetchOrderPayments(String gatewayOrderId) {
        if (!isAvailable()) {
            throw new GatewayUnavailableException("Simulated payment gateway is disabled.");
        }
        return new ArrayList<>(paymentsByOrder.getOrDefault(gatewayOrderId, List.of()));
    }

    @Override
    public GatewayRefundResult createRefund(GatewayRefundCommand command) {
        if (!isAvailable()) {
            throw new GatewayUnavailableException("Simulated payment gateway is disabled.");
        }
        if (command.refundReference() != null) {
            GatewayRefundResult existing = refundsByReference.get(command.refundReference());
            if (existing != null) {
                return existing;
            }
        }
        GatewayRefundStatus forced = nextRefundOutcome.getAndSet(null);
        GatewayRefundStatus status = forced != null ? forced : GatewayRefundStatus.PROCESSED;
        String refundId = "sim_rfnd_" + nextSuffix();
        String failureCode = status == GatewayRefundStatus.FAILED ? "SIMULATED_REFUND_FAILED" : null;
        String failureReason = status == GatewayRefundStatus.FAILED ? "Simulated gateway refund failure" : null;
        Instant processedAt = status == GatewayRefundStatus.PROCESSED ? Instant.now() : null;
        GatewayRefundResult result = new GatewayRefundResult(
                gatewayName(),
                refundId,
                command.gatewayPaymentId(),
                command.amountPaise(),
                command.currency() != null ? command.currency() : "INR",
                status,
                failureCode,
                failureReason,
                processedAt,
                command.refundReference(),
                "{\"id\":\"" + refundId + "\",\"payment_id\":\"" + command.gatewayPaymentId()
                        + "\",\"status\":\"" + status.name().toLowerCase(Locale.ROOT) + "\",\"simulated\":true}"
        );
        refundsById.put(refundId, result);
        refundsByPayment.computeIfAbsent(command.gatewayPaymentId(), k -> new ArrayList<>()).add(result);
        if (command.refundReference() != null) {
            refundsByReference.put(command.refundReference(), result);
        }
        return result;
    }

    @Override
    public GatewayRefundResult fetchRefund(String gatewayOrderId, String gatewayRefundId, String refundReference) {
        if (!isAvailable()) {
            throw new GatewayUnavailableException("Simulated payment gateway is disabled.");
        }
        GatewayRefundResult found = gatewayRefundId != null ? refundsById.get(gatewayRefundId) : null;
        if (found == null && refundReference != null) {
            found = refundsByReference.get(refundReference);
        }
        if (found == null) {
            throw new GatewayRejectedException("Simulated refund not found: " + gatewayRefundId);
        }
        return found;
    }

    @Override
    public List<GatewayRefundResult> fetchOrderRefunds(String gatewayOrderId, String gatewayPaymentId) {
        if (!isAvailable()) {
            throw new GatewayUnavailableException("Simulated payment gateway is disabled.");
        }
        return new ArrayList<>(refundsByPayment.getOrDefault(gatewayPaymentId, List.of()));
    }

    public void setNextSimulatedRefundOutcome(GatewayRefundStatus status) {
        nextRefundOutcome.set(status);
    }

    public GatewayRefundResult updateSimulatedRefundStatus(
            String gatewayRefundId,
            GatewayRefundStatus status,
            String failureCode,
            String failureReason) {
        GatewayRefundResult existing = refundsById.get(gatewayRefundId);
        if (existing == null) {
            throw new GatewayRejectedException("Simulated refund not found: " + gatewayRefundId);
        }
        GatewayRefundResult updated = new GatewayRefundResult(
                existing.gatewayName(),
                existing.gatewayRefundId(),
                existing.gatewayPaymentId(),
                existing.amountPaise(),
                existing.currency(),
                status,
                failureCode,
                failureReason,
                status == GatewayRefundStatus.PROCESSED ? Instant.now() : null,
                existing.refundReferenceNote(),
                "{\"id\":\"" + existing.gatewayRefundId() + "\",\"payment_id\":\"" + existing.gatewayPaymentId()
                        + "\",\"status\":\"" + status.name().toLowerCase(Locale.ROOT) + "\",\"simulated\":true}"
        );
        refundsById.put(gatewayRefundId, updated);
        if (existing.refundReferenceNote() != null) {
            refundsByReference.put(existing.refundReferenceNote(), updated);
        }
        return updated;
    }

    @Override
    public boolean verifyCheckoutSignature(String gatewayOrderId, String gatewayPaymentId, String signature) {
        return HmacSignatureVerifier.verifyCheckoutSignature(gatewayOrderId, gatewayPaymentId, signature, SIM_SECRET);
    }

    @Override
    public boolean verifyWebhookSignature(String rawPayload, String signatureHeader) {
        return HmacSignatureVerifier.verifyWebhookSignature(rawPayload, signatureHeader, SIM_WEBHOOK_SECRET);
    }

    /**
     * Records a simulated outcome in dev/test and returns callback params or status.
     */
    public GatewayPaymentDetails simulatePaymentOutcome(
            String gatewayOrderId,
            int amountPaise,
            String currency,
            GatewayPaymentStatus status,
            String method,
            String errorCode,
            String errorDescription) {
        if (!isAvailable()) {
            throw new GatewayUnavailableException("Simulated payment gateway is disabled.");
        }
        String paymentId = "sim_pay_" + nextSuffix();
        Instant capturedAt = status == GatewayPaymentStatus.CAPTURED ? Instant.now() : null;
        GatewayPaymentDetails details = new GatewayPaymentDetails(
                gatewayName(),
                paymentId,
                gatewayOrderId,
                amountPaise,
                currency,
                status,
                method != null ? method : "simulated_upi",
                errorCode,
                errorDescription,
                capturedAt,
                "{\"id\":\"" + paymentId + "\",\"order_id\":\"" + gatewayOrderId + "\",\"status\":\""
                        + status.name().toLowerCase(Locale.ROOT) + "\",\"simulated\":true}"
        );
        paymentsById.put(paymentId, details);
        paymentsByOrder.computeIfAbsent(gatewayOrderId, k -> new ArrayList<>()).add(details);
        return details;
    }

    public String signSimulatedCheckout(String gatewayOrderId, String gatewayPaymentId) {
        return HmacSignatureVerifier.computeHmacSha256Hex(gatewayOrderId + "|" + gatewayPaymentId, SIM_SECRET);
    }

    public String signSimulatedWebhook(String rawPayload) {
        return HmacSignatureVerifier.computeHmacSha256Hex(rawPayload, SIM_WEBHOOK_SECRET);
    }
}
