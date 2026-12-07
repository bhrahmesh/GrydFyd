package com.grydfynd.payment.service;

import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.enums.ActorType;
import com.grydfynd.booking.repository.BookingDetailsRepository;
import com.grydfynd.common.exception.ResourceNotFoundException;
import com.grydfynd.payment.dto.BookingPaymentStatusResponse;
import com.grydfynd.payment.dto.VerifyPaymentRequest;
import com.grydfynd.payment.entity.PaymentAttempt;
import com.grydfynd.payment.enums.PaymentAttemptStatus;
import com.grydfynd.payment.exception.PaymentVerificationException;
import com.grydfynd.payment.gateway.GatewayPaymentDetails;
import com.grydfynd.payment.gateway.GatewayPaymentStatus;
import com.grydfynd.payment.gateway.PaymentGateway;
import com.grydfynd.payment.gateway.PaymentGatewayRegistry;
import com.grydfynd.payment.repository.PaymentAttemptRepository;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.UUID;

/**
 * Verifies checkout payments and cross-checks authoritative payment state
 * via the gateway API outside PostgreSQL locks before calling PaymentOrchestrationService.
 */
@Service
public class PaymentVerificationService {

    private final BookingDetailsRepository bookingDetailsRepository;
    private final PaymentAttemptRepository attemptRepository;
    private final PaymentGatewayRegistry gatewayRegistry;
    private final PaymentOrchestrationService orchestrationService;

    public PaymentVerificationService(
            BookingDetailsRepository bookingDetailsRepository,
            PaymentAttemptRepository attemptRepository,
            PaymentGatewayRegistry gatewayRegistry,
            PaymentOrchestrationService orchestrationService) {
        this.bookingDetailsRepository = bookingDetailsRepository;
        this.attemptRepository = attemptRepository;
        this.gatewayRegistry = gatewayRegistry;
        this.orchestrationService = orchestrationService;
    }

    public BookingPaymentStatusResponse verifyCheckoutPayment(VerifyPaymentRequest request, UUID actorUserId) {
        BookingDetails booking = bookingDetailsRepository.findByIdWithFullDetails(request.bookingId())
                .orElseThrow(() -> new ResourceNotFoundException("Booking not found: " + request.bookingId()));

        if (booking.getCustomer() == null || !booking.getCustomer().getId().equals(actorUserId)) {
            throw new AccessDeniedException("Access denied: This booking does not belong to you.");
        }

        PaymentAttempt attempt = resolveAttempt(request);
        if (!attempt.getBooking().getId().equals(booking.getId())) {
            throw new PaymentVerificationException("Payment attempt does not belong to the specified booking.");
        }

        if (attempt.getGatewayOrderId() == null || !attempt.getGatewayOrderId().equals(request.gatewayOrderId().trim())) {
            throw new PaymentVerificationException("Gateway order ID mismatch.");
        }

        PaymentGateway gateway = gatewayRegistry.requireByName(attempt.getGatewayName());

        if (gateway.isSimulated()) {
            String paymentId = request.gatewayPaymentId() != null ? request.gatewayPaymentId().trim() : "";
            String sig = request.gatewaySignature() != null ? request.gatewaySignature().trim() : "";
            if (paymentId.isEmpty() || sig.isEmpty()) {
                throw new PaymentVerificationException("Simulated payment verification requires paymentId and signature.");
            }
            if (!gateway.verifyCheckoutSignature(attempt.getGatewayOrderId(), paymentId, sig)) {
                throw new PaymentVerificationException("Invalid checkout payment signature.");
            }
            if (attempt.getStatus() == PaymentAttemptStatus.CAPTURED
                    && paymentId.equals(attempt.getGatewayPaymentId())) {
                return orchestrationService.getBookingPaymentStatus(booking.getId(), actorUserId);
            }
            GatewayPaymentDetails details = gateway.fetchPayment(paymentId);
            validateAndRecordPayment(booking, attempt, details, sig, actorUserId);
            return orchestrationService.getBookingPaymentStatus(booking.getId(), actorUserId);
        }

        // Cashfree: Never trust frontend redirect params as proof of payment.
        // Idempotent short-circuit if already captured.
        if (attempt.getStatus() == PaymentAttemptStatus.CAPTURED) {
            return orchestrationService.getBookingPaymentStatus(booking.getId(), actorUserId);
        }

        // Fetch authoritative payments directly from Cashfree GET /orders/{order_id}/payments outside DB locks
        List<GatewayPaymentDetails> orderPayments = gateway.fetchOrderPayments(attempt.getGatewayOrderId());
        if (orderPayments.isEmpty()) {
            return orchestrationService.getBookingPaymentStatus(booking.getId(), actorUserId);
        }

        GatewayPaymentDetails selected = selectAuthoritativePayment(orderPayments);
        validateAndRecordPayment(booking, attempt, selected, null, actorUserId);

        return orchestrationService.getBookingPaymentStatus(booking.getId(), actorUserId);
    }

    private void validateAndRecordPayment(
            BookingDetails booking,
            PaymentAttempt attempt,
            GatewayPaymentDetails details,
            String signature,
            UUID actorUserId) {
        if (details.gatewayOrderId() == null || !details.gatewayOrderId().equals(attempt.getGatewayOrderId())) {
            throw new PaymentVerificationException("Gateway payment order association mismatch.");
        }
        if (details.status() == GatewayPaymentStatus.CAPTURED) {
            if (details.amountPaise() != attempt.getAmountPaise()) {
                throw new PaymentVerificationException(
                        "Authoritative gateway amount (" + details.amountPaise()
                                + ") does not match expected attempt amount (" + attempt.getAmountPaise() + ").");
            }
            if (!attempt.getCurrency().equalsIgnoreCase(details.currency())) {
                throw new PaymentVerificationException(
                        "Authoritative gateway currency (" + details.currency()
                                + ") does not match expected currency (" + attempt.getCurrency() + ").");
            }
            orchestrationService.recordCapturedPayment(
                    attempt.getId(),
                    details,
                    signature,
                    ActorType.USER,
                    actorUserId,
                    "CHECKOUT_VERIFY"
            );
        } else {
            orchestrationService.recordNonCapturedOutcome(
                    attempt.getId(),
                    details,
                    "Payment status reported as " + details.status() + " (awaiting completion or failed)"
            );
        }
    }

    private GatewayPaymentDetails selectAuthoritativePayment(List<GatewayPaymentDetails> payments) {
        return payments.stream()
                .filter(p -> p.status() == GatewayPaymentStatus.CAPTURED)
                .findFirst()
                .or(() -> payments.stream()
                        .filter(p -> p.status() == GatewayPaymentStatus.CREATED || p.status() == GatewayPaymentStatus.AUTHORIZED)
                        .findFirst())
                .orElse(payments.get(payments.size() - 1));
    }

    private PaymentAttempt resolveAttempt(VerifyPaymentRequest request) {
        if (request.attemptId() != null) {
            return attemptRepository.findById(request.attemptId())
                    .orElseThrow(() -> new ResourceNotFoundException("Payment attempt not found: " + request.attemptId()));
        }
        String orderId = request.gatewayOrderId().trim();
        return attemptRepository.findByGatewayNameAndGatewayOrderId("CASHFREE", orderId)
                .or(() -> attemptRepository.findByGatewayNameAndGatewayOrderId("SIMULATED_DEV", orderId))
                .orElseThrow(() -> new PaymentVerificationException(
                        "No payment attempt associated with order: " + request.gatewayOrderId()));
    }
}
