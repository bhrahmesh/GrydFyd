import type { BookingPaymentOutcome, BookingStatus } from './booking';

export type PaymentGatewayMode = 'CASHFREE' | 'SIMULATED_DEV' | 'DISABLED';

export type CancellationReasonCode =
  | 'CUSTOMER_REQUESTED'
  | 'VENUE_REQUESTED'
  | 'MAINTENANCE_RELATED'
  | 'OPERATIONAL_CLOSURE'
  | 'FORCE_MAJEURE';

export type RefundStatus =
  | 'REQUESTED'
  | 'PROCESSING'
  | 'PROCESSED'
  | 'FAILED'
  | 'RECONCILIATION_REQUIRED';

export type RefundReason =
  | 'CUSTOMER_CANCELLATION'
  | 'VENUE_CANCELLATION'
  | 'MAINTENANCE_CANCELLATION'
  | 'OPERATIONAL_CLOSURE'
  | 'FORCE_MAJEURE'
  | 'LATE_PAYMENT_COMPENSATION'
  | 'DUPLICATE_PAYMENT'
  | 'OVERPAYMENT_ADJUSTMENT'
  | 'APPROVED_PARTIAL_REFUND'
  | 'APPROVED_FULL_REFUND';

export type PaymentCorrectionType =
  | 'ERRONEOUS_OVERSTATEMENT'
  | 'VOID_FULL_ENTRY'
  | 'AMOUNT_ADJUSTMENT_DOWN';

export interface PaymentGatewayConfigResponse {
  onlinePaymentAvailable: boolean;
  mode: PaymentGatewayMode;
  simulated: boolean;
  gatewayName: string | null;
  checkoutKey: string | null;
  message: string | null;
}

export interface PaymentOrderResponse {
  attemptId: string;
  bookingId: string;
  bookingReference: string;
  bookingStatus: BookingStatus;
  paymentOutcome: BookingPaymentOutcome;
  attemptStatus: string;
  gatewayName: string;
  simulated: boolean;
  gatewayOrderId: string;
  paymentSessionId?: string | null;
  checkoutKey: string;
  amountPaise: number;
  currency: string;
  paymentDeadlineAt: string | null;
  reservationExpiresAt: string | null;
  serverTime: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
}

export interface VerifyPaymentRequest {
  bookingId: string;
  attemptId?: string;
  gatewayOrderId: string;
  gatewayPaymentId?: string;
  gatewaySignature?: string;
}

export interface PaymentAttemptSummary {
  attemptId: string;
  attemptNumber: number;
  status: string;
  gatewayName: string;
  simulated: boolean;
  gatewayOrderId: string | null;
  paymentSessionId?: string | null;
  gatewayPaymentId: string | null;
  amountPaise: number;
  currency: string;
  failureCode: string | null;
  failureReason: string | null;
  expiresAt: string | null;
  updatedAt: string;
}

export interface CompensationSummary {
  compensationId: string;
  compensationType: string;
  amountPaise: number;
  currency: string;
  status: string;
  reason: string;
  createdAt: string;
  linkedRefundId?: string | null;
  linkedRefundReference?: string | null;
  linkedRefundStatus?: string | null;
  resolvedAt?: string | null;
}

export interface GatewayPaymentRecordItem {
  paymentId: string;
  bookingId: string;
  amountPaise: number;
  currency: string;
  paymentMethod: string;
  verificationType: string;
  status: string;
  externalTransactionRef: string | null;
  notes: string | null;
  receivedAt: string;
  createdAt: string;
}

export interface RefundItem {
  refundId: string;
  refundReference: string;
  tenantId: string;
  bookingId: string | null;
  bookingReference: string | null;
  paymentRecordId: string | null;
  compensationId: string | null;
  amountPaise: number;
  currency: string;
  refundMethod: string;
  verificationType: string;
  refundStatus: RefundStatus;
  refundReason: string;
  refundNotes: string | null;
  gatewayProvider: string | null;
  gatewayRefundId: string | null;
  externalTransactionRef: string | null;
  correlationReference: string | null;
  failureCode: string | null;
  failureReason: string | null;
  requestedByUserId: string | null;
  requestedByUserName: string | null;
  requestedAt: string;
  processedAt: string | null;
  createdAt: string;
  updatedAt: string;
  groundName: string | null;
  venueName: string | null;
}

export interface RefundAuditEventItem {
  id: string;
  previousStatus: string | null;
  newStatus: string;
  actorType: string;
  actorName: string | null;
  amountPaise: number;
  reason: string | null;
  correlationId: string | null;
  createdAt: string;
}

export interface PaymentCorrectionItem {
  correctionId: string;
  tenantId: string;
  bookingId: string;
  paymentRecordId: string;
  correctionType: PaymentCorrectionType;
  correctionDeltaPaise: number;
  reason: string;
  correctedByUserId: string | null;
  correctedByUserName: string | null;
  createdAt: string;
}

export interface RefundDetailResponse {
  refund: RefundItem;
  bookingStatus: string;
  slotStartTime: string;
  slotEndTime: string;
  customerName: string | null;
  paymentGrossPaise: number;
  paymentValidCollectedPaise: number;
  paymentRemainingRefundablePaise: number;
  paymentGatewayId: string | null;
  auditEvents: RefundAuditEventItem[];
  paymentCorrections: PaymentCorrectionItem[];
}

export interface CancellationPreviewResponse {
  bookingId: string;
  bookingReference: string;
  allowed: boolean;
  disallowReason: string | null;
  customerInitiated: boolean;
  reasonCode: CancellationReasonCode;
  policyName: string;
  policyVersion: number;
  calculationBasis: string;
  allocationStrategy: string;
  legacyFallback: boolean;
  secondsBeforeStart: number;
  matchedRefundBps: number;
  matchedTierLabel: string;
  bookingValuePaise: number;
  grossCollectedPaise: number;
  correctionDeltaPaise: number;
  validCollectedPaise: number;
  alreadyRefundedOrReservedPaise: number;
  maxAdditionalRefundPaise: number;
  expectedRefundPaise: number;
  cancellationChargePaise: number;
  evaluatedAt: string;
  allocations: {
    paymentRecordId: string;
    paymentMethod: string;
    verificationType: string;
    grossAmountPaise: number;
    validCollectedPaise: number;
    alreadyReservedPaise: number;
    remainingRefundablePaise: number;
    allocatedRefundPaise: number;
    gatewayName: string | null;
  }[];
}

export interface CancellationPolicyConfig {
  policyId: string | null;
  tenantId: string;
  policyName: string;
  version: number;
  tier1MinHours: number;
  tier1RefundBps: number;
  tier2MinHours: number;
  tier2RefundBps: number;
  tier3RefundBps: number;
  venueForcedRefundBps: number;
  calculationBasis: 'COLLECTED_PERCENT' | 'BOOKING_VALUE_FEE';
  allocationStrategy: 'GATEWAY_FIRST_MOST_RECENT' | 'MOST_RECENT_FIRST' | 'PROPORTIONAL';
  effectiveFrom: string;
  updatedAt: string;
}

export interface ReconciliationCaseItem {
  caseId: string;
  caseNumber: string;
  tenantId: string;
  tenantName: string | null;
  bookingId: string | null;
  bookingReference: string | null;
  paymentAttemptId: string | null;
  paymentRecordId: string | null;
  refundId: string | null;
  refundReference: string | null;
  webhookEventId: string | null;
  reconciliationWorkId: string | null;
  workStatus: string | null;
  caseType: string;
  status: string;
  attemptCount: number;
  lastAttemptedAt: string | null;
  sanitizedFailureReason: string | null;
  resolutionNotes: string | null;
  resolvedByUserId: string | null;
  resolvedByUserName: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReconciliationMetricsResponse {
  pendingOrProcessingRefundCount: number;
  reconciliationRequiredRefundCount: number;
  failedRefundCount: number;
  unresolvedCompensationCount: number;
  pendingWorkCount: number;
  manualReviewWorkCount: number;
  openCaseCount: number;
  oldestUnresolvedCaseAgeSeconds: number;
  computedAt: string;
}

export interface BookingPaymentStatusResponse {
  bookingId: string;
  bookingReference: string;
  bookingStatus: BookingStatus;
  paymentOutcome: BookingPaymentOutcome;
  priceSnapshotPaise: number;
  paidPaise: number;
  remainingPaise: number;
  refundedPaise?: number;
  pendingRefundPaise?: number;
  currency: string;
  reservationExpiresAt: string | null;
  paymentDeadlineAt: string | null;
  serverTime: string;
  onlinePaymentAvailable: boolean;
  gatewayMode: PaymentGatewayMode;
  simulated: boolean;
  checkoutKey: string | null;
  latestAttempt: PaymentAttemptSummary | null;
  payments: GatewayPaymentRecordItem[];
  compensations: CompensationSummary[];
  refunds?: RefundItem[];
  corrections?: PaymentCorrectionItem[];
}

export interface SimulatedOutcomeResponse {
  gatewayName: string;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  gatewaySignature: string;
  simulatedStatus: string;
  webhookProcessed: boolean;
}
