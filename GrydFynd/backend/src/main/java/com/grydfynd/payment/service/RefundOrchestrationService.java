package com.grydfynd.payment.service;

import com.grydfynd.auth.entity.User;
import com.grydfynd.auth.repository.UserRepository;
import com.grydfynd.booking.entity.BookingDetails;
import com.grydfynd.booking.enums.ActorType;
import com.grydfynd.booking.enums.CancellationReasonCode;
import com.grydfynd.booking.repository.BookingDetailsRepository;
import com.grydfynd.common.exception.ResourceNotFoundException;
import com.grydfynd.inventory.repository.InventoryReservationRepository;
import com.grydfynd.payment.config.PaymentProperties;
import com.grydfynd.payment.entity.*;
import com.grydfynd.payment.enums.*;
import com.grydfynd.payment.exception.GatewayRejectedException;
import com.grydfynd.payment.exception.GatewayTimeoutException;
import com.grydfynd.payment.exception.GatewayUnavailableException;
import com.grydfynd.payment.gateway.*;
import com.grydfynd.payment.repository.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ThreadLocalRandom;

/**
 * Coordinates idempotent refund creation, canonical lock ordering, non-blocking gateway
 * dispatch (network calls outside DB locks), timeout recovery, and safe failure retries.
 */
@Service
public class RefundOrchestrationService {

    private static final Logger log = LoggerFactory.getLogger(RefundOrchestrationService.class);

    private final TransactionTemplate txTemplate;
    private final Environment environment;
    private final PaymentProperties properties;
    private final PaymentGatewayRegistry gatewayRegistry;
    private final InventoryReservationRepository reservationRepository;
    private final BookingDetailsRepository bookingDetailsRepository;
    private final PaymentRecordRepository paymentRecordRepository;
    private final RefundRequestGroupRepository requestGroupRepository;
    private final BookingCancellationPolicySnapshotRepository policySnapshotRepository;
    private final RefundRepository refundRepository;
    private final PaymentCompensationRepository compensationRepository;
    private final ReconciliationWorkRepository workRepository;
    private final RefundEligibilityService eligibilityService;
    private final RefundStateService refundStateService;
    private final ReconciliationQueueService reconciliationQueueService;
    private final UserRepository userRepository;

    public RefundOrchestrationService(
            PlatformTransactionManager transactionManager,
            Environment environment,
            PaymentProperties properties,
            PaymentGatewayRegistry gatewayRegistry,
            InventoryReservationRepository reservationRepository,
            BookingDetailsRepository bookingDetailsRepository,
            PaymentRecordRepository paymentRecordRepository,
            RefundRequestGroupRepository requestGroupRepository,
            BookingCancellationPolicySnapshotRepository policySnapshotRepository,
            RefundRepository refundRepository,
            PaymentCompensationRepository compensationRepository,
            ReconciliationWorkRepository workRepository,
            RefundEligibilityService eligibilityService,
            RefundStateService refundStateService,
            ReconciliationQueueService reconciliationQueueService,
            UserRepository userRepository) {
        this.txTemplate = new TransactionTemplate(transactionManager);
        this.environment = environment;
        this.properties = properties;
        this.gatewayRegistry = gatewayRegistry;
        this.reservationRepository = reservationRepository;
        this.bookingDetailsRepository = bookingDetailsRepository;
        this.paymentRecordRepository = paymentRecordRepository;
        this.requestGroupRepository = requestGroupRepository;
        this.policySnapshotRepository = policySnapshotRepository;
        this.refundRepository = refundRepository;
        this.compensationRepository = compensationRepository;
        this.workRepository = workRepository;
        this.eligibilityService = eligibilityService;
        this.refundStateService = refundStateService;
        this.reconciliationQueueService = reconciliationQueueService;
        this.userRepository = userRepository;
    }

    public record CancellationRefundCreationResult(
            RefundRequestGroup requestGroup,
            List<Refund> createdRefunds
    ) {}

    /**
     * Called inside an existing locked booking cancellation transaction where
     * inventory_reservations -> booking_details -> payment_records (id ASC) are already locked FOR UPDATE.
     */
    @Transactional
    public CancellationRefundCreationResult createCancellationRefundsForLockedBooking(
            BookingDetails booking,
            List<PaymentRecord> lockedRecords,
            RefundEligibilityService.RefundCalculationResult calc,
            CancellationReasonCode reasonCode,
            String reasonText,
            User actorUser,
            ActorType actorType,
            String idempotencyKey) {

        String cleanGroupKey = trimToNull(idempotencyKey);
        if (cleanGroupKey != null) {
            Optional<RefundRequestGroup> existingGroup =
                    requestGroupRepository.findByBookingIdAndIdempotencyKey(booking.getId(), cleanGroupKey);
            if (existingGroup.isPresent()) {
                List<Refund> existingRefunds = refundRepository.findAllByBookingIdWithDetailsOrderByCreatedAtAsc(booking.getId())
                        .stream()
                        .filter(r -> r.getRefundRequestGroup() != null
                                && r.getRefundRequestGroup().getId().equals(existingGroup.get().getId()))
                        .toList();
                return new CancellationRefundCreationResult(existingGroup.get(), existingRefunds);
            }
        }

        if (calc.calculatedRefundPaise() <= 0) {
            return new CancellationRefundCreationResult(null, List.of());
        }

        RefundRequestGroup group = new RefundRequestGroup();
        group.setTenant(booking.getTenant());
        group.setBooking(booking);
        group.setTriggerType(calc.customerInitiated() ? "CUSTOMER_CANCELLATION" : "OWNER_CANCELLATION");
        if (calc.policy() != null && calc.policy().snapshotId() != null) {
            policySnapshotRepository.findById(calc.policy().snapshotId())
                    .ifPresent(group::setPolicySnapshot);
        }
        group.setBookingValuePaise(calc.bookingValuePaise());
        group.setValidCollectedPaise(calc.validCollectedPaise());
        group.setTotalRefundPaise(calc.calculatedRefundPaise());
        group.setCancellationChargePaise(calc.cancellationChargePaise());
        group.setAppliedRefundBps(calc.matchedRefundBps());
        group.setReasonCode(reasonCode.name());
        group.setReasonText(reasonText);
        group.setRequestedByUser(actorUser);
        group.setIdempotencyKey(cleanGroupKey);
        RefundRequestGroup savedGroup = requestGroupRepository.save(group);

        Map<UUID, PaymentRecord> recordMap = new LinkedHashMap<>();
        for (PaymentRecord pr : lockedRecords) {
            recordMap.put(pr.getId(), pr);
        }

        RefundReason refundReason = switch (reasonCode) {
            case MAINTENANCE_RELATED -> RefundReason.MAINTENANCE_CANCELLATION;
            case OPERATIONAL_CLOSURE -> RefundReason.OPERATIONAL_CLOSURE;
            case FORCE_MAJEURE -> RefundReason.FORCE_MAJEURE;
            case VENUE_REQUESTED -> RefundReason.VENUE_CANCELLATION;
            case CUSTOMER_REQUESTED -> calc.customerInitiated()
                    ? RefundReason.CUSTOMER_CANCELLATION
                    : RefundReason.VENUE_CANCELLATION;
        };

        List<Refund> created = new ArrayList<>();
        for (RefundEligibilityService.PaymentAllocationLine line : calc.allocations()) {
            if (line.allocatedRefundPaise() <= 0) {
                continue;
            }
            PaymentRecord pr = recordMap.get(line.paymentRecordId());
            if (pr == null) {
                throw new IllegalStateException("Missing locked PaymentRecord during allocation: " + line.paymentRecordId());
            }

            // Re-verify balance inside locked context before inserting
            RefundEligibilityService.PaymentBalanceSummary bal = eligibilityService.computePaymentBalance(pr);
            if (line.allocatedRefundPaise() > bal.remainingRefundablePaise()) {
                throw new IllegalStateException("Allocated refund exceeds remaining refundable balance for payment " + pr.getId());
            }

            String perRecordKey = cleanGroupKey != null ? cleanGroupKey + ":" + pr.getId() : null;
            Refund refund = buildRefundEntity(
                    booking,
                    pr,
                    savedGroup,
                    null,
                    line.allocatedRefundPaise(),
                    pr.getPaymentMethod(),
                    refundReason,
                    reasonText,
                    actorUser,
                    perRecordKey,
                    "CXL-" + booking.getBookingReference()
            );
            Refund saved = refundRepository.save(refund);
            refundStateService.recordInitialState(
                    saved,
                    actorType,
                    actorUser,
                    "Cancellation refund requested (" + reasonCode.name() + ")",
                    saved.getCorrelationReference()
            );
            if (isGatewayBacked(saved)) {
                reconciliationQueueService.enqueueWork(
                        ReconciliationWorkType.REFUND_DISPATCH,
                        saved.getId(),
                        booking.getTenant(),
                        booking,
                        Instant.now().plusSeconds(15)
                );
            }
            created.add(saved);
        }

        return new CancellationRefundCreationResult(savedGroup, created);
    }

    /**
     * Initiates an explicit standalone refund (full or partial) against a gateway-backed PaymentRecord.
     */
    public Refund createAndDispatchGatewayRefund(
            UUID tenantId,
            UUID bookingId,
            UUID paymentRecordId,
            int amountPaise,
            RefundReason reason,
            String notes,
            String idempotencyKey,
            UUID actorUserId,
            boolean dispatchImmediately) {

        if (amountPaise <= 0) {
            throw new IllegalArgumentException("Refund amount must be positive.");
        }
        String cleanKey = trimToNull(idempotencyKey);

        UUID refundId = txTemplate.execute(status -> {
            BookingDetails booking = bookingDetailsRepository.findById(bookingId)
                    .orElseThrow(() -> new ResourceNotFoundException("Booking not found: " + bookingId));
            if (!booking.getTenant().getId().equals(tenantId)) {
                throw new IllegalArgumentException("Booking does not belong to specified tenant.");
            }
            // Canonical lock order: inventory_reservations -> booking_details -> payment_records (id ASC)
            reservationRepository.findByIdForUpdate(booking.getReservation().getId())
                    .orElseThrow(() -> new ResourceNotFoundException("Reservation not found"));
            BookingDetails lockedBooking = bookingDetailsRepository.findByIdForUpdate(bookingId)
                    .orElseThrow(() -> new ResourceNotFoundException("Booking not found"));
            List<PaymentRecord> lockedRecords = paymentRecordRepository.findAllByBookingIdForUpdateOrderByIdAsc(bookingId);

            PaymentRecord target = lockedRecords.stream()
                    .filter(r -> r.getId().equals(paymentRecordId))
                    .findFirst()
                    .orElseThrow(() -> new ResourceNotFoundException("PaymentRecord not found for booking: " + paymentRecordId));

            if (cleanKey != null) {
                Optional<Refund> existing = refundRepository.findByPaymentRecordIdAndIdempotencyKey(paymentRecordId, cleanKey);
                if (existing.isPresent()) {
                    return existing.get().getId();
                }
            }

            if (target.getVerificationType() == PaymentVerificationType.STAFF_RECORDED) {
                throw new IllegalArgumentException("Use offline refund endpoint for STAFF_RECORDED payments.");
            }

            RefundEligibilityService.PaymentBalanceSummary bal = eligibilityService.computePaymentBalance(target);
            if (amountPaise > bal.remainingRefundablePaise()) {
                throw new IllegalArgumentException("Requested refund (" + amountPaise
                        + " paise) exceeds remaining refundable amount (" + bal.remainingRefundablePaise() + " paise).");
            }

            User actor = actorUserId != null ? userRepository.findById(actorUserId).orElse(null) : null;
            Refund refund = buildRefundEntity(
                    lockedBooking,
                    target,
                    null,
                    null,
                    amountPaise,
                    target.getPaymentMethod(),
                    reason != null ? reason : RefundReason.APPROVED_PARTIAL_REFUND,
                    notes,
                    actor,
                    cleanKey,
                    "MANUAL-" + lockedBooking.getBookingReference()
            );
            Refund saved = refundRepository.save(refund);
            refundStateService.recordInitialState(
                    saved,
                    actor != null ? ActorType.USER : ActorType.SYSTEM,
                    actor,
                    "Gateway refund requested: " + (notes != null ? notes : reason),
                    saved.getCorrelationReference()
            );
            reconciliationQueueService.enqueueWork(
                    ReconciliationWorkType.REFUND_DISPATCH,
                    saved.getId(),
                    lockedBooking.getTenant(),
                    lockedBooking,
                    Instant.now().plusSeconds(15)
            );
            return saved.getId();
        });

        if (dispatchImmediately && refundId != null) {
            return dispatchRefund(refundId, actorUserId, ActorType.USER, false);
        }
        return refundRepository.findByIdWithDetails(refundId)
                .orElseThrow(() -> new ResourceNotFoundException("Refund not found: " + refundId));
    }

    /**
     * Resolves an M9A PaymentCompensation record by creating (or reusing) a full-amount Refund
     * on the associated payment record (never deducting cancellation penalties).
     */
    public Refund createAndDispatchCompensationRefund(
            UUID compensationId,
            UUID actorUserId,
            boolean dispatchImmediately,
            boolean throwIfUnavailable) {

        UUID refundId = txTemplate.execute(status -> {
            PaymentCompensation comp = compensationRepository.findById(compensationId)
                    .orElseThrow(() -> new ResourceNotFoundException("Compensation not found: " + compensationId));

            // Canonical lock order: inventory_reservations -> booking_details -> payment_records -> compensation
            reservationRepository.findByIdForUpdate(comp.getReservation().getId());
            BookingDetails lockedBooking = bookingDetailsRepository.findByIdForUpdate(comp.getBooking().getId())
                    .orElseThrow(() -> new ResourceNotFoundException("Booking not found"));
            List<PaymentRecord> lockedRecords = paymentRecordRepository.findAllByBookingIdForUpdateOrderByIdAsc(lockedBooking.getId());
            PaymentCompensation lockedComp = compensationRepository.findByIdForUpdate(compensationId)
                    .orElseThrow(() -> new ResourceNotFoundException("Compensation not found"));

            Optional<Refund> existingActive = refundRepository.findByCompensationId(compensationId);
            if (existingActive.isPresent() && existingActive.get().getRefundStatus() != RefundStatus.FAILED) {
                return existingActive.get().getId();
            }

            if (lockedComp.getStatus() == CompensationStatus.COMPLETED) {
                return lockedComp.getRefund() != null ? lockedComp.getRefund().getId() : null;
            }

            PaymentRecord pr = lockedRecords.stream()
                    .filter(r -> r.getId().equals(lockedComp.getPaymentRecord().getId()))
                    .findFirst()
                    .orElseThrow(() -> new ResourceNotFoundException("Compensation PaymentRecord missing"));

            RefundEligibilityService.PaymentBalanceSummary bal = eligibilityService.computePaymentBalance(pr);
            int refundAmt = Math.min(lockedComp.getAmountPaise(), bal.remainingRefundablePaise());
            if (refundAmt <= 0) {
                throw new IllegalStateException("No remaining refundable balance left for compensation " + compensationId);
            }

            RefundReason refundReason = switch (lockedComp.getCompensationType()) {
                case LATE_CAPTURE_AFTER_EXPIRY, LATE_CAPTURE_AFTER_CANCELLATION -> RefundReason.LATE_PAYMENT_COMPENSATION;
                case DUPLICATE_CAPTURE -> RefundReason.DUPLICATE_PAYMENT;
                case OVERPAYMENT_AFTER_CONFIRMED -> RefundReason.OVERPAYMENT_ADJUSTMENT;
            };

            User actor = actorUserId != null ? userRepository.findById(actorUserId).orElse(null) : null;
            String idemKey = "COMP-" + lockedComp.getId() + "-" + UUID.randomUUID().toString().substring(0, 8);
            Refund refund = buildRefundEntity(
                    lockedBooking,
                    pr,
                    null,
                    lockedComp,
                    refundAmt,
                    pr.getPaymentMethod(),
                    refundReason,
                    lockedComp.getReason(),
                    actor,
                    idemKey,
                    "COMP-" + lockedBooking.getBookingReference()
            );
            Refund saved = refundRepository.save(refund);

            lockedComp.setRefund(saved);
            lockedComp.setStatus(CompensationStatus.IN_PROGRESS);
            lockedComp.setUpdatedAt(Instant.now());
            compensationRepository.save(lockedComp);

            refundStateService.recordInitialState(
                    saved,
                    actor != null ? ActorType.USER : ActorType.SCHEDULER,
                    actor,
                    "Compensation refund initialized (" + lockedComp.getCompensationType().name() + ")",
                    saved.getCorrelationReference()
            );
            if (isGatewayBacked(saved)) {
                reconciliationQueueService.enqueueWork(
                        ReconciliationWorkType.REFUND_DISPATCH,
                        saved.getId(),
                        lockedBooking.getTenant(),
                        lockedBooking,
                        Instant.now().plusSeconds(15)
                );
            }
            return saved.getId();
        });

        if (refundId == null) {
            return null;
        }

        if (dispatchImmediately) {
            Refund r = refundRepository.findByIdWithDetails(refundId).orElse(null);
            if (r != null && isGatewayBacked(r)) {
                return dispatchRefund(refundId, actorUserId, actorUserId != null ? ActorType.USER : ActorType.SCHEDULER, throwIfUnavailable);
            }
        }
        return refundRepository.findByIdWithDetails(refundId)
                .orElseThrow(() -> new ResourceNotFoundException("Refund not found: " + refundId));
    }

    /**
     * Dispatches or reconciles a gateway refund using short Claim TX -> Gateway Network Call (outside lock) -> Finalize TX.
     */
    public Refund dispatchRefund(
            UUID refundId,
            UUID actorUserId,
            ActorType actorType,
            boolean throwOnUnavailable) {

        ClaimedDispatch claim = txTemplate.execute(status -> claimRefundForDispatch(refundId, actorUserId, actorType));
        if (claim == null) {
            return refundRepository.findByIdWithDetails(refundId)
                    .orElseThrow(() -> new ResourceNotFoundException("Refund not found: " + refundId));
        }

        if (isProductionProfileActive() && !properties.isProductionRefundEnabled()) {
            log.warn("Production refund execution disabled pending approval [refundId={}, ref={}]",
                    claim.refundId(), claim.refundReference());
            if (throwOnUnavailable) {
                throw new GatewayUnavailableException("Production refund execution is disabled pending commercial approval.");
            }
            return refundRepository.findByIdWithDetails(refundId).orElseThrow();
        }

        PaymentGateway gateway = gatewayRegistry.findByName(claim.gatewayProvider()).orElse(null);
        if (gateway == null || !gateway.isAvailable()) {
            if (throwOnUnavailable) {
                throw new GatewayUnavailableException("Payment gateway is disabled or unavailable: " + claim.gatewayProvider());
            }
            return refundRepository.findByIdWithDetails(refundId).orElseThrow();
        }

        try {
            GatewayRefundResult result;
            if (claim.shouldReconcileFirst()) {
                result = reconcileFromGateway(gateway, claim);
                if (result == null && claim.allowCreateIfAbsentOnReconcile()) {
                    result = executeGatewayCreate(gateway, claim);
                }
            } else {
                result = executeGatewayCreate(gateway, claim);
            }

            final GatewayRefundResult finalResult = result;
            if (finalResult != null) {
                txTemplate.executeWithoutResult(status -> finalizeGatewayResult(claim.refundId(), finalResult, actorUserId, actorType));
            }
        } catch (GatewayTimeoutException | GatewayUnavailableException ex) {
            txTemplate.executeWithoutResult(status -> markReconciliationRequired(
                    claim.refundId(),
                    ex instanceof GatewayTimeoutException ? "GATEWAY_TIMEOUT" : "GATEWAY_UNAVAILABLE",
                    ex.getMessage(),
                    actorUserId,
                    actorType
            ));
            if (throwOnUnavailable) {
                throw ex;
            }
        } catch (GatewayRejectedException ex) {
            txTemplate.executeWithoutResult(status -> markGatewayFailed(
                    claim.refundId(),
                    "GATEWAY_REJECTED",
                    ex.getMessage(),
                    actorUserId,
                    actorType
            ));
        }

        return refundRepository.findByIdWithDetails(refundId)
                .orElseThrow(() -> new ResourceNotFoundException("Refund not found: " + refundId));
    }

    /**
     * Explicit retry of a terminal FAILED gateway refund: preserves original failure row and creates
     * a brand-new Refund record with a distinct refundReference and idempotencyKey.
     */
    public Refund retryFailedRefund(
            UUID failedRefundId,
            UUID actorUserId,
            String retryNotes,
            boolean dispatchImmediately) {

        UUID newRefundId = txTemplate.execute(status -> {
            Refund failed = refundRepository.findById(failedRefundId)
                    .orElseThrow(() -> new ResourceNotFoundException("Refund not found: " + failedRefundId));
            if (failed.getRefundStatus() != RefundStatus.FAILED) {
                throw new IllegalStateException("Only FAILED refunds can create a retry record. Current status: " + failed.getRefundStatus());
            }
            if (failed.getVerificationType() == PaymentVerificationType.STAFF_RECORDED) {
                throw new IllegalArgumentException("Offline refunds are recorded via offline refund endpoint.");
            }

            BookingDetails booking = failed.getBooking();
            reservationRepository.findByIdForUpdate(booking.getReservation().getId());
            BookingDetails lockedBooking = bookingDetailsRepository.findByIdForUpdate(booking.getId())
                    .orElseThrow(() -> new ResourceNotFoundException("Booking not found"));
            List<PaymentRecord> lockedRecords = paymentRecordRepository.findAllByBookingIdForUpdateOrderByIdAsc(lockedBooking.getId());
            Refund lockedFailed = refundRepository.findByIdForUpdate(failedRefundId).orElseThrow();

            PaymentRecord targetPr = lockedRecords.stream()
                    .filter(r -> r.getId().equals(lockedFailed.getPaymentRecord().getId()))
                    .findFirst()
                    .orElseThrow(() -> new ResourceNotFoundException("PaymentRecord not found"));

            RefundEligibilityService.PaymentBalanceSummary bal = eligibilityService.computePaymentBalance(targetPr);
            if (lockedFailed.getAmountPaise() > bal.remainingRefundablePaise()) {
                throw new IllegalStateException("Remaining refundable amount insufficient for retry (" + bal.remainingRefundablePaise() + " paise).");
            }

            User actor = actorUserId != null ? userRepository.findById(actorUserId).orElse(null) : null;
            String freshKey = "RETRY-" + lockedFailed.getId() + "-" + UUID.randomUUID().toString().substring(0, 8);
            String note = "Retry of " + lockedFailed.getRefundReference()
                    + (retryNotes != null && !retryNotes.isBlank() ? ": " + retryNotes.trim() : "");

            Refund retry = buildRefundEntity(
                    lockedBooking,
                    targetPr,
                    lockedFailed.getRefundRequestGroup(),
                    lockedFailed.getCompensation(),
                    lockedFailed.getAmountPaise(),
                    lockedFailed.getRefundMethod(),
                    lockedFailed.getRefundReason(),
                    note,
                    actor,
                    freshKey,
                    "RETRY-" + lockedFailed.getRefundReference()
            );
            Refund saved = refundRepository.save(retry);
            if (lockedFailed.getCompensation() != null) {
                PaymentCompensation comp = compensationRepository.findByIdForUpdate(lockedFailed.getCompensation().getId()).orElse(null);
                if (comp != null && comp.getStatus() != CompensationStatus.COMPLETED) {
                    comp.setRefund(saved);
                    comp.setStatus(CompensationStatus.IN_PROGRESS);
                    comp.setUpdatedAt(Instant.now());
                    compensationRepository.save(comp);
                }
            }
            refundStateService.recordInitialState(
                    saved,
                    actor != null ? ActorType.USER : ActorType.SYSTEM,
                    actor,
                    "Retry created from failed refund " + lockedFailed.getRefundReference(),
                    saved.getCorrelationReference()
            );
            reconciliationQueueService.enqueueWork(
                    ReconciliationWorkType.REFUND_DISPATCH,
                    saved.getId(),
                    lockedBooking.getTenant(),
                    lockedBooking,
                    Instant.now().plusSeconds(10)
            );
            return saved.getId();
        });

        if (dispatchImmediately && newRefundId != null) {
            return dispatchRefund(newRefundId, actorUserId, ActorType.USER, false);
        }
        return refundRepository.findByIdWithDetails(newRefundId).orElseThrow();
    }

    private ClaimedDispatch claimRefundForDispatch(UUID refundId, UUID actorUserId, ActorType actorType) {
        Refund refund = refundRepository.findByIdForUpdate(refundId)
                .orElseThrow(() -> new ResourceNotFoundException("Refund not found: " + refundId));

        if (refund.getRefundStatus() == RefundStatus.PROCESSED || refund.getRefundStatus() == RefundStatus.FAILED) {
            return null;
        }
        if (refund.getVerificationType() == PaymentVerificationType.STAFF_RECORDED) {
            return null;
        }
        String gatewayPaymentId = refund.getPaymentRecord().getGatewayPaymentId();
        if (gatewayPaymentId == null || gatewayPaymentId.isBlank()) {
            markGatewayFailed(refundId, "MISSING_GATEWAY_PAYMENT_ID",
                    "Cannot dispatch gateway refund without gateway_payment_id", actorUserId, actorType);
            return null;
        }

        boolean reconcileFirst = refund.getRefundStatus() == RefundStatus.RECONCILIATION_REQUIRED
                || refund.getRefundStatus() == RefundStatus.PROCESSING
                || refund.getGatewayRefundId() != null;
        boolean allowCreateIfAbsent = refund.getGatewayRefundId() == null;

        if (refund.getRefundStatus() == RefundStatus.REQUESTED) {
            User actor = actorUserId != null ? userRepository.findById(actorUserId).orElse(null) : null;
            refundStateService.transition(
                    refund,
                    RefundStatus.PROCESSING,
                    actorType != null ? actorType : ActorType.SYSTEM,
                    actor,
                    "Dispatching refund to gateway " + refund.getGatewayProvider(),
                    null,
                    null,
                    null,
                    null
            );
        }

        return new ClaimedDispatch(
                refund.getId(),
                refund.getRefundReference(),
                refund.getGatewayProvider() != null ? refund.getGatewayProvider() : refund.getPaymentRecord().getGatewayName(),
                refund.getPaymentRecord().getGatewayOrderId(),
                gatewayPaymentId,
                refund.getGatewayRefundId(),
                refund.getAmountPaise(),
                refund.getCurrency(),
                refund.getBooking().getBookingReference(),
                reconcileFirst,
                allowCreateIfAbsent
        );
    }

    private GatewayRefundResult reconcileFromGateway(PaymentGateway gateway, ClaimedDispatch claim) {
        if ((claim.gatewayRefundId() != null && !claim.gatewayRefundId().isBlank())
                || (!gateway.isSimulated() && claim.gatewayOrderId() != null && claim.refundReference() != null)) {
            try {
                return gateway.fetchRefund(claim.gatewayOrderId(), claim.gatewayRefundId(), claim.refundReference());
            } catch (GatewayRejectedException notFoundOrMissing) {
                if (claim.gatewayRefundId() == null) {
                    return null;
                }
                throw notFoundOrMissing;
            }
        }
        List<GatewayRefundResult> existingList = gateway.fetchOrderRefunds(claim.gatewayOrderId(), claim.gatewayPaymentId());
        for (GatewayRefundResult candidate : existingList) {
            if (claim.refundReference().equals(candidate.refundReferenceNote())) {
                return candidate;
            }
        }
        return null;
    }

    private GatewayRefundResult executeGatewayCreate(PaymentGateway gateway, ClaimedDispatch claim) {
        Map<String, String> notes = new LinkedHashMap<>();
        notes.put("refund_reference", claim.refundReference());
        notes.put("booking_reference", claim.bookingReference());
        return gateway.createRefund(new GatewayRefundCommand(
                claim.refundId(),
                claim.refundReference(),
                claim.gatewayOrderId(),
                claim.gatewayPaymentId(),
                claim.amountPaise(),
                claim.currency(),
                notes
        ));
    }

    private void finalizeGatewayResult(
            UUID refundId,
            GatewayRefundResult result,
            UUID actorUserId,
            ActorType actorType) {

        Refund refund = refundRepository.findByIdForUpdate(refundId).orElse(null);
        if (refund == null || refund.getRefundStatus() == RefundStatus.PROCESSED || refund.getRefundStatus() == RefundStatus.FAILED) {
            return;
        }
        User actor = actorUserId != null ? userRepository.findById(actorUserId).orElse(null) : null;

        if (result.gatewayRefundId() != null && refund.getGatewayRefundId() == null) {
            refund.setGatewayRefundId(result.gatewayRefundId());
        }

        if (result.status() == GatewayRefundStatus.PROCESSED) {
            refundStateService.transition(
                    refund,
                    RefundStatus.PROCESSED,
                    actorType != null ? actorType : ActorType.SYSTEM,
                    actor,
                    "Gateway confirmed refund processed (" + result.gatewayRefundId() + ")",
                    result.gatewayRefundId(),
                    null,
                    null,
                    result.processedAt()
            );
            completeActiveWork(ReconciliationWorkType.REFUND_DISPATCH, refund.getId());
            completeActiveWork(ReconciliationWorkType.REFUND_RECONCILIATION, refund.getId());
        } else if (result.status() == GatewayRefundStatus.FAILED) {
            refundStateService.transition(
                    refund,
                    RefundStatus.FAILED,
                    actorType != null ? actorType : ActorType.SYSTEM,
                    actor,
                    "Gateway reported refund failed",
                    result.gatewayRefundId(),
                    result.failureCode() != null ? result.failureCode() : "GATEWAY_REFUND_FAILED",
                    result.failureReason(),
                    null
            );
            completeActiveWork(ReconciliationWorkType.REFUND_DISPATCH, refund.getId());
            completeActiveWork(ReconciliationWorkType.REFUND_RECONCILIATION, refund.getId());
            reconciliationQueueService.openOrUpdateCase(
                    ReconciliationCaseType.AMBIGUOUS_REFUND,
                    refund.getTenant(),
                    refund.getBooking(),
                    null,
                    refund.getPaymentRecord(),
                    refund,
                    null,
                    null,
                    truncate("Gateway refund failed: " + result.failureReason(), 500)
            );
        } else {
            // PENDING or UNKNOWN -> remain PROCESSING and schedule reconciliation polling
            refund.setRefundStatus(RefundStatus.PROCESSING);
            refund.setUpdatedAt(Instant.now());
            refundRepository.save(refund);
            completeActiveWork(ReconciliationWorkType.REFUND_DISPATCH, refund.getId());
            reconciliationQueueService.enqueueWork(
                    ReconciliationWorkType.REFUND_RECONCILIATION,
                    refund.getId(),
                    refund.getTenant(),
                    refund.getBooking(),
                    Instant.now().plusSeconds(30)
            );
        }
    }

    private void markReconciliationRequired(
            UUID refundId,
            String errorCode,
            String errorMessage,
            UUID actorUserId,
            ActorType actorType) {

        Refund refund = refundRepository.findByIdForUpdate(refundId).orElse(null);
        if (refund == null || refund.getRefundStatus() == RefundStatus.PROCESSED || refund.getRefundStatus() == RefundStatus.FAILED) {
            return;
        }
        User actor = actorUserId != null ? userRepository.findById(actorUserId).orElse(null) : null;
        if (refund.getRefundStatus() != RefundStatus.RECONCILIATION_REQUIRED) {
            refundStateService.transition(
                    refund,
                    RefundStatus.RECONCILIATION_REQUIRED,
                    actorType != null ? actorType : ActorType.SYSTEM,
                    actor,
                    "Gateway timeout/unavailable during dispatch; reconciliation required",
                    null,
                    errorCode,
                    truncate(errorMessage, 500),
                    null
            );
        }
        reconciliationQueueService.enqueueWork(
                ReconciliationWorkType.REFUND_RECONCILIATION,
                refund.getId(),
                refund.getTenant(),
                refund.getBooking(),
                Instant.now().plusSeconds(30)
        );
    }

    private void markGatewayFailed(
            UUID refundId,
            String errorCode,
            String errorMessage,
            UUID actorUserId,
            ActorType actorType) {

        Refund refund = refundRepository.findByIdForUpdate(refundId).orElse(null);
        if (refund == null || refund.getRefundStatus() == RefundStatus.PROCESSED || refund.getRefundStatus() == RefundStatus.FAILED) {
            return;
        }
        User actor = actorUserId != null ? userRepository.findById(actorUserId).orElse(null) : null;
        refundStateService.transition(
                refund,
                RefundStatus.FAILED,
                actorType != null ? actorType : ActorType.SYSTEM,
                actor,
                "Gateway rejected refund request",
                null,
                errorCode,
                truncate(errorMessage, 500),
                null
        );
        completeActiveWork(ReconciliationWorkType.REFUND_DISPATCH, refund.getId());
        completeActiveWork(ReconciliationWorkType.REFUND_RECONCILIATION, refund.getId());
        reconciliationQueueService.openOrUpdateCase(
                ReconciliationCaseType.AMBIGUOUS_REFUND,
                refund.getTenant(),
                refund.getBooking(),
                null,
                refund.getPaymentRecord(),
                refund,
                null,
                null,
                truncate(errorMessage, 500)
        );
    }

    private void completeActiveWork(ReconciliationWorkType workType, UUID resourceId) {
        workRepository.findByWorkTypeAndResourceIdAndStatusIn(
                        workType,
                        resourceId,
                        List.of(ReconciliationWorkStatus.PENDING, ReconciliationWorkStatus.PROCESSING))
                .ifPresent(w -> {
                    Instant now = Instant.now();
                    w.setStatus(ReconciliationWorkStatus.RESOLVED);
                    w.setResolvedAt(now);
                    w.setClaimToken(null);
                    w.setLeaseOwner(null);
                    w.setLeaseExpiresAt(null);
                    w.setUpdatedAt(now);
                    workRepository.save(w);
                });
    }

    private Refund buildRefundEntity(
            BookingDetails booking,
            PaymentRecord pr,
            RefundRequestGroup group,
            PaymentCompensation comp,
            int amountPaise,
            PaymentMethod method,
            RefundReason reason,
            String notes,
            User actor,
            String idempotencyKey,
            String correlationPrefix) {

        Refund r = new Refund();
        r.setRefundReference(generateRefundReference());
        r.setTenant(booking.getTenant());
        r.setBooking(booking);
        r.setPaymentRecord(pr);
        r.setRefundRequestGroup(group);
        r.setCompensation(comp);
        r.setAmountPaise(amountPaise);
        r.setCurrency(pr.getCurrency());
        r.setRefundMethod(method);
        r.setVerificationType(pr.getVerificationType());
        r.setRefundStatus(RefundStatus.REQUESTED);
        r.setRefundReason(reason);
        r.setRefundNotes(notes);
        r.setGatewayProvider(pr.getGatewayName());
        r.setCorrelationReference(correlationPrefix + "-" + r.getRefundReference());
        r.setRequestedByUser(actor);
        r.setRequestedAt(Instant.now());
        r.setIdempotencyKey(idempotencyKey);
        r.setUpdatedAt(Instant.now());
        return r;
    }

    private boolean isGatewayBacked(Refund r) {
        return r.getVerificationType() == PaymentVerificationType.GATEWAY_VERIFIED
                || r.getVerificationType() == PaymentVerificationType.SIMULATED_DEV;
    }

    private boolean isProductionProfileActive() {
        for (String profile : environment.getActiveProfiles()) {
            if ("prod".equalsIgnoreCase(profile) || "production".equalsIgnoreCase(profile)) {
                return true;
            }
        }
        return false;
    }

    private static String generateRefundReference() {
        long rnd = ThreadLocalRandom.current().nextLong(100000L, 999999L);
        long ts = Instant.now().getEpochSecond() % 100000L;
        return "RFND-" + ts + "-" + rnd;
    }

    private static String trimToNull(String s) {
        if (s == null) return null;
        String t = s.trim();
        return t.isEmpty() ? null : t;
    }

    private static String truncate(String s, int max) {
        if (s == null) return null;
        return s.length() <= max ? s : s.substring(0, max);
    }

    private record ClaimedDispatch(
            UUID refundId,
            String refundReference,
            String gatewayProvider,
            String gatewayOrderId,
            String gatewayPaymentId,
            String gatewayRefundId,
            int amountPaise,
            String currency,
            String bookingReference,
            boolean shouldReconcileFirst,
            boolean allowCreateIfAbsentOnReconcile
    ) {}
}
