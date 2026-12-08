'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { BookingSummary } from '@/components/booking/BookingSummary';
import { HoldCountdown } from '@/components/booking/HoldCountdown';
import { BookingStatusBadge } from '@/components/booking/BookingStatusBadge';
import { CancellationDialog, type CancellationConfirmPayload } from '@/components/booking/CancellationDialog';
import { RefundStatusTimeline } from '@/components/booking/RefundStatusTimeline';
import { BookingDocumentsPanel } from '@/components/booking/BookingDocumentsPanel';
import { fetchBookingDetail, cancelBooking } from '@/lib/api/bookings';
import {
  fetchBookingPaymentStatus,
  createPaymentOrder,
  verifyPayment,
  triggerSimulatedOutcome,
} from '@/lib/api/payments';
import type { BookingResponse } from '@/types/booking';
import type { BookingPaymentStatusResponse, PaymentOrderResponse } from '@/types/payment';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

declare global {
  interface Window {
    Cashfree?: (config: { mode: 'sandbox' | 'production' }) => {
      checkout: (options: {
        paymentSessionId: string;
        redirectTarget?: '_self' | '_blank' | '_modal' | HTMLElement;
      }) => Promise<{ error?: { message?: string }; redirect?: boolean; paymentDetails?: unknown }>;
    };
  }
}

const CASHFREE_SDK_URL = 'https://sdk.cashfree.com/js/v3/cashfree.js';

function formatPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function generateIdempotencyKey(bookingId: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pay-${bookingId.slice(0, 8)}-${crypto.randomUUID()}`;
  }
  return `pay-${bookingId.slice(0, 8)}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function loadCashfreeSdkScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Cashfree) return true;
  return new Promise((resolve) => {
    const existing = document.querySelector(`script[src="${CASHFREE_SDK_URL}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Cashfree)));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = CASHFREE_SDK_URL;
    script.async = true;
    script.onload = () => resolve(Boolean(window.Cashfree));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function CheckoutContent() {
  const params = useParams();
  const router = useRouter();
  const bookingId = params.bookingId as string;

  const [booking, setBooking] = useState<BookingResponse | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<BookingPaymentStatusResponse | null>(null);
  const [activeOrder, setActiveOrder] = useState<PaymentOrderResponse | null>(null);
  const [simModalOpen, setSimModalOpen] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [isInitiating, setIsInitiating] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isPolling, setIsPolling] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [showCancel, setShowCancel] = useState(false);
  const [holdExpired, setHoldExpired] = useState(false);

  const idemStorageKey = `gf_pay_idem_${bookingId}`;
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadAll = useCallback(async () => {
    if (!bookingId) return;
    const [bRes, pRes] = await Promise.all([
      fetchBookingDetail(bookingId),
      fetchBookingPaymentStatus(bookingId),
    ]);

    if (bRes.ok && bRes.data) {
      setBooking(bRes.data);
      if (bRes.data.bookingStatus === 'EXPIRED') {
        setHoldExpired(true);
      }
    } else if (!bRes.ok) {
      setError(bRes.error ?? 'Failed to load booking');
    }

    if (pRes.ok && pRes.data) {
      setPaymentStatus(pRes.data);
      if (pRes.data.bookingStatus === 'EXPIRED') {
        setHoldExpired(true);
      }
      if (
        pRes.data.bookingStatus === 'CONFIRMED' ||
        pRes.data.bookingStatus === 'CANCELLED' ||
        pRes.data.bookingStatus === 'EXPIRED'
      ) {
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(idemStorageKey);
        }
        setSimModalOpen(false);
      }
    }
    setIsLoading(false);
  }, [bookingId, idemStorageKey]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const hasPendingCompensation = Boolean(
    paymentStatus?.compensations?.some((c) => c.status === 'REQUIRED' || c.status === 'PROCESSING')
  );

  // Automatic status polling while waiting for gateway confirmation, webhook, or active compensation refund
  useEffect(() => {
    const attemptStatus = paymentStatus?.latestAttempt?.status;
    const shouldPoll =
      hasPendingCompensation ||
      (booking?.bookingStatus === 'PAYMENT_PENDING' &&
        (attemptStatus === 'ORDER_CREATED' ||
          attemptStatus === 'PENDING' ||
          attemptStatus === 'AUTHORIZED' ||
          attemptStatus === 'AMBIGUOUS' ||
          isPolling));

    if (!shouldPoll) {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    pollTimerRef.current = setInterval(() => {
      loadAll();
    }, 2500);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [booking?.bookingStatus, paymentStatus?.latestAttempt?.status, hasPendingCompensation, isPolling, loadAll]);

  const openCashfreeHostedCheckout = async (order: PaymentOrderResponse) => {
    if (!order.paymentSessionId) {
      setError('Missing Cashfree payment session ID. Please retry payment.');
      return;
    }
    const loaded = await loadCashfreeSdkScript();
    if (!loaded || !window.Cashfree) {
      setError('Could not load Cashfree Checkout SDK. Please check your connection and try again.');
      return;
    }

    const cashfreeMode = order.checkoutKey === 'production' ? 'production' : 'sandbox';
    setStatusNotice('Opening Cashfree Checkout...');
    try {
      const cashfree = window.Cashfree({ mode: cashfreeMode });
      const result = await cashfree.checkout({
        paymentSessionId: order.paymentSessionId,
        redirectTarget: '_self',
      });
      if (result?.error) {
        setStatusNotice(null);
        setError(result.error.message || 'Cashfree checkout could not be completed. You can retry before your hold expires.');
        await loadAll();
      }
    } catch (err) {
      setStatusNotice(null);
      setError(err instanceof Error ? err.message : 'Failed to open Cashfree Checkout.');
      await loadAll();
    }
  };

  const handlePayNow = async (forceNewAttempt = false) => {
    if (!booking || isInitiating) return;
    setError(null);
    setStatusNotice(null);

    // If an unresolved active order already exists on reload and user isn't retrying a FAILED attempt, resume it cleanly
    const existingAttempt = paymentStatus?.latestAttempt;
    if (
      !forceNewAttempt &&
      existingAttempt &&
      existingAttempt.gatewayOrderId &&
      ['ORDER_CREATED', 'PENDING', 'AUTHORIZED'].includes(existingAttempt.status) &&
      booking.bookingStatus === 'PAYMENT_PENDING' &&
      (existingAttempt.simulated || Boolean(existingAttempt.paymentSessionId))
    ) {
      const resumed: PaymentOrderResponse = {
        attemptId: existingAttempt.attemptId,
        bookingId: booking.bookingId,
        bookingReference: booking.bookingReference,
        bookingStatus: booking.bookingStatus,
        paymentOutcome: paymentStatus.paymentOutcome,
        attemptStatus: existingAttempt.status,
        gatewayName: existingAttempt.gatewayName,
        simulated: existingAttempt.simulated,
        gatewayOrderId: existingAttempt.gatewayOrderId,
        paymentSessionId: existingAttempt.paymentSessionId ?? null,
        checkoutKey: paymentStatus.checkoutKey || 'sandbox',
        amountPaise: existingAttempt.amountPaise,
        currency: existingAttempt.currency,
        paymentDeadlineAt: paymentStatus.paymentDeadlineAt,
        reservationExpiresAt: paymentStatus.reservationExpiresAt,
        serverTime: paymentStatus.serverTime,
        customerName: null,
        customerEmail: null,
        customerPhone: null,
      };
      setActiveOrder(resumed);
      if (resumed.simulated) {
        setSimModalOpen(true);
      } else {
        await openCashfreeHostedCheckout(resumed);
      }
      return;
    }

    setIsInitiating(true);
    let idemKey =
      !forceNewAttempt && typeof window !== 'undefined'
        ? window.sessionStorage.getItem(idemStorageKey)
        : null;
    if (!idemKey) {
      idemKey = generateIdempotencyKey(booking.bookingId);
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(idemStorageKey, idemKey);
      }
    }

    const res = await createPaymentOrder(booking.bookingId, idemKey);
    setIsInitiating(false);

    if (!res.ok) {
      setError(res.error ?? 'Failed to initiate payment order');
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(idemStorageKey);
      }
      await loadAll();
      return;
    }

    const order = res.data;
    setActiveOrder(order);
    await loadAll();

    if (order.simulated) {
      setSimModalOpen(true);
    } else {
      await openCashfreeHostedCheckout(order);
    }
  };

  const handleSimulatedAction = async (
    outcome: 'CAPTURED' | 'AUTHORIZED' | 'FAILED' | 'DELAYED_WEBHOOK_CAPTURE'
  ) => {
    const attemptId = activeOrder?.attemptId || paymentStatus?.latestAttempt?.attemptId;
    if (!booking || !attemptId) return;

    setIsVerifying(true);
    setError(null);
    setStatusNotice(null);

    const simRes = await triggerSimulatedOutcome(booking.bookingId, attemptId, outcome);
    if (!simRes.ok) {
      setError(simRes.error ?? 'Simulated gateway call failed');
      setIsVerifying(false);
      return;
    }

    const sim = simRes.data;
    if (outcome === 'DELAYED_WEBHOOK_CAPTURE') {
      setSimModalOpen(false);
      setIsPolling(true);
      setStatusNotice('Simulated webhook dispatched. Reconciling booking status...');
      await loadAll();
      setIsVerifying(false);
      return;
    }

    const vRes = await verifyPayment({
      bookingId: booking.bookingId,
      attemptId,
      gatewayOrderId: sim.gatewayOrderId,
      gatewayPaymentId: sim.gatewayPaymentId,
      gatewaySignature: sim.gatewaySignature || '',
    });

    if (vRes.ok && vRes.data) {
      setPaymentStatus(vRes.data);
      if (vRes.data.bookingStatus === 'CONFIRMED') {
        setSimModalOpen(false);
        setStatusNotice(null);
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(idemStorageKey);
        }
      } else if (outcome === 'AUTHORIZED') {
        setSimModalOpen(false);
        setIsPolling(true);
        setStatusNotice('Payment authorized at simulated gateway; awaiting final capture settlement...');
      } else if (outcome === 'FAILED') {
        setSimModalOpen(false);
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(idemStorageKey);
        }
        setError(
          vRes.data.latestAttempt?.failureReason ||
            'Simulated payment failed. You can retry payment before your hold expires.'
        );
      }
      await loadAll();
    } else if (!vRes.ok) {
      setError(vRes.error ?? 'Verification failed');
      await loadAll();
    }

    setIsVerifying(false);
  };

  const handleSimulatedDismiss = () => {
    setSimModalOpen(false);
    setStatusNotice(
      'Simulated checkout was dismissed before completion. Your payment attempt remains open — resume or retry before the hold deadline.'
    );
  };

  const handleCancel = async (reason: string, details?: CancellationConfirmPayload) => {
    if (!booking) return;
    setIsCancelling(true);
    setShowCancel(false);
    const res = await cancelBooking(booking.bookingId, reason, {
      reasonCode: 'CUSTOMER_REQUESTED',
      expectedRefundPaise: details?.expectedRefundPaise,
      idempotencyKey: details?.idempotencyKey,
    });
    if (res.ok && res.data) {
      setBooking(res.data);
      setSimModalOpen(false);
      await loadAll();
    } else if (!res.ok) {
      setError(res.error ?? 'Cancellation failed');
    }
    setIsCancelling(false);
  };

  const handleRefreshStatus = async () => {
    if (!booking) return;
    setError(null);
    const attempt = paymentStatus?.latestAttempt;
    if (
      attempt &&
      attempt.gatewayOrderId &&
      !attempt.simulated &&
      booking.bookingStatus === 'PAYMENT_PENDING' &&
      ['ORDER_CREATED', 'PENDING', 'AUTHORIZED', 'AMBIGUOUS'].includes(attempt.status)
    ) {
      setIsVerifying(true);
      const vRes = await verifyPayment({
        bookingId: booking.bookingId,
        attemptId: attempt.attemptId,
        gatewayOrderId: attempt.gatewayOrderId,
      });
      if (!vRes.ok) {
        setError(vRes.error ?? 'Failed to verify payment status with Cashfree');
      }
      setIsVerifying(false);
    }
    await loadAll();
  };

  const effectiveExpiresAt =
    paymentStatus?.paymentDeadlineAt || paymentStatus?.reservationExpiresAt || booking?.expiresAt;
  const effectiveServerTime = paymentStatus?.serverTime || booking?.serverTime;
  const latestAttempt = paymentStatus?.latestAttempt;
  const gatewayDisabled = paymentStatus ? !paymentStatus.onlinePaymentAvailable : false;
  const hasConflictCompensation =
    paymentStatus?.paymentOutcome === 'CONFLICT_REFUND_REQUIRED' ||
    (paymentStatus?.compensations && paymentStatus.compensations.length > 0);
  const canAttemptPayment =
    (booking?.bookingStatus === 'HELD' || booking?.bookingStatus === 'PAYMENT_PENDING') &&
    !holdExpired &&
    !gatewayDisabled;

  return (
      <div className="flex min-h-screen flex-col bg-gray-50">
        <Header />
        <main className="flex-1 py-8">
          <div className="mx-auto max-w-xl px-4 sm:px-6">
            <PageBreadcrumb
              items={[
                { label: 'My Bookings', href: '/bookings' },
                { label: booking?.bookingReference || 'Booking', href: `/bookings/${bookingId}` },
                { label: 'Checkout' },
              ]}
              backHref="/bookings"
              backLabel="Back to My Bookings"
            />
            <div className="mb-6">
              <h1 className="text-2xl font-extrabold text-gray-900">Checkout</h1>
            </div>

            {isLoading ? (
              <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-500">
                Loading booking & payment details...
              </div>
            ) : booking ? (
              <div className="space-y-5">
                {paymentStatus?.simulated && (
                  <div
                    data-testid="simulated-gateway-banner"
                    className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900"
                  >
                    DEVELOPMENT SIMULATED GATEWAY — Non-production test checkout. Not a real Cashfree transaction.
                  </div>
                )}

                {/* Status + countdown */}
                <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-white px-5 py-4 shadow-sm">
                  <BookingStatusBadge status={booking.bookingStatus} />
                  {(booking.bookingStatus === 'HELD' || booking.bookingStatus === 'PAYMENT_PENDING') &&
                    effectiveExpiresAt &&
                    effectiveServerTime && (
                      <HoldCountdown
                        expiresAt={effectiveExpiresAt}
                        serverTime={effectiveServerTime}
                        onExpired={() => {
                          setHoldExpired(true);
                          setSimModalOpen(false);
                          loadAll();
                        }}
                      />
                    )}
                </div>

                {holdExpired &&
                  (booking.bookingStatus === 'HELD' || booking.bookingStatus === 'PAYMENT_PENDING') && (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">
                      Your hold deadline has elapsed. Refreshing reservation status...
                    </div>
                  )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                  >
                    {error}
                  </div>
                )}

                {statusNotice && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
                    {statusNotice}
                  </div>
                )}

                {/* Authoritative Summary card */}
                <BookingSummary booking={booking} />

                {/* Late / Conflicting Payment Compensation Alert */}
                {hasConflictCompensation && paymentStatus && (
                  <div
                    data-testid="conflict-compensation-alert"
                    className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-2"
                  >
                    <h3 className="text-sm font-bold text-amber-900">
                      Payment Captured After Reservation Ended — Refund Required
                    </h3>
                    <p className="text-xs text-amber-800">
                      Your payment was received by the gateway, but the booking remained{' '}
                      <strong>{booking.bookingStatus}</strong>. Automatic slot re-acquisition is disabled to
                      protect inventory integrity. A durable refund requirement has been queued.
                    </p>
                    {paymentStatus.compensations.map((comp) => (
                      <div
                        key={comp.compensationId}
                        className="rounded-lg bg-white/80 px-3 py-2 text-xs text-amber-900 border border-amber-200"
                      >
                        <div className="flex justify-between font-semibold">
                          <span>{comp.compensationType}</span>
                          <span>{formatPaise(comp.amountPaise)}</span>
                        </div>
                        <div className="text-[11px] text-amber-700 mt-0.5 flex flex-wrap gap-x-3">
                          <span>
                            Queue Status: <span className="font-mono font-semibold">{comp.status}</span>
                          </span>
                          {comp.linkedRefundReference && (
                            <span>
                              Refund:{' '}
                              <span className="font-mono font-semibold">
                                {comp.linkedRefundReference} ({comp.linkedRefundStatus})
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {paymentStatus?.refunds && paymentStatus.refunds.length > 0 && (
                  <RefundStatusTimeline refunds={paymentStatus.refunds} />
                )}

                {/* Active Attempt / Recovery panel on PAYMENT_PENDING */}
                {booking.bookingStatus === 'PAYMENT_PENDING' && latestAttempt && !holdExpired && (
                  <div
                    data-testid="payment-attempt-status-card"
                    className="rounded-xl border border-blue-200 bg-white p-4 shadow-sm space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wide text-blue-700">
                        Attempt #{latestAttempt.attemptNumber} ({latestAttempt.status})
                      </span>
                      {latestAttempt.gatewayOrderId && (
                        <span className="font-mono text-xs text-gray-500">
                          {latestAttempt.gatewayOrderId}
                        </span>
                      )}
                    </div>
                    {latestAttempt.failureReason && (
                      <p className="text-xs text-red-600">{latestAttempt.failureReason}</p>
                    )}
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleRefreshStatus}
                        disabled={isVerifying || isInitiating}
                        className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                      >
                        {isVerifying ? 'Checking Cashfree...' : 'Refresh Payment Status'}
                      </button>
                      {latestAttempt.gatewayOrderId &&
                        ['ORDER_CREATED', 'PENDING', 'AUTHORIZED'].includes(latestAttempt.status) &&
                        !gatewayDisabled && (
                          <button
                            type="button"
                            onClick={() => handlePayNow(false)}
                            disabled={isInitiating || isVerifying}
                            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                          >
                            Resume Checkout
                          </button>
                        )}
                    </div>
                  </div>
                )}

                {/* Disabled Gateway Message (never displays false confirmation!) */}
                {(booking.bookingStatus === 'HELD' || booking.bookingStatus === 'PAYMENT_PENDING') &&
                  !holdExpired &&
                  gatewayDisabled && (
                    <div
                      data-testid="gateway-disabled-banner"
                      className="rounded-xl border border-gray-300 bg-gray-100 p-5 space-y-3"
                    >
                      <h3 className="text-sm font-bold text-gray-900">
                        Online Payments Temporarily Unavailable
                      </h3>
                      <p className="text-xs text-gray-600">
                        Online checkout is currently disabled on this environment. Complete booking via venue
                        staff POS or release your hold below.
                      </p>
                      <button
                        onClick={() => setShowCancel(true)}
                        disabled={isCancelling}
                        className="w-full rounded-xl border border-red-300 bg-white py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        Release Hold
                      </button>
                    </div>
                  )}

                {/* Active Payment Actions */}
                {canAttemptPayment && (
                  <div className="space-y-3">
                    {latestAttempt?.status === 'FAILED' ? (
                      <button
                        type="button"
                        onClick={() => handlePayNow(true)}
                        disabled={isInitiating || isVerifying}
                        className="w-full rounded-xl bg-green-600 py-3 text-base font-bold text-white hover:bg-green-700 disabled:opacity-50 transition-colors"
                      >
                        {isInitiating
                          ? 'Starting Retry...'
                          : `Retry Payment — ${formatPaise(paymentStatus?.remainingPaise ?? booking.priceSnapshotPaise)}`}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handlePayNow(false)}
                        disabled={isInitiating || isVerifying}
                        className="w-full rounded-xl bg-green-600 py-3 text-base font-bold text-white hover:bg-green-700 disabled:opacity-50 transition-colors"
                      >
                        {isInitiating
                          ? 'Preparing Order...'
                          : isVerifying
                            ? 'Verifying Payment...'
                            : paymentStatus?.simulated
                              ? `Open Simulated Checkout — ${formatPaise(paymentStatus.remainingPaise)}`
                              : `Pay Now — ${formatPaise(paymentStatus?.remainingPaise ?? booking.priceSnapshotPaise)}`}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowCancel(true)}
                      disabled={isCancelling || isVerifying}
                      className="w-full rounded-xl border border-red-300 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      Release Hold
                    </button>
                  </div>
                )}

                {/* Confirmed Outcome */}
                {booking.bookingStatus === 'CONFIRMED' && (
                  <div className="space-y-3">
                    <div
                      data-testid="booking-confirmed-card"
                      className="rounded-xl border border-green-200 bg-green-50 p-4 text-center"
                    >
                      <p className="text-sm font-bold text-green-800">Booking Confirmed ✓</p>
                      <p className="text-xs text-green-600 mt-1">
                        Reference: <span className="font-mono font-bold">{booking.bookingReference}</span>
                      </p>
                      {paymentStatus && paymentStatus.payments.length > 0 && (
                        <p className="text-xs text-green-700 mt-1">
                          Paid {formatPaise(paymentStatus.paidPaise)} via{' '}
                          {paymentStatus.payments[0].paymentMethod} ({paymentStatus.payments[0].verificationType})
                        </p>
                      )}
                      {paymentStatus && (paymentStatus.refundedPaise ?? 0) > 0 && (
                        <p className="text-xs text-blue-700 mt-1 font-semibold">
                          Refunded {formatPaise(paymentStatus.refundedPaise ?? 0)}
                        </p>
                      )}
                    </div>
                    {booking.cancellable && (
                      <button
                        type="button"
                        data-testid="open-cancel-modal-btn"
                        onClick={() => setShowCancel(true)}
                        disabled={isCancelling}
                        className="w-full rounded-xl border border-red-300 bg-white py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        Cancel Booking & View Refund Preview
                      </button>
                    )}
                  </div>
                )}

                {/* Cancelled / Expired Outcome */}
                {(booking.bookingStatus === 'CANCELLED' || booking.bookingStatus === 'EXPIRED') && (
                  <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-center">
                    <p className="text-sm font-medium text-gray-700">
                      {booking.bookingStatus === 'CANCELLED'
                        ? 'This booking has been cancelled.'
                        : 'This hold has expired.'}
                    </p>
                    <div className="mt-3 flex justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => loadAll()}
                        className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                      >
                        Refresh Status
                      </button>
                      <button
                        type="button"
                        onClick={() => router.push(`/venues/${booking.venueId}/availability`)}
                        className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700"
                      >
                        Book Again
                      </button>
                    </div>
                  </div>
                )}

                <BookingDocumentsPanel
                  bookingId={booking.bookingId}
                  refreshKey={`${booking.bookingStatus}:${paymentStatus?.paidPaise ?? 0}:${paymentStatus?.refunds?.length ?? 0}`}
                />
              </div>
            ) : (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                {error || 'Booking not found.'}
              </div>
            )}
          </div>
        </main>
        <Footer />

        {/* Simulated Dev/Test Checkout Modal */}
        {simModalOpen && activeOrder && (
          <div
            data-testid="simulated-checkout-modal"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          >
            <div className="w-full max-w-md rounded-2xl border border-amber-300 bg-white p-6 shadow-xl space-y-4">
              <div className="flex items-start justify-between">
                <div>
                  <span className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                    SIMULATED DEV GATEWAY
                  </span>
                  <h2 className="mt-2 text-lg font-bold text-gray-900">Complete Test Payment</h2>
                  <p className="text-xs text-gray-500 font-mono mt-0.5">{activeOrder.gatewayOrderId}</p>
                </div>
                <button
                  type="button"
                  onClick={handleSimulatedDismiss}
                  className="rounded-lg px-2 py-1 text-sm text-gray-500 hover:bg-gray-100"
                  aria-label="Dismiss simulated checkout"
                >
                  ✕
                </button>
              </div>

              <div className="rounded-xl bg-gray-50 p-3 text-sm flex justify-between">
                <span className="text-gray-600">Payable Amount</span>
                <span className="font-bold text-gray-900">{formatPaise(activeOrder.amountPaise)}</span>
              </div>

              <p className="text-xs text-amber-800">
                Simulated outcomes mark payment records as <code>SIMULATED_DEV</code> and never fabricate{' '}
                <code>GATEWAY_VERIFIED</code> Cashfree entries.
              </p>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={() => handleSimulatedAction('CAPTURED')}
                  className="w-full rounded-xl bg-green-600 py-2.5 text-sm font-bold text-white hover:bg-green-700 disabled:opacity-50"
                >
                  {isVerifying ? 'Processing...' : 'Simulate Payment Success (Captured)'}
                </button>
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={() => handleSimulatedAction('AUTHORIZED')}
                  className="w-full rounded-xl border border-blue-300 bg-blue-50 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                >
                  Simulate Authorized (Awaiting Webhook Capture)
                </button>
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={() => handleSimulatedAction('FAILED')}
                  className="w-full rounded-xl border border-red-300 bg-red-50 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                >
                  Simulate Payment Failure (Card Declined)
                </button>
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={handleSimulatedDismiss}
                  className="w-full rounded-xl border border-gray-300 py-2 text-xs font-medium text-gray-600 hover:bg-gray-50"
                >
                  Interrupt / Close Checkout
                </button>
              </div>
            </div>
          </div>
        )}

        <CancellationDialog
          open={showCancel}
          bookingId={booking?.bookingId}
          onClose={() => setShowCancel(false)}
          onConfirm={handleCancel}
          isLoading={isCancelling}
        />
      </div>
  );
}

export default function CheckoutPage() {
  return (
    <ProtectedRoute>
      <CheckoutContent />
    </ProtectedRoute>
  );
}
