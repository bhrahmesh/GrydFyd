'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { BookingSummary } from '@/components/booking/BookingSummary';
import { HoldCountdown } from '@/components/booking/HoldCountdown';
import { BookingStatusBadge } from '@/components/booking/BookingStatusBadge';
import { CancellationDialog, type CancellationConfirmPayload } from '@/components/booking/CancellationDialog';
import { RefundStatusTimeline } from '@/components/booking/RefundStatusTimeline';
import { BookingDocumentsPanel } from '@/components/booking/BookingDocumentsPanel';
import { fetchBookingDetail, cancelBooking } from '@/lib/api/bookings';
import { fetchBookingPaymentStatus } from '@/lib/api/payments';
import type { BookingResponse } from '@/types/booking';
import type { BookingPaymentStatusResponse } from '@/types/payment';
import { formatPaise } from '@/lib/calendar/timezone';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

function BookingDetailContent() {
  const params = useParams();
  const router = useRouter();
  const bookingId = params.bookingId as string;

  const [booking, setBooking] = useState<BookingResponse | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<BookingPaymentStatusResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isActing, setIsActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showCancel, setShowCancel] = useState(false);

  const load = useCallback(async () => {
    if (!bookingId) return;
    const [bRes, pRes] = await Promise.all([
      fetchBookingDetail(bookingId),
      fetchBookingPaymentStatus(bookingId),
    ]);
    if (bRes.ok && bRes.data) {
      setBooking(bRes.data);
    } else if (!bRes.ok) {
      setError(bRes.error ?? 'Failed to load booking');
    }
    if (pRes.ok && pRes.data) {
      setPaymentStatus(pRes.data);
    }
    setIsLoading(false);
  }, [bookingId]);

  useEffect(() => { load(); }, [load]);

  const handleCancel = async (reason: string, details?: CancellationConfirmPayload) => {
    if (!booking) return;
    setIsActing(true);
    setError(null);
    setShowCancel(false);
    const res = await cancelBooking(booking.bookingId, reason, {
      reasonCode: 'CUSTOMER_REQUESTED',
      expectedRefundPaise: details?.expectedRefundPaise,
      idempotencyKey: details?.idempotencyKey,
    });
    if (res.ok && res.data) {
      await load();
    } else if (!res.ok) {
      setError(res.error ?? 'Cancellation failed');
    }
    setIsActing(false);
  };

  return (
      <div className="flex min-h-screen flex-col bg-gray-50">
        <Header />
        <main className="flex-1 py-8">
          <div className="mx-auto max-w-xl px-4 sm:px-6">
            <PageBreadcrumb
              items={[
                { label: 'Find Venues', href: '/search' },
                { label: 'My Bookings', href: '/bookings' },
                { label: booking ? booking.bookingReference : 'Booking Detail' },
              ]}
              backHref="/bookings"
              backLabel="Back to My Bookings"
            />
            <div className="mb-6">
              <h1 className="text-2xl font-extrabold text-gray-900">Booking Detail</h1>
            </div>

            {isLoading ? (
              <div className="rounded-xl bg-gray-200 animate-pulse h-64" />
            ) : error ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
            ) : booking ? (
              <div className="space-y-5">
                <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-white px-5 py-4 shadow-sm">
                  <BookingStatusBadge status={booking.bookingStatus} />
                  {(booking.bookingStatus === 'HELD' || booking.bookingStatus === 'PAYMENT_PENDING') &&
                    booking.expiresAt &&
                    booking.serverTime && (
                      <HoldCountdown
                        expiresAt={booking.expiresAt}
                        serverTime={booking.serverTime}
                        onExpired={load}
                      />
                    )}
                </div>

                {booking.paymentOutcome === 'CONFLICT_REFUND_REQUIRED' && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs font-medium text-amber-900">
                    A late or conflicting payment was captured for this reservation. Automatic slot
                    re-acquisition is disabled and a refund requirement has been queued. Open Checkout
                    for full status details.
                  </div>
                )}

                <BookingSummary booking={booking} />

                {paymentStatus && (paymentStatus.paidPaise > 0 || (paymentStatus.refunds && paymentStatus.refunds.length > 0)) && (
                  <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-gray-600">Valid Paid</span>
                      <span className="font-semibold text-gray-900">{formatPaise(paymentStatus.paidPaise)}</span>
                    </div>
                    {(paymentStatus.refundedPaise ?? 0) > 0 && (
                      <div className="flex justify-between text-emerald-700 font-semibold">
                        <span>Refunded</span>
                        <span>{formatPaise(paymentStatus.refundedPaise ?? 0)}</span>
                      </div>
                    )}
                    {(paymentStatus.pendingRefundPaise ?? 0) > 0 && (
                      <div className="flex justify-between text-amber-700 font-semibold">
                        <span>Refund In Progress / Pending</span>
                        <span>{formatPaise(paymentStatus.pendingRefundPaise ?? 0)}</span>
                      </div>
                    )}
                  </div>
                )}

                {paymentStatus?.refunds && paymentStatus.refunds.length > 0 && (
                  <RefundStatusTimeline refunds={paymentStatus.refunds} />
                )}

                <BookingDocumentsPanel
                  bookingId={booking.bookingId}
                  refreshKey={`${booking.bookingStatus}:${paymentStatus?.paidPaise ?? 0}:${paymentStatus?.refunds?.length ?? 0}`}
                />

                {booking.cancellable && (
                  <button
                    onClick={() => setShowCancel(true)}
                    disabled={isActing}
                    className="w-full rounded-xl border border-red-300 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    Cancel Booking
                  </button>
                )}

                {booking.bookingStatus === 'CANCELLED' && booking.cancellationReason && (
                  <p className="text-xs text-gray-500">
                    Reason: {booking.cancellationReason}
                  </p>
                )}

                <button
                  onClick={() => router.push(`/checkout/${booking.bookingId}`)}
                  className="w-full rounded-xl bg-green-600 py-2.5 text-sm font-semibold text-white hover:bg-green-700"
                >
                  Open Checkout
                </button>
              </div>
            ) : null}
          </div>
        </main>
        <Footer />

        <CancellationDialog
          open={showCancel}
          bookingId={booking?.bookingId}
          onClose={() => setShowCancel(false)}
          onConfirm={handleCancel}
          isLoading={isActing}
        />
      </div>
  );
}

export default function BookingDetailPage() {
  return (
    <ProtectedRoute>
      <BookingDetailContent />
    </ProtectedRoute>
  );
}
