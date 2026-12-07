package com.grydfynd.payment.controller;

import com.grydfynd.payment.dto.WebhookReceiptResponse;
import com.grydfynd.payment.service.WebhookProcessingService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/webhooks")
public class WebhookController {

    private final WebhookProcessingService webhookProcessingService;

    public WebhookController(WebhookProcessingService webhookProcessingService) {
        this.webhookProcessingService = webhookProcessingService;
    }

    /**
     * Authoritative Cashfree webhook endpoint.
     * Verifies x-webhook-signature using x-webhook-timestamp + exact unmodified raw request body.
     */
    @PostMapping("/cashfree")
    public ResponseEntity<WebhookReceiptResponse> receiveCashfreeWebhook(
            @RequestBody String rawBody,
            @RequestHeader(value = "x-webhook-signature", required = false) String signature,
            @RequestHeader(value = "x-webhook-timestamp", required = false) String timestamp,
            @RequestHeader(value = "x-idempotency-key", required = false) String idempotencyKey) {
        WebhookReceiptResponse response = webhookProcessingService.receiveCashfreeWebhook(
                rawBody, signature, timestamp, idempotencyKey);
        return ResponseEntity.ok(response);
    }
}
