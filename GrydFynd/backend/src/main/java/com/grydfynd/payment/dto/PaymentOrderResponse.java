package com.grydfynd.payment.dto;

import java.time.Instant;
import java.util.UUID;

public record PaymentOrderResponse(
        UUID attemptId,
        UUID bookingId,
        String bookingReference,
        String bookingStatus,
        String paymentOutcome,
        String attemptStatus,
        String gatewayName,
        boolean simulated,
        String gatewayOrderId,
        String paymentSessionId,
        String checkoutKey,
        int amountPaise,
        String currency,
        Instant paymentDeadlineAt,
        Instant reservationExpiresAt,
        Instant serverTime,
        String customerName,
        String customerEmail,
        String customerPhone
) {}
