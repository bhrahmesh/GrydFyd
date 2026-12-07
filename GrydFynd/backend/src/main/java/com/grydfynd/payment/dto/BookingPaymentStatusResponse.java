package com.grydfynd.payment.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record BookingPaymentStatusResponse(
        UUID bookingId,
        String bookingReference,
        String bookingStatus,
        String paymentOutcome,
        int priceSnapshotPaise,
        int paidPaise,
        int remainingPaise,
        int refundedPaise,
        int pendingRefundPaise,
        String currency,
        Instant reservationExpiresAt,
        Instant paymentDeadlineAt,
        Instant serverTime,
        boolean onlinePaymentAvailable,
        String gatewayMode,
        boolean simulated,
        String checkoutKey,
        PaymentAttemptSummary latestAttempt,
        List<PaymentRecordResponse> payments,
        List<CompensationSummary> compensations,
        List<RefundResponse> refunds,
        List<PaymentCorrectionResponse> corrections
) {
    public record PaymentAttemptSummary(
            UUID attemptId,
            int attemptNumber,
            String status,
            String gatewayName,
            boolean simulated,
            String gatewayOrderId,
            String paymentSessionId,
            String gatewayPaymentId,
            int amountPaise,
            String currency,
            String failureCode,
            String failureReason,
            Instant expiresAt,
            Instant updatedAt
    ) {}

    public record CompensationSummary(
            UUID compensationId,
            String compensationType,
            int amountPaise,
            String currency,
            String status,
            String reason,
            Instant createdAt,
            UUID linkedRefundId,
            String linkedRefundReference,
            String linkedRefundStatus,
            Instant resolvedAt
    ) {}
}
