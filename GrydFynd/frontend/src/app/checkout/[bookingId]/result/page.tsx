'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { BookingSummary } from '@/components/booking/BookingSummary';
import { BookingStatusBadge } from '@/components/booking/BookingStatusBadge';
import { BookingDocumentsPanel } from '@/components/booking/BookingDocumentsPanel';
import { fetchBookingDetail } from '@/lib/api/bookings';
import { fetchBookingPaymentStatus, verifyPayment } from '@/lib/api/payments';
import type { BookingResponse } from '@/types/booking';
import type { BookingPaymentStatusResponse } from '@/types/payment';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { formatPaymentMethod, formatVerificationType } from '@/lib/paymentLabels';

function formatPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function PaymentResultContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const bookingId = params.bookingId as string;
  const orderIdFromQuery = searchParams.get('order_id');

  const [booking, setBooking] = useState<BookingResponse | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<BookingPaymentStatusResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const verifiedOnceRef = useRef(false);
  const pollCountRef = useRef(0);
  const idemStorageKey = `gf_pay_idem_${bookingId}`;

  const verifyAndRefresh = useCallback(
    async (explicitOrderId?: string | null) => {
      if (!bookingId) return;
      setIsVerifying(true);
      setError(null);

      const [bRes, pRes] = await Promise.all([
        fetchBookingDetail(bookingId),
        fetchBookingPaymentStatus(bookingId),
      ]);

      if (bRes.ok && bRes.data) {
        setBooking(bRes.data);
      } else if (!bRes.ok) {
        setError(bRes.error ?? 'Failed to load booking details');
      }

      const currentStatus = pRes.ok ? pRes.data : null;
      if (currentStatus) {
        setPaymentStatus(currentStatus);
      }

      const targetOrderId =
        explicitOrderId || orderIdFromQuery || currentStatus?.latestAttempt?.gatewayOrderId || null;

      if (
        targetOrderId &&
        currentStatus &&
        currentStatus.bookingStatus !== 'CONFIRMED' &&
        currentStatus.bookingStatus !== 'CANCELLED' &&
        currentStatus.bookingStatus !== 'EXPIRED'
      ) {
        const vRes = await verifyPayment({
          bookingId,
          attemptId:
            currentStatus.latestAttempt?.gatewayOrderId === targetOrderId
              ? currentStatus.latestAttempt.attemptId
              : undefined,
          gatewayOrderId: targetOrderId,
        });
        if (vRes.ok && vRes.data) {
          setPaymentStatus(vRes.data);
          const refreshedBooking = await fetchBookingDetail(bookingId);
          if (refreshedBooking.ok && refreshedBooking.data) {
            setBooking(refreshedBooking.data);
          }
          if (
            vRes.data.bookingStatus === 'CONFIRMED' ||
            vRes.data.latestAttempt?.status === 'FAILED'
          ) {
            if (typeof window !== 'undefined') {
              window.sessionStorage.removeItem(idemStorageKey);
            }
          }
        } else if (!vRes.ok) {
          setError(vRes.error ?? 'Server-side payment verification failed');
        }
      } else if (currentStatus?.bookingStatus === 'CONFIRMED' && typeof window !== 'undefined') {
        window.sessionStorage.removeItem(idemStorageKey);
      }

      setIsVerifying(false);
      setIsLoading(false);
    },
    [bookingId, orderIdFromQuery, idemStorageKey]
  );

  useEffect(() => {
    if (verifiedOnceRef.current) return;
    verifiedOnceRef.current = true;
    verifyAndRefresh();
  }, [verifyAndRefresh]);

  const attemptStatus = paymentStatus?.latestAttempt?.status;
  const isPendingConfirmation =
    booking?.bookingStatus === 'PAYMENT_PENDING' &&
    (attemptStatus === 'ORDER_CREATED' ||
      attemptStatus === 'PENDING' ||
      attemptStatus === 'AUTHORIZED' ||
      attemptStatus === 'AMBIGUOUS');

  useEffect(() => {
    if (!isPendingConfirmation) return;
    if (pollCountRef.current >= 10) return;

    const timer = setTimeout(() => {
      pollCountRef.current += 1;
      verifyAndRefresh();
    }, 3000);
    return () => clearTimeout(timer);
  }, [isPendingConfirmation, paymentStatus?.latestAttempt?.updatedAt, verifyAndRefresh]);

  const isConfirmed = booking?.bookingStatus === 'CONFIRMED';
  const isFailed = attemptStatus === 'FAILED' && !isConfirmed;
  const isConflictCompensation =
    paymentStatus?.paymentOutcome === 'CONFLICT_REFUND_REQUIRED' ||
    Boolean(paymentStatus?.compensations && paymentStatus.compensations.length > 0);
  const isTerminalNonConfirmed =
    (booking?.bookingStatus === 'EXPIRED' || booking?.bookingStatus === 'CANCELLED') && !isConfirmed;

  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <Header />
      <main className="flex-1 py-8">
        <div className="mx-auto max-w-xl px-4 sm:px-6">
          <div className="mb-6">
            <button
              type="button"
              onClick={() => router.push(`/checkout/${bookingId}`)}
              className="text-sm text-green-700 hover:underline"
            >
              ← Back to Checkout
            </button>
            <h1 className="mt-2 text-2xl font-extrabold text-gray-900">Payment Result</h1>
          </div>

          {isLoading ? (
            <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-600">
              Verifying payment with Cashfree on server...
            </div>
          ) : booking ? (
            <div className="space-y-5">
              <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-white px-5 py-4 shadow-sm">
                <BookingStatusBadge status={booking.bookingStatus} />
                {(orderIdFromQuery || paymentStatus?.latestAttempt?.gatewayOrderId) && (
                  <span className="font-mono text-xs text-gray-500">
                    {orderIdFromQuery || paymentStatus?.latestAttempt?.gatewayOrderId}
                  </span>
                )}
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
                >
                  {error}
                </div>
              )}

              {isConfirmed && (
                <div
                  data-testid="payment-result-success"
                  className="rounded-xl border border-green-200 bg-green-50 p-5 text-center space-y-2"
                >
                  <p className="text-base font-bold text-green-800">Payment Verified & Booking Confirmed ✓</p>
                  <p className="text-xs text-green-700">
                    Reference: <span className="font-mono font-bold">{booking.bookingReference}</span>
                  </p>
                  {paymentStatus && paymentStatus.payments.length > 0 && (
                    <p className="text-xs text-green-700">
                      Paid {formatPaise(paymentStatus.paidPaise)} via{' '}
                      {formatPaymentMethod(paymentStatus.payments[0].paymentMethod)} (
                      {formatVerificationType(paymentStatus.payments[0].verificationType)})
                    </p>
                  )}
                </div>
              )}

              {!isConfirmed && isPendingConfirmation && (
                <div
                  data-testid="payment-result-pending"
                  className="rounded-xl border border-blue-200 bg-blue-50 p-5 space-y-3"
                >
                  <p className="text-sm font-bold text-blue-900">Payment Confirmation Pending</p>
                  <p className="text-xs text-blue-800">
                    We are waiting for final payment confirmation from Cashfree. Your slot hold remains
                    protected until the payment deadline.
                  </p>
                  <button
                    type="button"
                    disabled={isVerifying}
                    onClick={() => verifyAndRefresh()}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {isVerifying ? 'Checking Status...' : 'Refresh Payment Status'}
                  </button>
                </div>
              )}

              {isFailed && (
                <div
                  data-testid="payment-result-failed"
                  className="rounded-xl border border-red-200 bg-red-50 p-5 space-y-3"
                >
                  <p className="text-sm font-bold text-red-900">Payment Not Completed</p>
                  <p className="text-xs text-red-700">
                    {paymentStatus?.latestAttempt?.failureReason ||
                      'The payment was declined or cancelled before completion.'}
                  </p>
                  {!isTerminalNonConfirmed && (
                    <button
                      type="button"
                      onClick={() => router.push(`/checkout/${bookingId}`)}
                      className="rounded-lg bg-green-600 px-4 py-2 text-xs font-semibold text-white hover:bg-green-700"
                    >
                      Return to Checkout & Retry
                    </button>
                  )}
                </div>
              )}

              {isConflictCompensation && (
                <div
                  data-testid="payment-result-conflict"
                  className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-2"
                >
                  <p className="text-sm font-bold text-amber-900">
                    Payment Received After Hold Ended — Refund Queued
                  </p>
                  <p className="text-xs text-amber-800">
                    Your payment was received by Cashfree, but the booking status is{' '}
                    <strong>{booking.bookingStatus}</strong>. Automatic slot re-acquisition is disabled to
                    prevent double-booking, and a refund has been queued automatically.
                  </p>
                </div>
              )}

              {isTerminalNonConfirmed && !isConflictCompensation && (
                <div
                  data-testid="payment-result-terminal"
                  className="rounded-xl border border-gray-200 bg-white p-5 space-y-2"
                >
                  <p className="text-sm font-bold text-gray-900">
                    {booking.bookingStatus === 'EXPIRED'
                      ? 'Reservation Hold Expired'
                      : 'Booking Cancelled'}
                  </p>
                  <p className="text-xs text-gray-600">
                    {booking.bookingStatus === 'EXPIRED'
                      ? 'Your slot hold expired before payment completed. Please select another available slot.'
                      : 'This booking has been cancelled.'}
                  </p>
                </div>
              )}

              <BookingSummary booking={booking} />

              <BookingDocumentsPanel
                bookingId={booking.bookingId}
                refreshKey={`${booking.bookingStatus}:${paymentStatus?.paidPaise ?? 0}`}
              />

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => router.push(`/checkout/${bookingId}`)}
                  className="flex-1 rounded-xl border border-gray-300 bg-white py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  View Checkout Details
                </button>
                <button
                  type="button"
                  onClick={() => router.push('/bookings')}
                  className="flex-1 rounded-xl bg-green-600 py-2.5 text-sm font-semibold text-white hover:bg-green-700"
                >
                  My Bookings
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {error || 'Booking not found.'}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function PaymentResultPage() {
  return (
    <ProtectedRoute>
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-gray-50 text-sm text-gray-600">
            Loading payment result...
          </div>
        }
      >
        <PaymentResultContent />
      </Suspense>
    </ProtectedRoute>
  );
}
