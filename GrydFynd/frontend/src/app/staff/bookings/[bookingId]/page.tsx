'use client';

import React, { Suspense, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { BookingReceipt } from '@/components/pos/BookingReceipt';
import { RefundStatusTimeline } from '@/components/booking/RefundStatusTimeline';
import { formatPaymentMethod, formatVerificationType } from '@/lib/paymentLabels';
import {
  cancelPosBooking,
  fetchPosBookingDetail,
  previewPosCancellation,
  recordOfflinePayment,
} from '@/lib/api/pos';
import {
  createGatewayRefund,
  fetchBookingCorrections,
  fetchBookingRefunds,
  recordOfflineRefund,
  recordPaymentCorrection,
} from '@/lib/api/refunds';
import type { AssistedBookingResponse, OfflinePaymentMethod } from '@/types/pos';
import type {
  CancellationPreviewResponse,
  CancellationReasonCode,
  PaymentCorrectionItem,
  PaymentCorrectionType,
  RefundItem,
} from '@/types/payment';
import { formatPaise } from '@/lib/calendar/timezone';

function newPayKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `pay-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function StaffBookingDetailInner() {
  const params = useParams();
  const searchParams = useSearchParams();
  const { user } = useAuth();

  const bookingId = String(params?.bookingId || '');
  const memberships = useMemo(() => user?.memberships || [], [user?.memberships]);
  const queryTenantId = searchParams.get('tenantId') || memberships[0]?.tenantId || '';

  const [booking, setBooking] = useState<AssistedBookingResponse | null>(null);
  const [refunds, setRefunds] = useState<RefundItem[]>([]);
  const [corrections, setCorrections] = useState<PaymentCorrectionItem[]>([]);
  const [cancelPreview, setCancelPreview] = useState<CancellationPreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [method, setMethod] = useState<OfflinePaymentMethod>('CASH');
  const [amountRupees, setAmountRupees] = useState('');
  const [upiRef, setUpiRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paying, setPaying] = useState(false);

  const [cancelReasonCode, setCancelReasonCode] = useState<CancellationReasonCode>('VENUE_REQUESTED');
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Payment Correction Modal State
  const [correctingPaymentId, setCorrectingPaymentId] = useState<string | null>(null);
  const [correctionType, setCorrectionType] = useState<PaymentCorrectionType>('AMOUNT_ADJUSTMENT_DOWN');
  const [correctionRupees, setCorrectionRupees] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [submittingCorrection, setSubmittingCorrection] = useState(false);

  // Issue Refund Modal State
  const [refundingPaymentId, setRefundingPaymentId] = useState<string | null>(null);
  const [refundIsGateway, setRefundIsGateway] = useState(false);
  const [refundRupees, setRefundRupees] = useState('');
  const [refundOfflineMethod, setRefundOfflineMethod] = useState<'CASH' | 'UPI_OFFLINE'>('CASH');
  const [refundRef, setRefundRef] = useState('');
  const [refundNotes, setRefundNotes] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);

  const payIdempotencyRef = useRef<string>(newPayKey());

  const membership = useMemo(
    () => memberships.find((m) => m.tenantId === (booking?.tenantId || queryTenantId)),
    [memberships, booking?.tenantId, queryTenantId]
  );
  const isFinanceOrOwner = Boolean(
    user?.globalRoles?.includes('PLATFORM_ADMIN') ||
      membership?.role === 'VENUE_OWNER' ||
      membership?.role === 'FINANCE_MANAGER'
  );
  const canExecuteRefund = Boolean(
    isFinanceOrOwner || membership?.role === 'VENUE_MANAGER'
  );

  const loadDetail = useCallback(async () => {
    if (!queryTenantId || !bookingId) {
      if (user) {
        setError('Missing facility tenant context for booking inspection.');
        setLoading(false);
      }
      return;
    }
    setLoading(true);
    setError(null);
    const res = await fetchPosBookingDetail(queryTenantId, bookingId);
    if (res.ok) {
      setBooking(res.data);
      if (res.data.outstandingPaise > 0) {
        setAmountRupees(String(res.data.outstandingPaise / 100));
      }
      const [rfRes, corrRes] = await Promise.all([
        fetchBookingRefunds(bookingId),
        canExecuteRefund
          ? fetchBookingCorrections(res.data.tenantId, bookingId)
          : Promise.resolve({ ok: true, status: 200, data: [] as PaymentCorrectionItem[] }),
      ]);
      if (rfRes.ok && rfRes.data) setRefunds(rfRes.data);
      if (corrRes.ok && corrRes.data) setCorrections(corrRes.data);
    } else {
      setError(res.error || 'Failed to load booking detail.');
    }
    setLoading(false);
  }, [queryTenantId, bookingId, canExecuteRefund, user]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (!booking || !booking.cancellable || !canExecuteRefund) {
      setCancelPreview(null);
      return;
    }
    previewPosCancellation(booking.tenantId, booking.bookingId, cancelReasonCode).then((res) => {
      if (res.ok && res.data) {
        setCancelPreview(res.data);
      }
    });
  }, [booking, cancelReasonCode, canExecuteRefund]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking) return;
    setError(null);
    setPaying(true);

    const amountPaise = Math.round(Number(amountRupees || 0) * 100);
    const res = await recordOfflinePayment(
      booking.tenantId,
      booking.bookingId,
      {
        method,
        amountPaise,
        currency: 'INR',
        externalTransactionRef: method === 'UPI_OFFLINE' ? upiRef || null : null,
        notes: payNotes || null,
      },
      payIdempotencyRef.current
    );
    setPaying(false);

    if (res.ok) {
      setBooking(res.data);
      setUpiRef('');
      setPayNotes('');
      setAmountRupees(res.data.outstandingPaise > 0 ? String(res.data.outstandingPaise / 100) : '');
      payIdempotencyRef.current = newPayKey();
    } else {
      setError(res.error || 'Failed to record offline payment.');
    }
  };

  const handleCancel = async () => {
    if (!booking) return;
    setError(null);
    setNotice(null);
    setCancelling(true);
    const res = await cancelPosBooking(booking.tenantId, booking.bookingId, {
      reason: cancelReason || cancelReasonCode,
      reasonCode: cancelReasonCode,
      expectedRefundPaise: cancelPreview ? cancelPreview.expectedRefundPaise : undefined,
      idempotencyKey: `pos-cxl-${Date.now()}`,
    });
    setCancelling(false);
    if (res.ok) {
      setNotice('Booking cancelled cleanly and policy refund obligations created.');
      await loadDetail();
    } else {
      setError(res.error || 'Failed to cancel booking.');
    }
  };

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking || !correctingPaymentId) return;
    setSubmittingCorrection(true);
    setError(null);
    const res = await recordPaymentCorrection(
      booking.tenantId,
      correctingPaymentId,
      {
        correctionType,
        correctionDeltaPaise: Math.round(Number(correctionRupees || 0) * 100),
        reason: correctionReason.trim(),
      },
      `corr-${Date.now()}`
    );
    setSubmittingCorrection(false);
    if (res.ok) {
      setCorrectingPaymentId(null);
      setCorrectionRupees('');
      setCorrectionReason('');
      setNotice('Immutable payment correction recorded.');
      await loadDetail();
    } else if (!res.ok) {
      setError(res.error ?? 'Failed to record payment correction.');
    }
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!booking || !refundingPaymentId) return;
    setSubmittingRefund(true);
    setError(null);
    const amountPaise = Math.round(Number(refundRupees || 0) * 100);
    const key = `rfnd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const res = refundIsGateway
      ? await createGatewayRefund(
          booking.tenantId,
          {
            bookingId: booking.bookingId,
            paymentRecordId: refundingPaymentId,
            amountPaise,
            reason: 'APPROVED_PARTIAL_REFUND',
            notes: refundNotes.trim() || undefined,
            dispatchImmediately: true,
          },
          key
        )
      : await recordOfflineRefund(
          booking.tenantId,
          {
            bookingId: booking.bookingId,
            paymentRecordId: refundingPaymentId,
            amountPaise,
            method: refundOfflineMethod,
            reason: 'APPROVED_PARTIAL_REFUND',
            externalTransactionRef: refundRef.trim() || undefined,
            notes: refundNotes.trim() || undefined,
          },
          key
        );
    setSubmittingRefund(false);
    if (res.ok && res.data) {
      setRefundingPaymentId(null);
      setRefundRupees('');
      setRefundRef('');
      setRefundNotes('');
      setNotice(`Refund ${res.data.refundReference} (${res.data.refundStatus}) created.`);
      await loadDetail();
    } else if (!res.ok) {
      setError(res.error ?? 'Failed to issue refund.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between print:hidden">
        <Link href="/staff/bookings" className="text-xs font-semibold text-brand-700 hover:underline">
          ← Back to Booking History
        </Link>
        <div className="flex items-center gap-4">
          {canExecuteRefund && (
            <Link href="/owner/refunds" className="text-xs font-semibold text-emerald-700 hover:underline">
              Owner Refunds Console
            </Link>
          )}
          <Link href="/staff/pos" className="text-xs font-semibold text-gray-700 hover:underline">
            POS Terminal
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {loading && !booking ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-xs text-gray-400">
          Loading booking details...
        </div>
      ) : booking ? (
        <>
          <BookingReceipt booking={booking} />

          {/* Payment Actions: Offline Refund & Correction Controls */}
          {canExecuteRefund && (booking.payments?.length ?? 0) > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-xs space-y-3 print:hidden">
              <h3 className="text-sm font-bold text-gray-900">
                Payment Adjustments & Refunds (Role-Controlled)
              </h3>
              <div className="space-y-2">
                {(booking.payments ?? []).map((p) => {
                  const isGateway = p.verificationType !== 'STAFF_RECORDED';
                  return (
                    <div
                      key={p.paymentId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-gray-900">{formatPaise(p.amountPaise)}</span> via{' '}
                        <strong>{formatPaymentMethod(p.paymentMethod)}</strong>{' '}
                        <span className="text-gray-500">({formatVerificationType(p.verificationType)})</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {(!isGateway || isFinanceOrOwner) && (
                          <button
                            type="button"
                            onClick={() => {
                              setRefundingPaymentId(p.paymentId);
                              setRefundIsGateway(isGateway);
                              setRefundRupees(String(p.amountPaise / 100));
                              setRefundOfflineMethod(p.paymentMethod === 'UPI_OFFLINE' ? 'UPI_OFFLINE' : 'CASH');
                            }}
                            className="rounded border border-blue-300 bg-blue-50 px-2.5 py-1 font-semibold text-blue-800 hover:bg-blue-100"
                          >
                            {isGateway ? 'Issue Gateway Refund' : 'Record Offline Refund'}
                          </button>
                        )}
                        {!isGateway && isFinanceOrOwner && (
                          <button
                            type="button"
                            onClick={() => {
                              setCorrectingPaymentId(p.paymentId);
                              setCorrectionRupees(String(p.amountPaise / 100));
                            }}
                            className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 hover:bg-amber-100"
                          >
                            Correct Offline Entry
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {corrections.length > 0 && (
            <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-4 space-y-2 text-xs print:hidden">
              <h3 className="font-bold text-amber-900">Recorded Payment Corrections</h3>
              {corrections.map((c) => (
                <div key={c.correctionId} className="flex justify-between text-amber-900">
                  <span>
                    {c.correctionType}: {c.reason} ({c.correctedByUserName || 'Staff'})
                  </span>
                  <span className="font-bold">-{formatPaise(c.correctionDeltaPaise)}</span>
                </div>
              ))}
            </div>
          )}

          {refunds.length > 0 && (
            <div className="print:hidden">
              <RefundStatusTimeline refunds={refunds} title="Booking Refunds & Statuses" />
            </div>
          )}

          {booking.canRecordPayment && booking.outstandingPaise > 0 && (
            <form
              onSubmit={handleRecordPayment}
              className="bg-white rounded-xl border border-gray-200 p-5 shadow-xs space-y-3 print:hidden"
            >
              <h3 className="text-sm font-bold text-gray-900">
                Record Offline Payment (Remaining Balance: {formatPaise(booking.outstandingPaise)})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-gray-600 mb-1">Method</label>
                  <select
                    value={method}
                    onChange={(e) => {
                      setMethod(e.target.value as OfflinePaymentMethod);
                      payIdempotencyRef.current = newPayKey();
                    }}
                    className="w-full rounded-lg border border-gray-300 px-2.5 py-2"
                  >
                    <option value="CASH">Cash (Staff Recorded)</option>
                    <option value="UPI_OFFLINE">Offline UPI (External)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-600 mb-1">Amount (₹)</label>
                  <input
                    type="number"
                    min="1"
                    max={booking.outstandingPaise / 100}
                    step="1"
                    required
                    value={amountRupees}
                    onChange={(e) => {
                      setAmountRupees(e.target.value);
                      payIdempotencyRef.current = newPayKey();
                    }}
                    className="w-full rounded-lg border border-gray-300 px-2.5 py-2"
                  />
                </div>
                {method === 'UPI_OFFLINE' && (
                  <div>
                    <label className="block font-semibold text-gray-600 mb-1">UPI Reference</label>
                    <input
                      type="text"
                      value={upiRef}
                      onChange={(e) => setUpiRef(e.target.value)}
                      placeholder="UTR / Txn Ref"
                      className="w-full rounded-lg border border-gray-300 px-2.5 py-2"
                    />
                  </div>
                )}
                <div>
                  <label className="block font-semibold text-gray-600 mb-1">Notes</label>
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Balance payment note"
                    className="w-full rounded-lg border border-gray-300 px-2.5 py-2"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={paying}
                className="px-4 py-2 rounded-lg bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {paying ? 'Recording...' : 'Record Offline Payment'}
              </button>
            </form>
          )}

          {booking.cancellable && (
            <div className="bg-white rounded-xl border border-red-200 p-5 space-y-3 print:hidden">
              <h3 className="text-sm font-bold text-red-900">
                Cancel Reservation (Policy-Governed Slot Release)
              </h3>
              {cancelPreview && (
                <div className="rounded-lg border border-red-100 bg-red-50/40 p-3 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span>Collected Valid Total:</span>
                    <strong>{formatPaise(cancelPreview.validCollectedPaise)}</strong>
                  </div>
                  <div className="flex justify-between text-emerald-800 font-bold">
                    <span>Policy Refund ({Math.round(cancelPreview.matchedRefundBps / 100)}%):</span>
                    <span>{formatPaise(cancelPreview.expectedRefundPaise)}</span>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {canExecuteRefund && (
                  <select
                    value={cancelReasonCode}
                    onChange={(e) => setCancelReasonCode(e.target.value as CancellationReasonCode)}
                    className="rounded-lg border border-gray-300 px-2.5 py-2 text-xs bg-white"
                  >
                    <option value="VENUE_REQUESTED">VENUE_REQUESTED (100%)</option>
                    <option value="MAINTENANCE_RELATED">MAINTENANCE_RELATED (100%)</option>
                    <option value="OPERATIONAL_CLOSURE">OPERATIONAL_CLOSURE (100%)</option>
                    <option value="CUSTOMER_REQUESTED">CUSTOMER_REQUESTED (Policy Tier)</option>
                  </select>
                )}
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Cancellation reason"
                  className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={cancelling}
                  onClick={handleCancel}
                  className="px-4 py-2 rounded-lg bg-red-600 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {cancelling ? 'Cancelling...' : 'Cancel Reservation'}
                </button>
              </div>
            </div>
          )}
        </>
      ) : null}

      {/* Payment Correction Modal */}
      {correctingPaymentId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCorrectionSubmit}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs"
          >
            <h3 className="text-base font-bold text-gray-900">Record Immutable Payment Correction</h3>
            <div>
              <label className="block font-semibold text-gray-700 mb-1">Correction Type</label>
              <select
                value={correctionType}
                onChange={(e) => setCorrectionType(e.target.value as PaymentCorrectionType)}
                className="w-full rounded-lg border border-gray-300 px-2.5 py-2 bg-white"
              >
                <option value="AMOUNT_ADJUSTMENT_DOWN">AMOUNT_ADJUSTMENT_DOWN</option>
                <option value="ERRONEOUS_OVERSTATEMENT">ERRONEOUS_OVERSTATEMENT</option>
                <option value="VOID_FULL_ENTRY">VOID_FULL_ENTRY</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-gray-700 mb-1">Correction Reduction (₹)</label>
              <input
                type="number"
                required
                min="1"
                step="1"
                value={correctionRupees}
                onChange={(e) => setCorrectionRupees(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-2.5 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 mb-1">Mandatory Audit Reason *</label>
              <textarea
                required
                rows={2}
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="Duplicate cash entry correction..."
                className="w-full rounded-lg border border-gray-300 px-2.5 py-2 resize-none"
              />
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCorrectingPaymentId(null)}
                className="flex-1 rounded-lg border border-gray-300 py-2 font-semibold text-gray-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingCorrection}
                className="flex-1 rounded-lg bg-amber-600 py-2 font-semibold text-white hover:bg-amber-700"
              >
                Save Correction
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Refund Issue Modal */}
      {refundingPaymentId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleRefundSubmit}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs"
          >
            <h3 className="text-base font-bold text-gray-900">
              {refundIsGateway ? 'Issue Gateway Refund' : 'Record Offline Refund'}
            </h3>
            {!refundIsGateway && (
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Offline Method</label>
                <select
                  value={refundOfflineMethod}
                  onChange={(e) => setRefundOfflineMethod(e.target.value as 'CASH' | 'UPI_OFFLINE')}
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-2 bg-white"
                >
                  <option value="CASH">CASH</option>
                  <option value="UPI_OFFLINE">UPI_OFFLINE</option>
                </select>
              </div>
            )}
            <div>
              <label className="block font-semibold text-gray-700 mb-1">Refund Amount (₹)</label>
              <input
                type="number"
                required
                min="1"
                step="1"
                value={refundRupees}
                onChange={(e) => setRefundRupees(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-2.5 py-2"
              />
            </div>
            {!refundIsGateway && (
              <div>
                <label className="block font-semibold text-gray-700 mb-1">
                  External Reference {refundOfflineMethod === 'UPI_OFFLINE' ? '*' : '(optional)'}
                </label>
                <input
                  type="text"
                  required={refundOfflineMethod === 'UPI_OFFLINE'}
                  value={refundRef}
                  onChange={(e) => setRefundRef(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-2"
                />
              </div>
            )}
            <div>
              <label className="block font-semibold text-gray-700 mb-1">Notes</label>
              <input
                type="text"
                value={refundNotes}
                onChange={(e) => setRefundNotes(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-2.5 py-2"
              />
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRefundingPaymentId(null)}
                className="flex-1 rounded-lg border border-gray-300 py-2 font-semibold text-gray-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingRefund}
                className="flex-1 rounded-lg bg-blue-600 py-2 font-semibold text-white hover:bg-blue-700"
              >
                {submittingRefund ? 'Processing...' : 'Confirm Refund'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function StaffBookingDetailPage() {
  return (
    <ProtectedRoute allowedRoles={['GROUND_STAFF', 'VENUE_MANAGER', 'VENUE_OWNER', 'FINANCE_MANAGER', 'PLATFORM_ADMIN']}>
      <div className="min-h-screen flex flex-col bg-gray-50">
        <Header />
        <main className="flex-grow max-w-4xl w-full mx-auto px-4 py-6">
          <Suspense fallback={<div className="text-xs text-gray-400 p-6">Loading...</div>}>
            <StaffBookingDetailInner />
          </Suspense>
        </main>
        <Footer />
      </div>
    </ProtectedRoute>
  );
}
