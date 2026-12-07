package com.grydfynd.payment.service;

import com.grydfynd.auth.entity.User;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.entity.ReservationAuditEvent;
import com.grydfynd.booking.enums.ActorType;
import com.grydfynd.booking.repository.BookingDetailsRepository;
import com.grydfynd.booking.repository.ReservationAuditEventRepository;
import com.grydfynd.calendar.realtime.CalendarChangeType;
import com.grydfynd.calendar.realtime.CalendarChangedEvent;
import com.grydfynd.common.exception.ResourceNotFoundException;
import com.grydfynd.financial.posting.FinancialPostingService;
import com.grydfynd.inventory.entity.InventoryReservation;
import com.grydfynd.inventory.enums.ReservationStatus;
import com.grydfynd.inventory.repository.InventoryReservationRepository;
import com.grydfynd.payment.dto.BookingPaymentStatusResponse;
import com.grydfynd.payment.dto.PaymentCorrectionResponse;
import com.grydfynd.payment.dto.PaymentRecordResponse;
import com.grydfynd.payment.dto.RefundResponse;
import com.grydfynd.payment.entity.PaymentAttempt;
import com.grydfynd.payment.entity.PaymentCompensation;
import com.grydfynd.payment.entity.PaymentRecord;
import com.grydfynd.payment.entity.Refund;
import com.grydfynd.payment.enums.*;
import com.grydfynd.payment.gateway.GatewayPaymentDetails;
import com.grydfynd.payment.gateway.GatewayPaymentStatus;
import com.grydfynd.payment.gateway.PaymentGateway;
import com.grydfynd.payment.gateway.PaymentGatewayRegistry;
import com.grydfynd.payment.repository.PaymentAttemptRepository;
import com.grydfynd.payment.repository.PaymentCompensationRepository;
import com.grydfynd.payment.repository.PaymentCorrectionRepository;
import com.grydfynd.payment.repository.PaymentRecordRepository;
import com.grydfynd.payment.repository.RefundRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Shared transactional state-transition orchestrator invoked identically by checkout
 * verification, Cashfree webhook processing, and scheduled recovery.
 *
 * <p>Always acquires row locks in canonical order:
 * {@code inventory_reservations -> booking_details -> payment_attempts}.
 */
@Service
public class PaymentOrchestrationService {

    private static final Logger log = LoggerFactory.getLogger(PaymentOrchestrationService.class);

    private final InventoryReservationRepository reservationRepository;
    private final BookingDetailsRepository bookingDetailsRepository;
    private final PaymentAttemptRepository attemptRepository;
    private final PaymentRecordRepository paymentRecordRepository;
    private final PaymentCompensationRepository compensationRepository;
    private final PaymentCorrectionRepository correctionRepository;
    private final RefundRepository refundRepository;
    private final ReservationAuditEventRepository auditRepository;
    private final PaymentGatewayRegistry gatewayRegistry;
    private final ReconciliationQueueService reconciliationQueueService;
    private final FinancialPostingService financialPostingService;
    private final ApplicationEventPublisher eventPublisher;

    public PaymentOrchestrationService(
            InventoryReservationRepository reservationRepository,
            BookingDetailsRepository bookingDetailsRepository,
            PaymentAttemptRepository attemptRepository,
            PaymentRecordRepository paymentRecordRepository,
            PaymentCompensationRepository compensationRepository,
            PaymentCorrectionRepository correctionRepository,
            RefundRepository refundRepository,
            ReservationAuditEventRepository auditRepository,
            PaymentGatewayRegistry gatewayRegistry,
            ReconciliationQueueService reconciliationQueueService,
            FinancialPostingService financialPostingService,
            ApplicationEventPublisher eventPublisher) {
        this.reservationRepository = reservationRepository;
        this.bookingDetailsRepository = bookingDetailsRepository;
        this.attemptRepository = attemptRepository;
        this.paymentRecordRepository = paymentRecordRepository;
        this.compensationRepository = compensationRepository;
        this.correctionRepository = correctionRepository;
        this.refundRepository = refundRepository;
        this.auditRepository = auditRepository;
        this.gatewayRegistry = gatewayRegistry;
        this.reconciliationQueueService = reconciliationQueueService;
        this.financialPostingService = financialPostingService;
        this.eventPublisher = eventPublisher;
    }

    public record CaptureProcessingResult(
            UUID paymentRecordId,
            boolean duplicateIgnored,
            boolean bookingConfirmed,
            boolean compensationCreated
    ) {}

    /**
     * Persists a verified captured payment exactly once and confirms the reservation if eligible,
     * or records a durable M9B compensation requirement if expired/cancelled/duplicate.
     */
    @Transactional
    public CaptureProcessingResult recordCapturedPayment(
            UUID attemptId,
            GatewayPaymentDetails details,
            String checkoutSignature,
            ActorType actorType,
            UUID actorUserId,
            String sourceTag) {

        PaymentAttempt attemptRef = attemptRepository.findById(attemptId)
                .orElseThrow(() -> new ResourceNotFoundException("Payment attempt not found: " + attemptId));

        // Canonical lock order: inventory_reservations -> booking_details -> payment_attempts
        InventoryReservation reservation = reservationRepository
                .findByIdForUpdate(attemptRef.getReservation().getId())
                .orElseThrow(() -> new ResourceNotFoundException("Reservation not found"));

        BookingDetails booking = bookingDetailsRepository
                .findByIdForUpdate(attemptRef.getBooking().getId())
                .orElseThrow(() -> new ResourceNotFoundException("Booking not found"));

        PaymentAttempt attempt = attemptRepository
                .findByIdForUpdate(attemptId)
                .orElseThrow(() -> new ResourceNotFoundException("Payment attempt not found"));

        Instant now = Instant.now();

        // Idempotent duplicate check by (gatewayName, gatewayPaymentId) or attemptId
        Optional<PaymentRecord> existingByGatewayPayment = (details.gatewayPaymentId() != null)
                ? paymentRecordRepository.findByGatewayNameAndGatewayPaymentId(attempt.getGatewayName(), details.gatewayPaymentId())
                : Optional.empty();

        if (existingByGatewayPayment.isPresent()) {
            PaymentRecord existing = existingByGatewayPayment.get();
            if (attempt.getStatus() != PaymentAttemptStatus.CAPTURED) {
                markAttemptCaptured(attempt, details, checkoutSignature, now);
            }
            return new CaptureProcessingResult(
                    existing.getId(),
                    true,
                    reservation.getReservationStatus() == ReservationStatus.CONFIRMED,
                    false
            );
        }

        Optional<PaymentRecord> existingByAttempt = paymentRecordRepository.findByPaymentAttemptId(attempt.getId());
        if (existingByAttempt.isPresent()) {
            PaymentRecord existing = existingByAttempt.get();
            if (attempt.getStatus() != PaymentAttemptStatus.CAPTURED) {
                markAttemptCaptured(attempt, details, checkoutSignature, now);
            }
            return new CaptureProcessingResult(
                    existing.getId(),
                    true,
                    reservation.getReservationStatus() == ReservationStatus.CONFIRMED,
                    false
            );
        }

        int alreadyRecordedPaise = paymentRecordRepository.sumRecordedAmountByBookingId(booking.getId());
        ReservationStatus currentStatus = reservation.getReservationStatus();
        Instant effectiveDeadline = reservation.getPaymentDeadlineAt() != null
                ? reservation.getPaymentDeadlineAt()
                : reservation.getExpiresAt();
        boolean deadlineElapsed = (currentStatus == ReservationStatus.HELD || currentStatus == ReservationStatus.PAYMENT_PENDING)
                && effectiveDeadline != null
                && now.isAfter(effectiveDeadline);

        boolean lateOrTerminalConflict = currentStatus == ReservationStatus.EXPIRED
                || currentStatus == ReservationStatus.CANCELLED
                || deadlineElapsed;

        boolean duplicateOrOverpaidOnConfirmed = currentStatus == ReservationStatus.CONFIRMED
                && alreadyRecordedPaise >= booking.getPriceSnapshotPaise();

        // Persist captured PaymentRecord once (never mutated back)
        PaymentRecord paymentRecord = new PaymentRecord();
        paymentRecord.setBooking(booking);
        paymentRecord.setTenant(booking.getTenant());
        paymentRecord.setPaymentAttemptId(attempt.getId());
        paymentRecord.setAmountPaise(details.amountPaise());
        paymentRecord.setCurrency(details.currency());
        paymentRecord.setPaymentMethod(attempt.isSimulated() ? PaymentMethod.SIMULATED_GATEWAY : PaymentMethod.CASHFREE);
        paymentRecord.setVerificationType(attempt.isSimulated()
                ? PaymentVerificationType.SIMULATED_DEV
                : PaymentVerificationType.GATEWAY_VERIFIED);
        paymentRecord.setPaymentRecordStatus(PaymentRecordStatus.RECORDED);
        paymentRecord.setGatewayName(attempt.getGatewayName());
        paymentRecord.setGatewayOrderId(attempt.getGatewayOrderId());
        paymentRecord.setGatewayPaymentId(details.gatewayPaymentId());
        paymentRecord.setGatewayMethod(details.method());
        paymentRecord.setExternalTransactionRef(details.gatewayPaymentId());
        paymentRecord.setRecordedByUser(booking.getCustomer());
        paymentRecord.setReceivedAt(details.capturedAt() != null ? details.capturedAt() : now);
        paymentRecord.setCapturedAt(details.capturedAt() != null ? details.capturedAt() : now);
        paymentRecord.setLateCapture(lateOrTerminalConflict);
        paymentRecord.setMetadataJson(details.rawSanitizedJson());
        paymentRecord.setIdempotencyKey(attempt.getIdempotencyKey());
        paymentRecord.setCorrelationId(sourceTag + ":" + details.gatewayPaymentId());
        paymentRecord.setNotes(attempt.isSimulated()
                ? "Simulated dev gateway payment (" + sourceTag + ")"
                : "Gateway verified payment (" + sourceTag + ")");

        PaymentRecord savedPayment = paymentRecordRepository.save(paymentRecord);
        markAttemptCaptured(attempt, details, checkoutSignature, now);

        if (lateOrTerminalConflict) {
            if (deadlineElapsed) {
                reservation.setReservationStatus(ReservationStatus.EXPIRED);
                reservation.setExpiresAt(null);
                reservation.setPaymentDeadlineAt(null);
                reservation.setUpdatedAt(now);
                reservationRepository.save(reservation);

                recordAudit(reservation, currentStatus.name(), ReservationStatus.EXPIRED.name(),
                        actorUserId, actorType,
                        "Payment captured after bounded deadline elapsed; hold expired without resurrection ["
                                + sourceTag + ", paymentId=" + details.gatewayPaymentId() + "]",
                        attempt.getId().toString());

                eventPublisher.publishEvent(CalendarChangedEvent.forReservation(
                        CalendarChangeType.HOLD_EXPIRED,
                        reservation.getTenant().getId(),
                        reservation.getGround().getVenue().getId(),
                        reservation.getGround().getId(),
                        reservation.getId(),
                        reservation.getStartTime(),
                        reservation.getEndTime()
                ));
            } else {
                recordAudit(reservation, currentStatus.name(), currentStatus.name(),
                        actorUserId, actorType,
                        "Late payment captured for terminal reservation (" + currentStatus + "); compensation required ["
                                + sourceTag + ", paymentId=" + details.gatewayPaymentId() + "]",
                        attempt.getId().toString());
            }

            CompensationType compType = (currentStatus == ReservationStatus.CANCELLED)
                    ? CompensationType.LATE_CAPTURE_AFTER_CANCELLATION
                    : CompensationType.LATE_CAPTURE_AFTER_EXPIRY;

            createCompensationIfAbsent(
                    booking,
                    reservation,
                    savedPayment,
                    attempt,
                    compType,
                    "Payment captured after reservation reached "
                            + (deadlineElapsed ? "EXPIRED (deadline passed)" : currentStatus)
                            + "; automatic inventory re-acquisition is disabled.",
                    now
            );

            booking.setPaymentOutcome(BookingPaymentOutcome.CONFLICT_REFUND_REQUIRED);
            booking.setUpdatedAt(now);
            bookingDetailsRepository.save(booking);
            financialPostingService.enqueueForCapturedPayment(savedPayment, true);

            log.warn("Late capture compensation required [bookingId={}, reservationStatus={}, paymentId={}]",
                    booking.getId(), reservation.getReservationStatus(), savedPayment.getId());

            return new CaptureProcessingResult(savedPayment.getId(), false, false, true);
        }

        if (duplicateOrOverpaidOnConfirmed) {
            boolean hasExistingOnlinePayment = paymentRecordRepository
                    .findAllByBookingIdOrderByCreatedAtAsc(booking.getId())
                    .stream()
                    .anyMatch(p -> !p.getId().equals(savedPayment.getId())
                            && p.getVerificationType() != PaymentVerificationType.STAFF_RECORDED
                            && p.getPaymentRecordStatus() == PaymentRecordStatus.RECORDED);

            CompensationType compType = hasExistingOnlinePayment
                    ? CompensationType.DUPLICATE_CAPTURE
                    : CompensationType.OVERPAYMENT_AFTER_CONFIRMED;

            createCompensationIfAbsent(
                    booking,
                    reservation,
                    savedPayment,
                    attempt,
                    compType,
                    "Captured payment exceeded authoritative booking balance on already CONFIRMED reservation.",
                    now
            );

            booking.setPaymentOutcome(BookingPaymentOutcome.CONFLICT_REFUND_REQUIRED);
            booking.setUpdatedAt(now);
            bookingDetailsRepository.save(booking);
            financialPostingService.enqueueForCapturedPayment(savedPayment, true);

            recordAudit(reservation, currentStatus.name(), currentStatus.name(),
                    actorUserId, actorType,
                    "Duplicate/overpayment captured on CONFIRMED booking; compensation queued [paymentId="
                            + savedPayment.getId() + "]",
                    attempt.getId().toString());

            log.warn("Overpayment/duplicate compensation required [bookingId={}, paymentId={}]",
                    booking.getId(), savedPayment.getId());

            return new CaptureProcessingResult(savedPayment.getId(), false, true, true);
        }

        // Eligible HELD, PAYMENT_PENDING, or unpaid CONFIRMED edge-case -> confirm reservation
        boolean transitionedToConfirmed = false;
        if (currentStatus == ReservationStatus.HELD || currentStatus == ReservationStatus.PAYMENT_PENDING) {
            reservation.setReservationStatus(ReservationStatus.CONFIRMED);
            reservation.setExpiresAt(null);
            reservation.setPaymentDeadlineAt(null);
            reservation.setUpdatedAt(now);
            reservationRepository.save(reservation);

            booking.setConfirmedAt(now);
            transitionedToConfirmed = true;
        }

        booking.setPaymentOutcome(BookingPaymentOutcome.CAPTURED);
        booking.setUpdatedAt(now);
        bookingDetailsRepository.save(booking);
        financialPostingService.enqueueForCapturedPayment(savedPayment, false);

        recordAudit(reservation, currentStatus.name(), reservation.getReservationStatus().name(),
                actorUserId, actorType,
                (attempt.isSimulated() ? "Simulated dev" : "Verified gateway")
                        + " payment captured [" + sourceTag + ", gatewayPaymentId=" + details.gatewayPaymentId() + "]",
                attempt.getId().toString());

        if (transitionedToConfirmed) {
            eventPublisher.publishEvent(CalendarChangedEvent.forReservation(
                    CalendarChangeType.BOOKING_CONFIRMED,
                    reservation.getTenant().getId(),
                    reservation.getGround().getVenue().getId(),
                    reservation.getGround().getId(),
                    reservation.getId(),
                    reservation.getStartTime(),
                    reservation.getEndTime()
            ));
        } else {
            eventPublisher.publishEvent(CalendarChangedEvent.forReservation(
                    CalendarChangeType.PAYMENT_RECORDED,
                    reservation.getTenant().getId(),
                    reservation.getGround().getVenue().getId(),
                    reservation.getGround().getId(),
                    reservation.getId(),
                    reservation.getStartTime(),
                    reservation.getEndTime()
            ));
        }

        log.info("Captured payment processed [bookingId={}, paymentRecordId={}, confirmed={}, source={}]",
                booking.getId(), savedPayment.getId(), transitionedToConfirmed, sourceTag);

        return new CaptureProcessingResult(savedPayment.getId(), false, true, false);
    }

    /**
     * Records AUTHORIZED / FAILED / UNKNOWN outcomes without regressing terminal states.
     */
    @Transactional
    public void recordNonCapturedOutcome(UUID attemptId, GatewayPaymentDetails details, String failureFallback) {
        PaymentAttempt attemptRef = attemptRepository.findById(attemptId)
                .orElseThrow(() -> new ResourceNotFoundException("Payment attempt not found: " + attemptId));

        InventoryReservation reservation = reservationRepository
                .findByIdForUpdate(attemptRef.getReservation().getId())
                .orElseThrow(() -> new ResourceNotFoundException("Reservation not found"));

        bookingDetailsRepository.findByIdForUpdate(attemptRef.getBooking().getId());

        PaymentAttempt attempt = attemptRepository.findByIdForUpdate(attemptId)
                .orElseThrow(() -> new ResourceNotFoundException("Payment attempt not found"));

        if (attempt.getStatus().isTerminal()) {
            return;
        }

        Instant now = Instant.now();
        attempt.setLastVerifiedAt(now);
        attempt.setUpdatedAt(now);

        if (details.gatewayPaymentId() != null && attempt.getGatewayPaymentId() == null) {
            attempt.setGatewayPaymentId(details.gatewayPaymentId());
        }

        if (details.status() == GatewayPaymentStatus.AUTHORIZED) {
            attempt.setStatus(PaymentAttemptStatus.AUTHORIZED);
            attempt.setNextRecoveryAt(now.plusSeconds(20));
        } else if (details.status() == GatewayPaymentStatus.FAILED) {
            attempt.setStatus(PaymentAttemptStatus.FAILED);
            attempt.setFailureCode(details.errorCode() != null ? details.errorCode() : "PAYMENT_FAILED");
            attempt.setFailureReason(details.errorDescription() != null ? details.errorDescription() : failureFallback);
            attempt.setNextRecoveryAt(null);
        } else if (details.status() == GatewayPaymentStatus.CREATED) {
            attempt.setStatus(PaymentAttemptStatus.PENDING);
            attempt.setNextRecoveryAt(now.plusSeconds(25));
        }

        attemptRepository.save(attempt);
    }

    @Transactional(readOnly = true)
    public BookingPaymentStatusResponse getBookingPaymentStatus(UUID bookingId, UUID actorUserId) {
        BookingDetails booking = bookingDetailsRepository.findByIdWithFullDetails(bookingId)
                .orElseThrow(() -> new ResourceNotFoundException("Booking not found: " + bookingId));

        if (booking.getCustomer() == null || !booking.getCustomer().getId().equals(actorUserId)) {
            throw new AccessDeniedException("Access denied: This booking does not belong to you.");
        }

        InventoryReservation reservation = booking.getReservation();
        List<PaymentRecord> paymentRecords = paymentRecordRepository.findAllByBookingIdOrderByCreatedAtAsc(bookingId);
        int grossPaidPaise = paymentRecords.stream()
                .filter(p -> p.getPaymentRecordStatus() == PaymentRecordStatus.RECORDED)
                .mapToInt(PaymentRecord::getAmountPaise)
                .sum();
        List<PaymentCorrectionResponse> correctionDtos = correctionRepository.findAllByBookingIdOrderByCreatedAtAsc(bookingId)
                .stream()
                .map(RefundQueryService::toCorrectionDto)
                .toList();
        int totalCorrectionDelta = correctionDtos.stream().mapToInt(PaymentCorrectionResponse::correctionDeltaPaise).sum();
        int paidPaise = Math.max(0, grossPaidPaise - totalCorrectionDelta);
        int remainingPaise = Math.max(0, booking.getPriceSnapshotPaise() - paidPaise);

        List<Refund> bookingRefunds = refundRepository.findAllByBookingIdWithDetailsOrderByCreatedAtAsc(bookingId);
        int refundedPaise = bookingRefunds.stream()
                .filter(r -> r.getRefundStatus() == RefundStatus.PROCESSED)
                .mapToInt(Refund::getAmountPaise)
                .sum();
        int pendingRefundPaise = bookingRefunds.stream()
                .filter(r -> r.getRefundStatus() == RefundStatus.REQUESTED
                        || r.getRefundStatus() == RefundStatus.PROCESSING
                        || r.getRefundStatus() == RefundStatus.RECONCILIATION_REQUIRED)
                .mapToInt(Refund::getAmountPaise)
                .sum();
        List<RefundResponse> refundDtos = bookingRefunds.stream()
                .map(RefundQueryService::toRefundDto)
                .toList();

        Optional<PaymentAttempt> latestAttemptOpt = attemptRepository.findTopByBookingIdOrderByAttemptNumberDesc(bookingId);
        BookingPaymentStatusResponse.PaymentAttemptSummary attemptSummary = latestAttemptOpt
                .map(pa -> new BookingPaymentStatusResponse.PaymentAttemptSummary(
                        pa.getId(),
                        pa.getAttemptNumber(),
                        pa.getStatus().name(),
                        pa.getGatewayName(),
                        pa.isSimulated(),
                        pa.getGatewayOrderId(),
                        pa.getPaymentSessionId(),
                        pa.getGatewayPaymentId(),
                        pa.getAmountPaise(),
                        pa.getCurrency(),
                        pa.getFailureCode(),
                        pa.getFailureReason(),
                        pa.getExpiresAt(),
                        pa.getUpdatedAt()
                ))
                .orElse(null);

        List<BookingPaymentStatusResponse.CompensationSummary> comps = compensationRepository
                .findAllByBookingIdOrderByCreatedAtDesc(bookingId)
                .stream()
                .map(c -> new BookingPaymentStatusResponse.CompensationSummary(
                        c.getId(),
                        c.getCompensationType().name(),
                        c.getAmountPaise(),
                        c.getCurrency(),
                        c.getStatus().name(),
                        c.getReason(),
                        c.getCreatedAt(),
                        c.getRefund() != null ? c.getRefund().getId() : null,
                        c.getRefund() != null ? c.getRefund().getRefundReference() : null,
                        c.getRefund() != null ? c.getRefund().getRefundStatus().name() : null,
                        c.getResolvedAt()
                ))
                .toList();

        Optional<PaymentGateway> activeGateway = gatewayRegistry.findActiveCheckoutGateway();
        boolean onlineAvailable = activeGateway.isPresent();
        String mode = activeGateway.map(PaymentGateway::gatewayName).orElse("DISABLED");
        boolean simulated = activeGateway.map(PaymentGateway::isSimulated).orElse(false);
        String checkoutKey = activeGateway.map(PaymentGateway::publicCheckoutKey).orElse(null);

        List<PaymentRecordResponse> paymentDtos = paymentRecords.stream()
                .map(OfflinePaymentService::toResponse)
                .toList();

        return new BookingPaymentStatusResponse(
                booking.getId(),
                booking.getBookingReference(),
                reservation.getReservationStatus().name(),
                booking.getPaymentOutcome().name(),
                booking.getPriceSnapshotPaise(),
                paidPaise,
                remainingPaise,
                refundedPaise,
                pendingRefundPaise,
                booking.getCurrency(),
                reservation.getExpiresAt(),
                reservation.getPaymentDeadlineAt(),
                Instant.now(),
                onlineAvailable,
                mode,
                simulated,
                checkoutKey,
                attemptSummary,
                paymentDtos,
                comps,
                refundDtos,
                correctionDtos
        );
    }

    private void markAttemptCaptured(
            PaymentAttempt attempt,
            GatewayPaymentDetails details,
            String checkoutSignature,
            Instant now) {
        attempt.setStatus(PaymentAttemptStatus.CAPTURED);
        if (details.gatewayPaymentId() != null) {
            attempt.setGatewayPaymentId(details.gatewayPaymentId());
        }
        if (checkoutSignature != null) {
            attempt.setGatewaySignature(checkoutSignature);
        }
        attempt.setCapturedAt(details.capturedAt() != null ? details.capturedAt() : now);
        attempt.setLastVerifiedAt(now);
        attempt.setNextRecoveryAt(null);
        attempt.setFailureCode(null);
        attempt.setFailureReason(null);
        attempt.setUpdatedAt(now);
        attemptRepository.save(attempt);
    }

    private void createCompensationIfAbsent(
            BookingDetails booking,
            InventoryReservation reservation,
            PaymentRecord paymentRecord,
            PaymentAttempt attempt,
            CompensationType type,
            String reason,
            Instant now) {
        if (compensationRepository.findByPaymentRecordId(paymentRecord.getId()).isPresent()) {
            return;
        }
        PaymentCompensation compensation = new PaymentCompensation();
        compensation.setBooking(booking);
        compensation.setReservation(reservation);
        compensation.setTenant(booking.getTenant());
        compensation.setPaymentRecord(paymentRecord);
        compensation.setPaymentAttempt(attempt);
        compensation.setCompensationType(type);
        compensation.setAmountPaise(paymentRecord.getAmountPaise());
        compensation.setCurrency(paymentRecord.getCurrency());
        compensation.setStatus(CompensationStatus.REQUIRED);
        compensation.setReason(reason);
        compensation.setUpdatedAt(now);
        PaymentCompensation saved = compensationRepository.save(compensation);
        reconciliationQueueService.enqueueWork(
                ReconciliationWorkType.COMPENSATION_EXECUTION,
                saved.getId(),
                booking.getTenant(),
                booking,
                now
        );
    }

    private void recordAudit(
            InventoryReservation reservation,
            String prevStatus,
            String newStatus,
            UUID actorUserId,
            ActorType actorType,
            String reason,
            String correlationId) {
        ReservationAuditEvent event = new ReservationAuditEvent();
        event.setReservation(reservation);
        event.setPreviousStatus(prevStatus);
        event.setNewStatus(newStatus);
        if (actorUserId != null) {
            User u = new User();
            u.setId(actorUserId);
            event.setActorUser(u);
        }
        event.setActorType(actorType);
        event.setReason(reason);
        event.setCorrelationId(correlationId);
        auditRepository.save(event);
    }
}
