package com.grydfynd.payment.controller;

import com.grydfynd.auth.security.UserPrincipal;
import com.grydfynd.payment.dto.*;
import com.grydfynd.payment.gateway.PaymentGateway;
import com.grydfynd.payment.gateway.PaymentGatewayRegistry;
import com.grydfynd.payment.service.PaymentOrchestrationService;
import com.grydfynd.payment.service.PaymentOrderService;
import com.grydfynd.payment.service.PaymentVerificationService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Optional;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/payments")
public class PaymentController {

    private final PaymentGatewayRegistry gatewayRegistry;
    private final PaymentOrderService paymentOrderService;
    private final PaymentVerificationService paymentVerificationService;
    private final PaymentOrchestrationService orchestrationService;

    public PaymentController(
            PaymentGatewayRegistry gatewayRegistry,
            PaymentOrderService paymentOrderService,
            PaymentVerificationService paymentVerificationService,
            PaymentOrchestrationService orchestrationService) {
        this.gatewayRegistry = gatewayRegistry;
        this.paymentOrderService = paymentOrderService;
        this.paymentVerificationService = paymentVerificationService;
        this.orchestrationService = orchestrationService;
    }

    @GetMapping("/config")
    public ResponseEntity<PaymentGatewayConfigResponse> getConfig() {
        Optional<PaymentGateway> active = gatewayRegistry.findActiveCheckoutGateway();
        if (active.isEmpty()) {
            return ResponseEntity.ok(new PaymentGatewayConfigResponse(
                    false,
                    "DISABLED",
                    false,
                    null,
                    null,
                    "Online payments are currently disabled. Contact the venue or wait until gateway credentials are enabled."
            ));
        }
        PaymentGateway gw = active.get();
        return ResponseEntity.ok(new PaymentGatewayConfigResponse(
                true,
                gw.gatewayName(),
                gw.isSimulated(),
                gw.gatewayName(),
                gw.publicCheckoutKey(),
                gw.isSimulated()
                        ? "Development simulated gateway active (non-production test checkout)."
                        : "Cashfree sandbox checkout active."
        ));
    }

    @PostMapping("/orders")
    public ResponseEntity<PaymentOrderResponse> createOrder(
            @Valid @RequestBody CreatePaymentOrderRequest request,
            @RequestHeader(value = "Idempotency-Key", required = true) String idempotencyKey,
            @AuthenticationPrincipal UserPrincipal principal) {
        PaymentOrderResponse response = paymentOrderService.createOrder(
                request.bookingId(),
                principal.getId(),
                idempotencyKey
        );
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/verify")
    public ResponseEntity<BookingPaymentStatusResponse> verifyPayment(
            @Valid @RequestBody VerifyPaymentRequest request,
            @AuthenticationPrincipal UserPrincipal principal) {
        BookingPaymentStatusResponse response =
                paymentVerificationService.verifyCheckoutPayment(request, principal.getId());
        return ResponseEntity.ok(response);
    }

    @GetMapping("/bookings/{bookingId}")
    public ResponseEntity<BookingPaymentStatusResponse> getBookingPaymentStatus(
            @PathVariable UUID bookingId,
            @AuthenticationPrincipal UserPrincipal principal) {
        BookingPaymentStatusResponse response =
                orchestrationService.getBookingPaymentStatus(bookingId, principal.getId());
        return ResponseEntity.ok(response);
    }
}
