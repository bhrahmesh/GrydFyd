package com.grydfynd.payment.service;

import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.entity.ReservationAuditEvent;
import com.grydfynd.booking.enums.ActorType;
import com.grydfynd.booking.exception.InvalidBookingStateException;
import com.grydfynd.booking.repository.BookingDetailsRepository;
import com.grydfynd.booking.repository.ReservationAuditEventRepository;
import com.grydfynd.calendar.realtime.CalendarChangeType;
import com.grydfynd.calendar.realtime.CalendarChangedEvent;
import com.grydfynd.common.exception.ResourceNotFoundException;
import com.grydfynd.inventory.entity.InventoryReservation;
import com.grydfynd.inventory.enums.ReservationStatus;
import com.grydfynd.inventory.repository.InventoryReservationRepository;
import com.grydfynd.payment.config.PaymentProperties;
import com.grydfynd.payment.dto.PaymentOrderResponse;
import com.grydfynd.payment.entity.PaymentAttempt;
import com.grydfynd.payment.enums.BookingPaymentOutcome;
import com.grydfynd.payment.enums.PaymentAttemptStatus;
import com.grydfynd.payment.enums.ReconciliationWorkType;
import com.grydfynd.payment.exception.GatewayRejectedException;
import com.grydfynd.payment.exception.GatewayTimeoutException;
import com.grydfynd.payment.exception.GatewayUnavailableException;
import com.grydfynd.payment.gateway.GatewayCreateOrderCommand;
import com.grydfynd.payment.gateway.GatewayOrderResult;
import com.grydfynd.payment.gateway.PaymentGateway;
import com.grydfynd.payment.gateway.PaymentGatewayRegistry;
import com.grydfynd.payment.repository.PaymentAttemptRepository;
import com.grydfynd.payment.repository.PaymentRecordRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Implements two-phase payment order creation:
 * Tx 1 validates ownership, eligibility, bounded PAYMENT_PENDING deadline, and creates PaymentAttempt.
 * Gateway network call runs cleanly outside PostgreSQL locks.
 * Tx 2 persists the returned gatewayOrderId or AMBIGUOUS timeout recovery state.
 */
@Service
public class PaymentOrderService {

    private static final Logger log = LoggerFactory.getLogger(PaymentOrderService.class);

    private final TransactionTemplate txTemplate;
    private final PaymentProperties properties;
    private final PaymentGatewayRegistry gatewayRegistry;
    private final BookingDetailsRepository bookingDetailsRepository;
    private final InventoryReservationRepository reservationRepository;
    private final PaymentAttemptRepository attemptRepository;
    private final PaymentRecordRepository paymentRecordRepository;
    private final ReservationAuditEventRepository auditRepository;
    private final UserRepository userRepository;
    private final ReconciliationQueueService reconciliationQueueService;
    private final ApplicationEventPublisher eventPublisher;

    public PaymentOrderService(
            PlatformTransactionManager transactionManager,
            PaymentProperties properties,
            PaymentGatewayRegistry gatewayRegistry,
            BookingDetailsRepository bookingDetailsRepository,
            InventoryReservationRepository reservationRepository,
            PaymentAttemptRepository attemptRepository,
            PaymentRecordRepository paymentRecordRepository,
            ReservationAuditEventRepository auditRepository,
            UserRepository userRepository,
            ReconciliationQueueService reconciliationQueueService,
            ApplicationEventPublisher eventPublisher) {
        this.txTemplate = new TransactionTemplate(transactionManager);
        this.properties = properties;
        this.gatewayRegistry = gatewayRegistry;
        this.bookingDetailsRepository = bookingDetailsRepository;
        this.reservationRepository = reservationRepository;
        this.attemptRepository = attemptRepository;
        this.paymentRecordRepository = paymentRecordRepository;
        this.auditRepository = auditRepository;
        this.userRepository = userRepository;
        this.reconciliationQueueService = reconciliationQueueService;
        this.eventPublisher = eventPublisher;
    }

    private record Phase1Result(
            boolean replayExisting,
            boolean expiredDuringCheck,
            UUID attemptId,
            int attemptNumber,
            UUID bookingId,
            String bookingReference,
            String bookingStatus,
            String paymentOutcome,
            String attemptStatus,
            String gatewayOrderId,
            String paymentSessionId,
            int amountPaise,
            String currency,
            Instant paymentDeadlineAt,
            Instant reservationExpiresAt,
            UUID customerId,
            String customerName,
            String customerEmail,
            String customerPhone
    ) {}

    public PaymentOrderResponse createOrder(UUID bookingId, UUID actorUserId, String idempotencyKey) {
        if (idempotencyKey == null || idempotencyKey.isBlank()) {
            throw new IllegalArgumentException("Idempotency-Key header is required");
        }
        String cleanKey = idempotencyKey.trim();

        PaymentGateway gateway = gatewayRegistry.requireActiveCheckoutGateway();

        Phase1Result phase1 = txTemplate.execute(status -> executePhase1(bookingId, actorUserId, cleanKey, gateway));
        if (phase1 == null) {
            throw new IllegalStateException("Unexpected null result during payment order preparation");
        }
        if (phase1.expiredDuringCheck()) {
            throw new InvalidBookingStateException("Reservation hold has expired. Please choose a new slot.");
        }
        if (phase1.replayExisting()) {
            return toResponse(phase1, gateway);
        }

        // Phase 2: External gateway HTTP call strictly outside database locks
        Map<String, String> notes = new LinkedHashMap<>();
        notes.put("booking_id", phase1.bookingId().toString());
        notes.put("booking_reference", phase1.bookingReference());
        notes.put("attempt_id", phase1.attemptId().toString());

        GatewayOrderResult gatewayOrder;
        try {
            gatewayOrder = gateway.createOrder(new GatewayCreateOrderCommand(
                    phase1.attemptId(),
                    phase1.bookingId(),
                    phase1.bookingReference(),
                    phase1.attemptNumber(),
                    phase1.amountPaise(),
                    phase1.currency(),
                    phase1.customerId(),
                    phase1.customerName(),
                    phase1.customerEmail(),
                    phase1.customerPhone(),
                    notes
            ));
        } catch (GatewayTimeoutException ex) {
            txTemplate.executeWithoutResult(status -> markAttemptAmbiguous(phase1.attemptId(), "GATEWAY_TIMEOUT", ex.getMessage()));
            throw ex;
        } catch (GatewayRejectedException | GatewayUnavailableException ex) {
            txTemplate.executeWithoutResult(status -> markAttemptFailed(phase1.attemptId(), "GATEWAY_ERROR", ex.getMessage()));
            throw ex;
        }

        // Phase 3: Persist returned gateway_order_id and payment_session_id cleanly
        PaymentAttempt updated = txTemplate.execute(status -> {
            PaymentAttempt attempt = attemptRepository.findByIdForUpdate(phase1.attemptId())
                    .orElseThrow(() -> new ResourceNotFoundException("Payment attempt not found"));
            Instant now = Instant.now();
            attempt.setGatewayOrderId(gatewayOrder.gatewayOrderId());
            attempt.setPaymentSessionId(gatewayOrder.paymentSessionId());
            if (!attempt.getStatus().isTerminal()) {
                attempt.setStatus(PaymentAttemptStatus.ORDER_CREATED);
            }
            attempt.setInitiatedAt(now);
            attempt.setNextRecoveryAt(now.plusSeconds(30));
            attempt.setUpdatedAt(now);
            return attemptRepository.save(attempt);
        });

        return new PaymentOrderResponse(
                phase1.attemptId(),
                phase1.bookingId(),
                phase1.bookingReference(),
                phase1.bookingStatus(),
                phase1.paymentOutcome(),
                updated != null ? updated.getStatus().name() : PaymentAttemptStatus.ORDER_CREATED.name(),
                gateway.gatewayName(),
                gateway.isSimulated(),
                gatewayOrder.gatewayOrderId(),
                gatewayOrder.paymentSessionId(),
                gateway.publicCheckoutKey(),
                phase1.amountPaise(),
                phase1.currency(),
                phase1.paymentDeadlineAt(),
                phase1.reservationExpiresAt(),
                Instant.now(),
                phase1.customerName(),
                phase1.customerEmail(),
                phase1.customerPhone()
        );
    }

    private Phase1Result executePhase1(UUID bookingId, UUID actorUserId, String idempotencyKey, PaymentGateway gateway) {
        BookingDetails lookup = bookingDetailsRepository.findByIdWithFullDetails(bookingId)
                .orElseThrow(() -> new ResourceNotFoundException("Booking not found: " + bookingId));

        if (lookup.getCustomer() == null || !lookup.getCustomer().getId().equals(actorUserId)) {
            throw new AccessDeniedException("Access denied: This booking does not belong to you.");
        }

        // Canonical lock order: inventory_reservations -> booking_details
        InventoryReservation reservation = reservationRepository
                .findByIdForUpdate(lookup.getReservation().getId())
                .orElseThrow(() -> new ResourceNotFoundException("Reservation not found"));

        BookingDetails booking = bookingDetailsRepository
                .findByIdForUpdate(bookingId)
                .orElseThrow(() -> new ResourceNotFoundException("Booking not found: " + bookingId));

        Instant now = Instant.now();

        // Check persistent idempotency inside the booking lock
        Optional<PaymentAttempt> existingOpt = attemptRepository.findByBookingIdAndIdempotencyKey(bookingId, idempotencyKey);
        if (existingOpt.isPresent()) {
            PaymentAttempt existing = existingOpt.get();
            if (existing.getStatus() == PaymentAttemptStatus.CREATED && existing.getGatewayOrderId() == null) {
                throw new InvalidBookingStateException(
                        "Payment order initialization is already in progress or ambiguous. Check payment status before retrying.");
            }
            return new Phase1Result(
                    true,
                    false,
                    existing.getId(),
                    existing.getAttemptNumber(),
                    booking.getId(),
                    booking.getBookingReference(),
                    reservation.getReservationStatus().name(),
                    booking.getPaymentOutcome().name(),
                    existing.getStatus().name(),
                    existing.getGatewayOrderId(),
                    existing.getPaymentSessionId(),
                    existing.getAmountPaise(),
                    existing.getCurrency(),
                    reservation.getPaymentDeadlineAt(),
                    reservation.getExpiresAt(),
                    actorUserId,
                    booking.getCustomerName() != null ? booking.getCustomerName() : lookup.getCustomer().getFullName(),
                    booking.getCustomerEmail() != null ? booking.getCustomerEmail() : lookup.getCustomer().getEmail(),
                    booking.getCustomerPhone() != null ? booking.getCustomerPhone() : lookup.getCustomer().getPhone()
            );
        }

        ReservationStatus status = reservation.getReservationStatus();
        if (status == ReservationStatus.CONFIRMED) {
            throw new InvalidBookingStateException("Booking is already confirmed.");
        }
        if (status == ReservationStatus.CANCELLED) {
            throw new InvalidBookingStateException("Cannot initiate payment for a cancelled booking.");
        }
        if (status == ReservationStatus.EXPIRED) {
            throw new InvalidBookingStateException("Booking hold has expired. Please select a new slot.");
        }
        if (status != ReservationStatus.HELD && status != ReservationStatus.PAYMENT_PENDING) {
            throw new InvalidBookingStateException("Cannot initiate payment in booking state: " + status);
        }

        Instant effectiveDeadline = reservation.getPaymentDeadlineAt() != null
                ? reservation.getPaymentDeadlineAt()
                : reservation.getExpiresAt();
        if (effectiveDeadline != null && now.isAfter(effectiveDeadline)) {
            reservation.setReservationStatus(ReservationStatus.EXPIRED);
            reservation.setExpiresAt(null);
            reservation.setPaymentDeadlineAt(null);
            reservation.setUpdatedAt(now);
            reservationRepository.save(reservation);

            ReservationAuditEvent expiredEvent = new ReservationAuditEvent();
            expiredEvent.setReservation(reservation);
            expiredEvent.setPreviousStatus(status.name());
            expiredEvent.setNewStatus(ReservationStatus.EXPIRED.name());
            expiredEvent.setActorUser(userRepository.getReferenceById(actorUserId));
            expiredEvent.setActorType(ActorType.USER);
            expiredEvent.setReason("Hold expired before checkout payment order creation");
            auditRepository.save(expiredEvent);

            eventPublisher.publishEvent(CalendarChangedEvent.forReservation(
                    CalendarChangeType.HOLD_EXPIRED,
                    reservation.getTenant().getId(),
                    reservation.getGround().getVenue().getId(),
                    reservation.getGround().getId(),
                    reservation.getId(),
                    reservation.getStartTime(),
                    reservation.getEndTime()
            ));

            return new Phase1Result(false, true, null, 0, booking.getId(), booking.getBookingReference(),
                    ReservationStatus.EXPIRED.name(), booking.getPaymentOutcome().name(),
                    null, null, null, 0, booking.getCurrency(), null, null, actorUserId, null, null, null);
        }

        int alreadyPaidPaise = paymentRecordRepository.sumRecordedAmountByBookingId(booking.getId());
        int payablePaise = booking.getPriceSnapshotPaise() - alreadyPaidPaise;
        if (payablePaise <= 0) {
            throw new InvalidBookingStateException("No outstanding balance remains on this booking.");
        }

        // Bounded payment deadline computation (never exceeds originalExpiresAt + maxExtensionMinutes)
        Instant originalExpiry = reservation.getOriginalExpiresAt() != null
                ? reservation.getOriginalExpiresAt()
                : (reservation.getExpiresAt() != null ? reservation.getExpiresAt() : now);
        if (reservation.getOriginalExpiresAt() == null) {
            reservation.setOriginalExpiresAt(originalExpiry);
        }
        Instant hardMaxDeadline = originalExpiry.plusSeconds(properties.getMaxPaymentPendingExtensionMinutes() * 60L);
        Instant candidateDeadline = now.plusSeconds(properties.getPaymentOrderValidityMinutes() * 60L);
        Instant boundedDeadline = candidateDeadline.isAfter(hardMaxDeadline) ? hardMaxDeadline : candidateDeadline;
        if (reservation.getExpiresAt() != null
                && reservation.getExpiresAt().isAfter(boundedDeadline)
                && !reservation.getExpiresAt().isAfter(hardMaxDeadline)) {
            boundedDeadline = reservation.getExpiresAt();
        }

        ReservationStatus previousStatus = reservation.getReservationStatus();
        if (previousStatus == ReservationStatus.HELD) {
            reservation.setReservationStatus(ReservationStatus.PAYMENT_PENDING);
        }
        reservation.setPaymentDeadlineAt(boundedDeadline);
        reservation.setExpiresAt(boundedDeadline);
        reservation.setUpdatedAt(now);
        reservationRepository.save(reservation);

        if (booking.getPaymentOutcome() == BookingPaymentOutcome.NONE) {
            booking.setPaymentOutcome(BookingPaymentOutcome.PAYMENT_PENDING);
            booking.setUpdatedAt(now);
            bookingDetailsRepository.save(booking);
        }

        int nextAttemptNumber = attemptRepository.findTopByBookingIdOrderByAttemptNumberDesc(booking.getId())
                .map(pa -> pa.getAttemptNumber() + 1)
                .orElse(1);

        User customerRef = userRepository.getReferenceById(actorUserId);

        PaymentAttempt attempt = new PaymentAttempt();
        attempt.setBooking(booking);
        attempt.setReservation(reservation);
        attempt.setTenant(booking.getTenant());
        attempt.setCustomerUser(customerRef);
        attempt.setGatewayName(gateway.gatewayName());
        attempt.setSimulated(gateway.isSimulated());
        attempt.setAttemptNumber(nextAttemptNumber);
        attempt.setAmountPaise(payablePaise);
        attempt.setCurrency(booking.getCurrency());
        attempt.setPaymentType("FULL");
        attempt.setStatus(PaymentAttemptStatus.CREATED);
        attempt.setIdempotencyKey(idempotencyKey);
        attempt.setCorrelationId("ORDER:" + idempotencyKey);
        attempt.setExpiresAt(boundedDeadline);
        attempt.setNextRecoveryAt(now.plusSeconds(30));
        attempt.setUpdatedAt(now);
        PaymentAttempt savedAttempt = attemptRepository.save(attempt);

        if (previousStatus == ReservationStatus.HELD) {
            ReservationAuditEvent pendingEvent = new ReservationAuditEvent();
            pendingEvent.setReservation(reservation);
            pendingEvent.setPreviousStatus(ReservationStatus.HELD.name());
            pendingEvent.setNewStatus(ReservationStatus.PAYMENT_PENDING.name());
            pendingEvent.setActorUser(customerRef);
            pendingEvent.setActorType(ActorType.USER);
            pendingEvent.setReason("Payment attempt #" + nextAttemptNumber + " initiated");
            pendingEvent.setCorrelationId(savedAttempt.getId().toString());
            auditRepository.save(pendingEvent);
        }

        String resolvedName = booking.getCustomerName() != null ? booking.getCustomerName() : lookup.getCustomer().getFullName();
        String resolvedEmail = booking.getCustomerEmail() != null ? booking.getCustomerEmail() : lookup.getCustomer().getEmail();
        String resolvedPhone = booking.getCustomerPhone() != null ? booking.getCustomerPhone() : lookup.getCustomer().getPhone();

        return new Phase1Result(
                false,
                false,
                savedAttempt.getId(),
                savedAttempt.getAttemptNumber(),
                booking.getId(),
                booking.getBookingReference(),
                reservation.getReservationStatus().name(),
                booking.getPaymentOutcome().name(),
                savedAttempt.getStatus().name(),
                null,
                null,
                payablePaise,
                booking.getCurrency(),
                reservation.getPaymentDeadlineAt(),
                reservation.getExpiresAt(),
                actorUserId,
                resolvedName,
                resolvedEmail,
                resolvedPhone
        );
    }

    private void markAttemptAmbiguous(UUID attemptId, String code, String reason) {
        attemptRepository.findByIdForUpdate(attemptId).ifPresent(attempt -> {
            if (!attempt.getStatus().isTerminal()) {
                Instant now = Instant.now();
                attempt.setStatus(PaymentAttemptStatus.AMBIGUOUS);
                attempt.setFailureCode(code);
                attempt.setFailureReason(reason);
                attempt.setNextRecoveryAt(now.plusSeconds(15));
                attempt.setUpdatedAt(now);
                attemptRepository.save(attempt);
                reconciliationQueueService.enqueueWork(
                        ReconciliationWorkType.PAYMENT_ATTEMPT_RECOVERY,
                        attempt.getId(),
                        attempt.getTenant(),
                        attempt.getBooking(),
                        now.plusSeconds(15)
                );
                log.warn("Payment attempt marked AMBIGUOUS [attemptId={}, reason={}]", attemptId, code);
            }
        });
    }

    private void markAttemptFailed(UUID attemptId, String code, String reason) {
        attemptRepository.findByIdForUpdate(attemptId).ifPresent(attempt -> {
            if (!attempt.getStatus().isTerminal()) {
                Instant now = Instant.now();
                attempt.setStatus(PaymentAttemptStatus.FAILED);
                attempt.setFailureCode(code);
                attempt.setFailureReason(reason);
                attempt.setNextRecoveryAt(null);
                attempt.setUpdatedAt(now);
                attemptRepository.save(attempt);
            }
        });
    }

    private PaymentOrderResponse toResponse(Phase1Result phase1, PaymentGateway gateway) {
        return new PaymentOrderResponse(
                phase1.attemptId(),
                phase1.bookingId(),
                phase1.bookingReference(),
                phase1.bookingStatus(),
                phase1.paymentOutcome(),
                phase1.attemptStatus(),
                gateway.gatewayName(),
                gateway.isSimulated(),
                phase1.gatewayOrderId(),
                phase1.paymentSessionId(),
                gateway.publicCheckoutKey(),
                phase1.amountPaise(),
                phase1.currency(),
                phase1.paymentDeadlineAt(),
                phase1.reservationExpiresAt(),
                Instant.now(),
                phase1.customerName(),
                phase1.customerEmail(),
                phase1.customerPhone()
        );
    }
}
