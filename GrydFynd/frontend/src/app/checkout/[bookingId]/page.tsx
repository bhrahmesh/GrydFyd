'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import { BookingSummary } from '@/components/booking/BookingSummary';
import { HoldCountdown } from '@/components/booking/HoldCountdown';
import { BookingStatusBadge } from '@/components/booking/BookingStatusBadge';
import { CancellationDialog, type CancellationConfirmPayload } from '@/components/booking/CancellationDialog';
import { RefundStatusTimeline } from '@/components/booking/RefundStatusTimeline';
import Link from 'next/link';
import { BookingDocumentsPanel } from '@/components/booking/BookingDocumentsPanel';
import { fetchBookingDetail, cancelBooking } from '@/lib/api/bookings';
import { createOpenGame, fetchOpenGameByBookingId } from '@/lib/api/opengames';
import {
  fetchBookingPaymentStatus,
  createPaymentOrder,
  verifyPayment,
  triggerSimulatedOutcome,
} from '@/lib/api/payments';
import type { BookingResponse } from '@/types/booking';
import type { OpenGameSummary, SkillLevel } from '@/types/opengame';
import type { BookingPaymentStatusResponse, PaymentOrderResponse } from '@/types/payment';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function formatPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function generateIdempotencyKey(bookingId: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pay-${bookingId.slice(0, 8)}-${crypto.randomUUID()}`;
  }
  return `pay-${bookingId.slice(0, 8)}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Razorpay) return true;
  return new Promise((resolve) => {
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function CheckoutContent() {
  const params = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const bookingId = params.bookingId as string;

  const [booking, setBooking] = useState<BookingResponse | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<BookingPaymentStatusResponse | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [isInitiating, setIsInitiating] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isPolling, setIsPolling] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [showCancel, setShowCancel] = useState(false);
  const [holdExpired, setHoldExpired] = useState(false);

  // Integrated Open Game setup during booking checkout
  const [hostOpenGame, setHostOpenGame] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const sp = new URLSearchParams(window.location.search);
    return sp.get('mode') === 'open-game' || Boolean(window.sessionStorage.getItem(`gf_og_draft_${bookingId}`));
  });
  const [ogTitle, setOgTitle] = useState('');
  const [ogTotalSpots, setOgTotalSpots] = useState(10);
  const [ogHostGroupSize, setOgHostGroupSize] = useState(2);
  const [ogCostInr, setOgCostInr] = useState('150');
  const [ogSkill, setOgSkill] = useState<SkillLevel>('ALL_LEVELS');
  const [ogAutoApprove, setOgAutoApprove] = useState(true);
  const [ogSharePhone, setOgSharePhone] = useState(false);
  const [hostedGame, setHostedGame] = useState<OpenGameSummary | null>(null);
  const [ogPublishing, setOgPublishing] = useState(false);
  const [ogError, setOgError] = useState<string | null>(null);
  const publishedOgRef = useRef(false);
  const [activePayOrder, setActivePayOrder] = useState<PaymentOrderResponse | null>(null);
  const [selectedPayMethod, setSelectedPayMethod] = useState<'UPI' | 'CARD' | 'NETBANKING'>('UPI');
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const idemStorageKey = `gf_pay_idem_${bookingId}`;
  const ogDraftKey = `gf_og_draft_${bookingId}`;
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadAll = useCallback(async () => {
    if (!bookingId) return;
    const [bRes, pRes] = await Promise.all([
      fetchBookingDetail(bookingId),
      fetchBookingPaymentStatus(bookingId),
    ]);

    if (bRes.ok && bRes.data) {
      setBooking(bRes.data);
      setOgTitle((prev) => prev || `Open Match at ${bRes.data.venueName}`);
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
      }
    }
    setIsLoading(false);
  }, [bookingId, idemStorageKey]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Restore saved Open Game draft if user opened via ?mode=open-game or refreshed checkout
  useEffect(() => {
    if (typeof window === 'undefined' || !bookingId) return;
    const raw = window.sessionStorage.getItem(ogDraftKey);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      setHostOpenGame(true);
      if (parsed.title) setOgTitle(parsed.title);
      if (parsed.totalSpots) setOgTotalSpots(Number(parsed.totalSpots));
      if (parsed.hostGroupSize) setOgHostGroupSize(Number(parsed.hostGroupSize));
      if (parsed.costSharePaise !== undefined) setOgCostInr(String(Math.round(Number(parsed.costSharePaise) / 100)));
      if (parsed.skillLevel) setOgSkill(parsed.skillLevel);
      if (typeof parsed.autoApprove === 'boolean') setOgAutoApprove(parsed.autoApprove);
      if (typeof parsed.shareHostPhone === 'boolean') setOgSharePhone(parsed.shareHostPhone);
    } catch {
      // ignore malformed session draft
    }
  }, [bookingId, ogDraftKey]);

  // Persist Open Game draft while user configures before completing Razorpay payment
  useEffect(() => {
    if (typeof window === 'undefined' || !bookingId) return;
    if (booking?.bookingStatus === 'CONFIRMED') return;
    if (!hostOpenGame) {
      window.sessionStorage.removeItem(ogDraftKey);
      return;
    }
    const costSharePaise = Math.max(0, Math.round(Number(ogCostInr || '0') * 100));
    window.sessionStorage.setItem(
      ogDraftKey,
      JSON.stringify({
        title: ogTitle || (booking ? `Open Match at ${booking.venueName}` : 'Open Match'),
        totalSpots: ogTotalSpots,
        hostGroupSize: ogHostGroupSize,
        costSharePaise: Number.isFinite(costSharePaise) ? costSharePaise : 0,
        skillLevel: ogSkill,
        autoApprove: ogAutoApprove,
        shareHostPhone: ogSharePhone,
      })
    );
  }, [
    booking,
    bookingId,
    hostOpenGame,
    ogAutoApprove,
    ogCostInr,
    ogDraftKey,
    ogHostGroupSize,
    ogSharePhone,
    ogSkill,
    ogTitle,
    ogTotalSpots,
  ]);

  // Once booking is CONFIRMED, load existing Open Game or auto-publish drafted Open Game
  useEffect(() => {
    if (!booking || booking.bookingStatus !== 'CONFIRMED') return;
    let active = true;

    async function syncConfirmedOpenGame() {
      const existingRes = await fetchOpenGameByBookingId(booking!.bookingId);
      if (!active) return;
      if (existingRes.ok && existingRes.data) {
        setHostedGame(existingRes.data);
        if (typeof window !== 'undefined') window.sessionStorage.removeItem(ogDraftKey);
        return;
      }

      if (publishedOgRef.current || typeof window === 'undefined') return;
      const rawDraft = window.sessionStorage.getItem(ogDraftKey);
      if (!rawDraft) return;

      publishedOgRef.current = true;
      setOgPublishing(true);
      setOgError(null);
      try {
        const draft = JSON.parse(rawDraft);
        const total = Math.max(2, Number(draft.totalSpots || 10));
        const hostSize = Math.min(total - 1, Math.max(1, Number(draft.hostGroupSize || 2)));
        const res = await createOpenGame({
          bookingId: booking!.bookingId,
          title: String(draft.title || `Open Match at ${booking!.venueName}`).trim(),
          skillLevel: draft.skillLevel || 'ALL_LEVELS',
          totalSpots: total,
          hostGroupSize: hostSize,
          costSharePaise: Number(draft.costSharePaise || 0),
          autoApprove: draft.autoApprove !== false,
          shareHostPhone: Boolean(draft.shareHostPhone),
        });
        if (!active) return;
        if (res.ok && res.data) {
          setHostedGame(res.data.game);
          window.sessionStorage.removeItem(ogDraftKey);
          redirectTimerRef.current = setTimeout(() => {
            router.push(`/open-games?tab=my&hosted=${res.data.game.gameId}`);
          }, 1200);
        } else if (!res.ok) {
          setOgError(res.error ?? 'Could not publish Open Game automatically.');
        }
      } catch {
        setOgError('Could not publish Open Game automatically.');
      } finally {
        if (active) setOgPublishing(false);
      }
    }

    syncConfirmedOpenGame();
    return () => {
      active = false;
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, [booking, ogDraftKey, router]);

  const hasPendingCompensation = Boolean(
    paymentStatus?.compensations?.some((c) => c.status === 'REQUIRED' || c.status === 'PROCESSING')
  );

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

  const openRazorpayHostedCheckout = async (order: PaymentOrderResponse) => {
    const loaded = await loadRazorpayCheckoutScript();
    if (!loaded || !window.Razorpay) {
      setError('Could not load Razorpay Checkout. Please check your internet connection and retry.');
      return;
    }

    const contactPhone = order.customerPhone || user?.phone || undefined;
    const normalizedContact = contactPhone
      ? contactPhone.replace(/\D/g, '').length === 10
        ? `+91${contactPhone.replace(/\D/g, '')}`
        : contactPhone
      : undefined;

    const rzp = new window.Razorpay({
      key: order.checkoutKey,
      amount: order.amountPaise,
      currency: order.currency,
      name: booking?.venueName || 'GrydFynd',
      description: `${booking?.groundName || 'Sports Slot'} · ${order.bookingReference}`,
      order_id: order.gatewayOrderId,
      prefill: {
        name: order.customerName || user?.fullName || undefined,
        email: order.customerEmail || user?.email || undefined,
        contact: normalizedContact,
      },
      theme: {
        color: '#16a34a',
      },
      handler: async (response: {
        razorpay_payment_id: string;
        razorpay_order_id: string;
        razorpay_signature: string;
      }) => {
        setIsVerifying(true);
        setError(null);
        setStatusNotice('Verifying payment with Razorpay...');
        const vRes = await verifyPayment({
          bookingId: order.bookingId,
          attemptId: order.attemptId,
          gatewayOrderId: response.razorpay_order_id,
          gatewayPaymentId: response.razorpay_payment_id,
          gatewaySignature: response.razorpay_signature,
        });
        if (vRes.ok && vRes.data) {
          setPaymentStatus(vRes.data);
          await loadAll();
          if (vRes.data.bookingStatus !== 'CONFIRMED') {
            setIsPolling(true);
            setStatusNotice('Payment received. Confirming booking status...');
          } else {
            setStatusNotice(null);
          }
        } else if (!vRes.ok) {
          setError(vRes.error ?? 'Payment verification failed');
          await loadAll();
        }
        setIsVerifying(false);
      },
      modal: {
        ondismiss: async () => {
          setStatusNotice('Payment window closed before completion. You can resume checkout before the timer expires.');
          await loadAll();
        },
      },
    });
    rzp.open();
  };

  const handlePayNow = async (forceNewAttempt = false) => {
    if (!booking) return;
    setError(null);
    setStatusNotice(null);

    const existingAttempt = paymentStatus?.latestAttempt;
    if (
      !forceNewAttempt &&
      existingAttempt &&
      existingAttempt.gatewayOrderId &&
      ['ORDER_CREATED', 'PENDING', 'AUTHORIZED'].includes(existingAttempt.status) &&
      booking.bookingStatus === 'PAYMENT_PENDING'
    ) {
      const resumed: PaymentOrderResponse = {
        attemptId: existingAttempt.attemptId,
        bookingId: booking.bookingId,
        bookingReference: booking.bookingReference,
        bookingStatus: booking.bookingStatus,
        paymentOutcome: paymentStatus.paymentOutcome,
        attemptStatus: existingAttempt.status,
        gatewayName: existingAttempt.gatewayName,
        simulated: !paymentStatus.checkoutKey,
        gatewayOrderId: existingAttempt.gatewayOrderId,
        checkoutKey: paymentStatus.checkoutKey || '',
        amountPaise: existingAttempt.amountPaise,
        currency: existingAttempt.currency,
        paymentDeadlineAt: paymentStatus.paymentDeadlineAt,
        reservationExpiresAt: paymentStatus.reservationExpiresAt,
        serverTime: paymentStatus.serverTime,
        customerName: user?.fullName || null,
        customerEmail: user?.email || null,
        customerPhone: user?.phone || null,
      };
      if (resumed.simulated || !resumed.checkoutKey) {
        setActivePayOrder(resumed);
      } else {
        await openRazorpayHostedCheckout(resumed);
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
    await loadAll();
    if (order.simulated || !order.checkoutKey) {
      setActivePayOrder(order);
    } else {
      await openRazorpayHostedCheckout(order);
    }
  };

  const handleCompleteSheetPayment = async () => {
    if (!activePayOrder) return;
    setIsVerifying(true);
    setError(null);
    setStatusNotice('Processing payment confirmation...');

    const capRes = await triggerSimulatedOutcome(
      activePayOrder.bookingId,
      activePayOrder.attemptId,
      'CAPTURED'
    );
    if (!capRes.ok || !capRes.data) {
      setError(!capRes.ok ? capRes.error : 'Could not authorize payment.');
      setIsVerifying(false);
      return;
    }

    const vRes = await verifyPayment({
      bookingId: activePayOrder.bookingId,
      attemptId: activePayOrder.attemptId,
      gatewayOrderId: capRes.data.gatewayOrderId,
      gatewayPaymentId: capRes.data.gatewayPaymentId,
      gatewaySignature: capRes.data.gatewaySignature,
    });
    if (vRes.ok && vRes.data) {
      setPaymentStatus(vRes.data);
      setActivePayOrder(null);
      setStatusNotice(null);
      await loadAll();
    } else if (!vRes.ok) {
      setError(vRes.error ?? 'Payment verification failed');
      await loadAll();
    }
    setIsVerifying(false);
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
      await loadAll();
    } else if (!res.ok) {
      setError(res.error ?? 'Cancellation failed');
    }
    setIsCancelling(false);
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
          <div className="mb-6">
            <button
              onClick={() => router.push('/bookings')}
              className="text-sm font-medium text-green-700 hover:underline"
            >
              ← Back to My Bookings
            </button>
            <h1 className="mt-2 text-2xl font-extrabold text-gray-900">Checkout</h1>
          </div>

          {isLoading ? (
            <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-500">
              Loading booking &amp; payment details...
            </div>
          ) : booking ? (
            <div className="space-y-5">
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
                    Payment Captured After Reservation Ended — Refund Queued
                  </h3>
                  <p className="text-xs text-amber-800">
                    Your payment was received by the gateway, but the reservation was{' '}
                    <strong>{booking.bookingStatus}</strong>. A refund has been queued automatically.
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
                          Status: <span className="font-mono font-semibold">{comp.status}</span>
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
                      Payment In Progress
                    </span>
                  </div>
                  {latestAttempt.failureReason && (
                    <p className="text-xs text-red-600">{latestAttempt.failureReason}</p>
                  )}
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => loadAll()}
                      className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                    >
                      Refresh Payment Status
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
                          Resume Razorpay Checkout
                        </button>
                      )}
                  </div>
                </div>
              )}

              {/* Gateway not yet configured message */}
              {(booking.bookingStatus === 'HELD' || booking.bookingStatus === 'PAYMENT_PENDING') &&
                !holdExpired &&
                gatewayDisabled && (
                  <div
                    data-testid="gateway-disabled-banner"
                    className="rounded-xl border border-amber-200 bg-amber-50 p-5 space-y-3"
                  >
                    <h3 className="text-sm font-bold text-amber-950">
                      Razorpay API Keys Required in Environment
                    </h3>
                    <p className="text-xs text-amber-900 leading-relaxed">
                      This booking is currently held (not yet paid or confirmed), so any linked Open Game will only go live after payment succeeds. Add your Razorpay Test Mode <code className="font-mono bg-amber-100 px-1 rounded">RAZORPAY_KEY_ID</code> and <code className="font-mono bg-amber-100 px-1 rounded">RAZORPAY_KEY_SECRET</code> with <code className="font-mono bg-amber-100 px-1 rounded">PAYMENT_GATEWAY_ENABLED=true</code> in <code className="font-mono bg-amber-100 px-1 rounded">.env</code> to complete checkout.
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

              {/* Active Razorpay Payment Actions + Integrated Open Game Option */}
              {canAttemptPayment && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3.5">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={hostOpenGame}
                        onChange={(e) => setHostOpenGame(e.target.checked)}
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                      />
                      <div>
                        <span className="text-sm font-bold text-slate-900 block">
                          Make this booking an Open Game (Invite Teammates)
                        </span>
                        <span className="text-xs text-slate-500">
                          Publish open spots right after payment is confirmed so other players can request to join and split court costs.
                        </span>
                      </div>
                    </label>

                    {hostOpenGame && (
                      <div className="pt-3 border-t border-slate-100 space-y-3 text-xs">
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">Match Title</label>
                          <input
                            type="text"
                            value={ogTitle}
                            onChange={(e) => setOgTitle(e.target.value)}
                            placeholder={`Open Match at ${booking.venueName}`}
                            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                          />
                        </div>
                        <div className="grid grid-cols-3 gap-2.5">
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Total Players</label>
                            <input
                              type="number"
                              min={2}
                              max={30}
                              value={ogTotalSpots}
                              onChange={(e) => setOgTotalSpots(Math.max(2, Number(e.target.value)))}
                              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Your Group</label>
                            <input
                              type="number"
                              min={1}
                              max={Math.max(1, ogTotalSpots - 1)}
                              value={ogHostGroupSize}
                              onChange={(e) => setOgHostGroupSize(Math.max(1, Number(e.target.value)))}
                              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Split / Player (₹)</label>
                            <input
                              type="number"
                              min={0}
                              value={ogCostInr}
                              onChange={(e) => setOgCostInr(e.target.value)}
                              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block font-semibold text-slate-700 mb-1">Skill Level</label>
                            <select
                              value={ogSkill}
                              onChange={(e) => setOgSkill(e.target.value as SkillLevel)}
                              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                            >
                              <option value="ALL_LEVELS">All Levels</option>
                              <option value="BEGINNER">Beginner</option>
                              <option value="INTERMEDIATE">Intermediate</option>
                              <option value="COMPETITIVE">Competitive</option>
                            </select>
                          </div>
                          <div className="flex flex-col justify-center gap-1.5 pt-2">
                            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={ogAutoApprove}
                                onChange={(e) => setOgAutoApprove(e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                              />
                              <span>Instant join (uncheck for host approval)</span>
                            </label>
                            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={ogSharePhone}
                                onChange={(e) => setOgSharePhone(e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-brand-600"
                              />
                              <span>Share phone with confirmed squad</span>
                            </label>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {latestAttempt?.status === 'FAILED' ? (
                    <button
                      type="button"
                      onClick={() => handlePayNow(true)}
                      disabled={isInitiating || isVerifying}
                      className="w-full rounded-xl bg-green-600 py-3 text-base font-bold text-white hover:bg-green-700 disabled:opacity-50 transition-colors"
                    >
                      {isInitiating
                        ? 'Connecting to Razorpay...'
                        : `Retry Payment with Razorpay — ${formatPaise(paymentStatus?.remainingPaise ?? booking.priceSnapshotPaise)}`}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handlePayNow(false)}
                      disabled={isInitiating || isVerifying}
                      className="w-full rounded-xl bg-green-600 py-3 text-base font-bold text-white hover:bg-green-700 disabled:opacity-50 transition-colors"
                    >
                      {isInitiating
                        ? 'Preparing Razorpay Order...'
                        : isVerifying
                          ? 'Verifying Payment...'
                          : `Pay Now — ${formatPaise(paymentStatus?.remainingPaise ?? booking.priceSnapshotPaise)}`}
                    </button>
                  )}

                  <p className="text-center text-[11px] text-gray-500">
                    Secured by Razorpay · Supports UPI QR, Cards, Netbanking &amp; Wallets
                  </p>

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
                        {paymentStatus.payments[0].paymentMethod}
                      </p>
                    )}
                    {paymentStatus && (paymentStatus.refundedPaise ?? 0) > 0 && (
                      <p className="text-xs text-blue-700 mt-1 font-semibold">
                        Refunded {formatPaise(paymentStatus.refundedPaise ?? 0)}
                      </p>
                    )}
                  </div>

                  {ogPublishing && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs font-medium text-blue-800">
                      Publishing your Open Game onto the community match board...
                    </div>
                  )}

                  {ogError && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
                      {ogError}{' '}
                      <Link href={`/bookings/${booking.bookingId}`} className="font-semibold underline">
                        Open from Booking Details →
                      </Link>
                    </div>
                  )}

                  {hostedGame ? (
                    <div className="rounded-2xl border border-brand-200 bg-brand-50/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-slate-900">Open Game Published ✓</p>
                        <p className="text-xs text-slate-600 mt-0.5">
                          {hostedGame.title} · {hostedGame.spotsAvailable} spots open · Confirmation sent to Notifications.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2 flex-shrink-0">
                        <Link
                          href={`/open-games?tab=my&hosted=${hostedGame.gameId}`}
                          className="rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700"
                        >
                          View in My Open Games →
                        </Link>
                        <Link
                          href={`/open-games/${hostedGame.gameId}`}
                          className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Manage Match
                        </Link>
                      </div>
                    </div>
                  ) : !ogPublishing && (
                    <Link
                      href={`/bookings/${booking.bookingId}`}
                      className="block w-full text-center rounded-xl border border-brand-200 bg-brand-50/50 py-2.5 text-xs font-semibold text-brand-700 hover:bg-brand-50"
                    >
                      Want teammates? Manage Booking or Host an Open Game →
                    </Link>
                  )}
                  {booking.cancellable && (
                    <button
                      type="button"
                      data-testid="open-cancel-modal-btn"
                      onClick={() => setShowCancel(true)}
                      disabled={isCancelling}
                      className="w-full rounded-xl border border-red-300 bg-white py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      Cancel Booking &amp; View Refund Preview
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
                      onClick={() => router.push(`/venues/${booking.venueId}`)}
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

      <CancellationDialog
        open={showCancel}
        bookingId={booking?.bookingId}
        onClose={() => setShowCancel(false)}
        onConfirm={handleCancel}
        isLoading={isCancelling}
      />

      {activePayOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="bg-slate-900 px-6 py-4 text-white flex items-center justify-between">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-emerald-300 font-semibold">
                  Razorpay Checkout
                </div>
                <div className="text-base font-bold mt-0.5">
                  {booking?.venueName || 'GrydFynd Booking'}
                </div>
                <div className="text-xs text-slate-300">
                  {booking?.groundName} · Ref {activePayOrder.bookingReference}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-300">Amount</div>
                <div className="text-lg font-extrabold">{formatPaise(activePayOrder.amountPaise)}</div>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Select Payment Method
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(['UPI', 'CARD', 'NETBANKING'] as const).map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setSelectedPayMethod(method)}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all ${
                        selectedPayMethod === method
                          ? 'border-brand-600 bg-brand-50 text-brand-800 ring-1 ring-brand-500'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {method === 'UPI' ? 'UPI / QR' : method === 'CARD' ? 'Card' : 'Netbanking'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 space-y-1">
                <div className="font-semibold text-slate-800">
                  {selectedPayMethod === 'UPI'
                    ? 'Pay via Google Pay, PhonePe, Paytm, or BHIM UPI'
                    : selectedPayMethod === 'CARD'
                    ? 'Visa, Mastercard, RuPay Debit & Credit Cards'
                    : 'All major Indian retail banks'}
                </div>
                <div>
                  Payer: {user?.fullName} ({user?.email})
                </div>
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={() => setActivePayOrder(null)}
                  className="flex-1 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isVerifying}
                  onClick={handleCompleteSheetPayment}
                  className="flex-[2] rounded-xl bg-brand-600 py-2.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
                >
                  {isVerifying
                    ? 'Confirming Payment...'
                    : `Pay ${formatPaise(activePayOrder.amountPaise)}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <ProtectedRoute allowedRoles={['CUSTOMER']}>
      <CheckoutContent />
    </ProtectedRoute>
  );
}
