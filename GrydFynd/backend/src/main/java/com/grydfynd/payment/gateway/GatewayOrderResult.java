package com.grydfynd.payment.gateway;

import java.time.Instant;

public record GatewayOrderResult(
        String gatewayName,
        String gatewayOrderId,
        String paymentSessionId,
        int amountPaise,
        String currency,
        String status,
        String receipt,
        Instant createdAt
) {}
