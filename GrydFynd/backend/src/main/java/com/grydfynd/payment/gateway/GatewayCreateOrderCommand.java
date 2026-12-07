package com.grydfynd.payment.gateway;

import java.util.Map;
import java.util.UUID;

public record GatewayCreateOrderCommand(
        UUID attemptId,
        UUID bookingId,
        String bookingReference,
        int attemptNumber,
        int amountPaise,
        String currency,
        UUID customerId,
        String customerName,
        String customerEmail,
        String customerPhone,
        Map<String, String> notes
) {}
