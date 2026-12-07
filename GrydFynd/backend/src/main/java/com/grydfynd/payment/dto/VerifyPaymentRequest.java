package com.grydfynd.payment.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import java.util.UUID;

public record VerifyPaymentRequest(
        @NotNull(message = "bookingId is required")
        UUID bookingId,
        UUID attemptId,
        @NotBlank(message = "gatewayOrderId is required")
        String gatewayOrderId,
        String gatewayPaymentId,
        String gatewaySignature
) {}
