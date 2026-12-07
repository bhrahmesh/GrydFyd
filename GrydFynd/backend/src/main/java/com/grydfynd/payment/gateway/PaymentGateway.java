package com.grydfynd.payment.gateway;

import java.util.List;

/**
 * Isolated gateway contract separating core payment orchestration from provider HTTP mechanics.
 */
public interface PaymentGateway {

    String gatewayName();

    boolean isSimulated();

    boolean isAvailable();

    String publicCheckoutKey();

    GatewayOrderResult createOrder(GatewayCreateOrderCommand command);

    GatewayPaymentDetails fetchPayment(String gatewayPaymentId);

    List<GatewayPaymentDetails> fetchOrderPayments(String gatewayOrderId);

    GatewayRefundResult createRefund(GatewayRefundCommand command);

    GatewayRefundResult fetchRefund(String gatewayOrderId, String gatewayRefundId, String refundReference);

    List<GatewayRefundResult> fetchOrderRefunds(String gatewayOrderId, String gatewayPaymentId);

    boolean verifyCheckoutSignature(String gatewayOrderId, String gatewayPaymentId, String signature);

    boolean verifyWebhookSignature(String rawPayload, String signatureHeader);

    default boolean verifyWebhookSignature(String rawPayload, String signatureHeader, String timestampHeader) {
        return verifyWebhookSignature(rawPayload, signatureHeader);
    }
}
