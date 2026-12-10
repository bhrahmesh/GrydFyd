'use client';

import React, { useEffect, useState, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import {
  fetchTenantRefundDetail,
  reconcileRefund,
  retryFailedRefund,
  settleOfflineRefund,
  recordOfflineRefund,
} from '@/lib/api/refunds';
import type { RefundDetailResponse, RefundReason } from '@/types/payment';
import { formatPaise } from '@/lib/calendar/timezone';

function RefundDetailInner() {
  const params = useParams();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const refundId = params.refundId as string;
  const tenantId = searchParams.get('tenantId') || user?.memberships?.[0]?.tenantId || '';

  const [detail, setDetail] = useState<RefundDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!tenantId || !refundId) {
      if (user) {
        setError('Missing facility tenant context for refund inspection.');
        setLoading(false);
      }
      return;
    }
    setLoading(true);
    const res = await fetchTenantRefundDetail(tenantId, refundId);
    if (res.ok && res.data) {
      setDetail(res.data);
    } else if (!res.ok) {
      setError(res.error ?? 'Failed to load refund details.');
    }
    setLoading(false);
  }, [tenantId, refundId, user]);

  useEffect(() => {
    load();
  }, [load]);

  const handleReconcile = async () => {
    if (!tenantId || !detail) return;
    setBusy(true);
    setError(null);
    const res = await reconcileRefund(tenantId, detail.refund.refundId);
    if (res.ok && res.data) {
      setNotice(`Reconciled refund ${res.data.refundReference}: ${res.data.refundStatus}`);
      await load();
    } else if (!res.ok) {
      setError(res.error ?? 'Reconcile failed');
    }
    setBusy(false);
  };

  const handleRetry = async () => {
    if (!tenantId || !detail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await retryFailedRefund(tenantId, detail.refund.refundId, {
      notes: 'Manual retry from Refund Detail Inspector',
      dispatchImmediately: true,
    });
    if (res.ok && res.data) {
      if (res.data.refundStatus === 'FAILED') {
        setError(
          `Retry ${res.data.refundReference} failed: ${res.data.failureReason || 'Gateway rejected — use Settle Offline Cash if paying manually.'}`
        );
      } else {
        setNotice(`Retry created as ${res.data.refundReference} (${res.data.refundStatus}).`);
      }
      await load();
    } else if (!res.ok) {
      setError(res.error ?? 'Retry failed');
    }
    setBusy(false);
  };

  const handleSettleOfflineDetail = async () => {
    if (!tenantId || !detail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const r = detail.refund;
    const res =
      r.verificationType === 'STAFF_RECORDED' && r.refundStatus === 'REQUESTED'
        ? await settleOfflineRefund(tenantId, r.refundId, {
            method: r.refundMethod === 'UPI_OFFLINE' ? 'UPI_OFFLINE' : 'CASH',
            notes: 'Settled from Refund Detail Inspector',
          })
        : r.bookingId && r.paymentRecordId
          ? await recordOfflineRefund(
              tenantId,
              {
                bookingId: r.bookingId,
                paymentRecordId: r.paymentRecordId,
                amountPaise: r.amountPaise,
                method: 'CASH',
                reason: r.refundReason as RefundReason,
                notes: `Manual offline Cash fallback for ${r.refundReference}`,
              },
              `detail-offline-${r.refundId}-${Date.now()}`
            )
          : { ok: false as const, error: 'Missing booking or payment record reference.' };
    if (res.ok && res.data) {
      setNotice(`Settled offline refund ${res.data.refundReference} (${res.data.refundStatus}).`);
      await load();
    } else if (!res.ok) {
      setError(res.error ?? 'Failed to settle offline refund');
    }
    setBusy(false);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <Link href="/owner/refunds" className="text-xs font-semibold text-brand-700 hover:underline">
          ← Back to Owner Refunds
        </Link>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</div>
      )}

      {loading && !detail ? (
        <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-xs text-gray-400">
          Loading refund details...
        </div>
      ) : detail ? (
        <>
          <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-sm space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-mono text-gray-500">{detail.refund.refundReference}</p>
                <h1 className="text-2xl font-bold text-gray-900 mt-0.5">
                  {formatPaise(detail.refund.amountPaise)} Refund
                </h1>
                <p className="text-xs text-gray-600 mt-1">
                  Booking <strong>{detail.refund.bookingReference}</strong> ({detail.bookingStatus}) ·{' '}
                  {detail.refund.venueName} {detail.refund.groundName ? `· ${detail.refund.groundName}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-bold text-gray-800">
                  {detail.refund.refundStatus}
                </span>
                {(detail.refund.refundStatus === 'REQUESTED' && detail.refund.verificationType === 'STAFF_RECORDED') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSettleOfflineDetail}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Record Payout (Cash)
                  </button>
                )}
                {(detail.refund.refundStatus === 'REQUESTED' && detail.refund.verificationType !== 'STAFF_RECORDED') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReconcile}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Process Refund
                  </button>
                )}
                {(detail.refund.refundStatus === 'PROCESSING' ||
                  detail.refund.refundStatus === 'RECONCILIATION_REQUIRED') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleReconcile}
                    className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    Reconcile with Gateway
                  </button>
                )}
                {detail.refund.refundStatus === 'FAILED' && detail.refund.verificationType !== 'STAFF_RECORDED' && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleRetry}
                      className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      Create Retry Refund
                    </button>
                    {detail.paymentRemainingRefundablePaise >= detail.refund.amountPaise && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleSettleOfflineDetail}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Settle Offline (Cash)
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-gray-100 text-xs">
              <div>
                <p className="text-gray-500">Method / Verification</p>
                <p className="font-semibold text-gray-900">
                  {detail.refund.refundMethod} ({detail.refund.verificationType})
                </p>
              </div>
              <div>
                <p className="text-gray-500">Gateway Refund ID</p>
                <p className="font-mono font-semibold text-gray-900">{detail.refund.gatewayRefundId || '-'}</p>
              </div>
              <div>
                <p className="text-gray-500">Valid Collected (Payment)</p>
                <p className="font-semibold text-gray-900">{formatPaise(detail.paymentValidCollectedPaise)}</p>
              </div>
              <div>
                <p className="text-gray-500">Remaining Refundable</p>
                <p className="font-semibold text-emerald-700">{formatPaise(detail.paymentRemainingRefundablePaise)}</p>
              </div>
            </div>
          </div>

          {/* Audit Timeline */}
          <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-sm space-y-3">
            <h2 className="text-sm font-bold text-gray-900">Immutable Refund Audit Timeline</h2>
            <div className="space-y-2">
              {detail.auditEvents.map((ev) => (
                <div key={ev.id} className="rounded-lg border border-gray-100 bg-gray-50 p-3 text-xs space-y-1">
                  <div className="flex justify-between font-semibold text-gray-900">
                    <span>
                      {ev.previousStatus ? `${ev.previousStatus} → ${ev.newStatus}` : `CREATED (${ev.newStatus})`}
                    </span>
                    <span>{new Date(ev.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-gray-600">{ev.reason}</p>
                  <p className="text-[11px] text-gray-400">
                    Actor: {ev.actorName || ev.actorType} · Correlation: {ev.correlationId || '-'}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {detail.paymentCorrections.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-sm space-y-3">
              <h2 className="text-sm font-bold text-gray-900">Payment Record Corrections</h2>
              <div className="space-y-2">
                {detail.paymentCorrections.map((pc) => (
                  <div key={pc.correctionId} className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
                    <div className="flex justify-between font-semibold text-amber-900">
                      <span>{pc.correctionType}</span>
                      <span>-{formatPaise(pc.correctionDeltaPaise)}</span>
                    </div>
                    <p className="text-amber-800 mt-0.5">{pc.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

export default function RefundDetailPage() {
  return (
    <ProtectedRoute allowedRoles={['VENUE_OWNER', 'VENUE_MANAGER', 'FINANCE_MANAGER', 'PLATFORM_ADMIN']}>
      <div className="min-h-screen flex flex-col bg-gray-50">
        <Header />
        <main className="flex-grow">
          <Suspense fallback={<div className="p-8 text-center text-xs text-gray-400">Loading...</div>}>
            <RefundDetailInner />
          </Suspense>
        </main>
        <Footer />
      </div>
    </ProtectedRoute>
  );
}
