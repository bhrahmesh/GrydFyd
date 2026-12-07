package com.grydfynd.payment.gateway;

import java.util.Map;
import java.util.UUID;

public record GatewayRefundCommand(
        UUID refundId,
        String refundReference,
        String gatewayOrderId,
        String gatewayPaymentId,
        int amountPaise,
        String currency,
        Map<String, String> notes
) {}
