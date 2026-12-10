'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import {
  fetchTenantRefunds,
  fetchTenantCancellationPolicy,
  updateTenantCancellationPolicy,
  retryFailedRefund,
  reconcileRefund,
  settleOfflineRefund,
  recordOfflineRefund,
} from '@/lib/api/refunds';
import type {
  CancellationPolicyConfig,
  RefundItem,
  RefundReason,
  RefundStatus,
} from '@/types/payment';
import type { TenantMembership } from '@/types/auth';
import { formatPaise } from '@/lib/calendar/timezone';
import { formatStatusLabel } from '@/lib/formatLabels';
import { StatusPill } from '@/components/ui/StatusPill';

const STATUS_FILTERS: (RefundStatus | '')[] = [
  '',
  'REQUESTED',
  'PROCESSING',
  'PROCESSED',
  'RECONCILIATION_REQUIRED',
  'FAILED',
];

function OwnerRefundsContent() {
  const { user } = useAuth();
  const memberships: TenantMembership[] = useMemo(
    () =>
      (user?.memberships || []).filter((m) =>
        ['VENUE_OWNER', 'VENUE_MANAGER', 'FINANCE_MANAGER'].includes(m.role)
      ),
    [user?.memberships]
  );

  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<RefundStatus | ''>('');
  const [methodFilter, setMethodFilter] = useState<string>('');
  const [refunds, setRefunds] = useState<RefundItem[]>([]);
  const [totalElements, setTotalElements] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Settle offline modal state ('settle_pending' for REQUESTED STAFF_RECORDED, 'fallback_new' for FAILED gateway fallback)
  const [settlingRefund, setSettlingRefund] = useState<RefundItem | null>(null);
  const [settleMode, setSettleMode] = useState<'settle_pending' | 'fallback_new'>('settle_pending');
  const [settleMethod, setSettleMethod] = useState<'CASH' | 'UPI_OFFLINE'>('CASH');
  const [settleRef, setSettleRef] = useState('');
  const [settleNotes, setSettleNotes] = useState('');

  // Cancellation Policy modal/panel state
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [policy, setPolicy] = useState<CancellationPolicyConfig | null>(null);
  const [loadingPolicy, setLoadingPolicy] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);

  useEffect(() => {
    if (memberships.length > 0 && !selectedTenantId) {
      setSelectedTenantId(memberships[0].tenantId);
    } else if (user && memberships.length === 0) {
      setLoading(false);
    }
  }, [user, memberships, selectedTenantId]);

  const loadRefunds = useCallback(async () => {
    if (!selectedTenantId) {
      if (user && memberships.length === 0) {
        setLoading(false);
      }
      return;
    }
    setLoading(true);
    setError(null);
    const res = await fetchTenantRefunds(selectedTenantId, {
      status: statusFilter || undefined,
      method: methodFilter || undefined,
      page: 0,
      size: 50,
    });
    if (res.ok && res.data) {
      setRefunds(res.data.content);
      setTotalElements(res.data.totalElements);
    } else if (!res.ok) {
      setError(res.error ?? 'Failed to fetch refunds.');
    }
    setLoading(false);
  }, [selectedTenantId, statusFilter, methodFilter, user, memberships.length]);

  const loadPolicy = useCallback(async () => {
    if (!selectedTenantId) return;
    setLoadingPolicy(true);
    const res = await fetchTenantCancellationPolicy(selectedTenantId);
    if (res.ok && res.data) {
      setPolicy(res.data);
    }
    setLoadingPolicy(false);
  }, [selectedTenantId]);

  useEffect(() => {
    loadRefunds();
  }, [loadRefunds]);

  useEffect(() => {
    loadPolicy();
  }, [loadPolicy]);

  const openPolicyEditor = async () => {
    if (!selectedTenantId) return;
    setShowPolicyModal(true);
    const res = await fetchTenantCancellationPolicy(selectedTenantId);
    if (res.ok && res.data) {
      setPolicy(res.data);
    } else if (!res.ok) {
      setError(res.error ?? 'Failed to load cancellation policy.');
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policy || !selectedTenantId) return;
    if (Number(policy.tier1MinHours) <= Number(policy.tier2MinHours)) {
      setError('Tier 1 minimum hours must be strictly greater than Tier 2 minimum hours.');
      return;
    }
    if (
      Number(policy.tier1RefundBps) < Number(policy.tier2RefundBps) ||
      Number(policy.tier2RefundBps) < Number(policy.tier3RefundBps)
    ) {
      setError('Refund percentages must decrease across tiers (Tier 1 ≥ Tier 2 ≥ Tier 3).');
      return;
    }
    setSavingPolicy(true);
    setError(null);
    const res = await updateTenantCancellationPolicy(selectedTenantId, {
      policyName: policy.policyName,
      tier1MinHours: Number(policy.tier1MinHours),
      tier1RefundBps: Number(policy.tier1RefundBps),
      tier2MinHours: Number(policy.tier2MinHours),
      tier2RefundBps: Number(policy.tier2RefundBps),
      tier3RefundBps: Number(policy.tier3RefundBps),
      venueForcedRefundBps: Number(policy.venueForcedRefundBps),
      calculationBasis: policy.calculationBasis,
      allocationStrategy: policy.allocationStrategy,
    });
    setSavingPolicy(false);
    if (res.ok && res.data) {
      setPolicy(res.data);
      setActionMsg(`Saved cancellation policy v${res.data.version}.`);
      setShowPolicyModal(false);
    } else if (!res.ok) {
      setError(res.error ?? 'Failed to update cancellation policy.');
    }
  };

  const handleReconcile = async (refundId: string) => {
    setBusyId(refundId);
    setActionMsg(null);
    setError(null);
    const res = await reconcileRefund(selectedTenantId, refundId);
    if (res.ok && res.data) {
      if (res.data.refundStatus === 'FAILED') {
        setError(
          `Refund ${res.data.refundReference} could not be processed by gateway: ${res.data.failureReason || 'Gateway rejected'}`
        );
      } else {
        setActionMsg(`Processed / reconciled ${res.data.refundReference}: status is now ${res.data.refundStatus}.`);
      }
      await loadRefunds();
    } else if (!res.ok) {
      setError(res.error ?? 'Refund dispatch / reconcile failed');
    }
    setBusyId(null);
  };

  const handleRetry = async (refundId: string) => {
    setBusyId(refundId);
    setActionMsg(null);
    setError(null);
    const res = await retryFailedRefund(selectedTenantId, refundId, {
      notes: 'Retry initiated from Owner Refunds Console',
      dispatchImmediately: true,
    });
    if (res.ok && res.data) {
      if (res.data.refundStatus === 'FAILED') {
        setError(
          `Created retry refund ${res.data.refundReference} (FAILED): ${res.data.failureReason || 'Gateway rejected — use Settle Offline if paying manually.'}`
        );
      } else {
        setActionMsg(`Created retry refund ${res.data.refundReference} (${res.data.refundStatus}).`);
      }
      await loadRefunds();
    } else if (!res.ok) {
      setError(res.error ?? 'Retry failed');
    }
    setBusyId(null);
  };

  const handleSettleOffline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingRefund) return;
    setBusyId(settlingRefund.refundId);
    setError(null);
    setActionMsg(null);

    const res =
      settleMode === 'fallback_new' && settlingRefund.bookingId && settlingRefund.paymentRecordId
        ? await recordOfflineRefund(
            selectedTenantId,
            {
              bookingId: settlingRefund.bookingId,
              paymentRecordId: settlingRefund.paymentRecordId,
              amountPaise: settlingRefund.amountPaise,
              method: settleMethod,
              reason: settlingRefund.refundReason as RefundReason,
              externalTransactionRef: settleRef.trim() || undefined,
              notes:
                settleNotes.trim() ||
                `Manual offline settlement for failed refund ${settlingRefund.refundReference}`,
            },
            `offline-fallback-${settlingRefund.refundId}-${Date.now()}`
          )
        : await settleOfflineRefund(selectedTenantId, settlingRefund.refundId, {
            method: settleMethod,
            externalTransactionRef: settleRef.trim() || undefined,
            notes: settleNotes.trim() || undefined,
          });

    setBusyId(null);
    if (res.ok && res.data) {
      setActionMsg(`Settled offline refund ${res.data.refundReference} (${res.data.refundStatus}).`);
      setSettlingRefund(null);
      setSettleRef('');
      setSettleNotes('');
      await loadRefunds();
    } else if (!res.ok) {
      setError(res.error ?? 'Failed to settle offline refund');
    }
  };

  const activeMembership = memberships.find((m) => m.tenantId === selectedTenantId);
  const canEditPolicy =
    activeMembership?.role === 'VENUE_OWNER' || Boolean(user?.globalRoles?.includes('PLATFORM_ADMIN'));
  const isAdminOrFinance =
    user?.globalRoles?.includes('PLATFORM_ADMIN') ||
    user?.globalRoles?.includes('FINANCE_MANAGER');

  // Track payments already settled/in-flight so duplicate retry/offline buttons aren't offered on superseded FAILED rows
  const activeOrSettledPaymentIds = useMemo(
    () =>
      new Set(
        refunds
          .filter(
            (r) =>
              r.paymentRecordId &&
              ['PROCESSED', 'PROCESSING', 'REQUESTED', 'RECONCILIATION_REQUIRED'].includes(r.refundStatus)
          )
          .map((r) => r.paymentRecordId as string)
      ),
    [refunds]
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Header />
      <main className="flex-grow max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <div className="mb-1.5 flex items-center gap-2 text-xs text-gray-500">
              <Link href="/owner/dashboard" className="text-brand-600 hover:underline font-medium">
                ← Back to Owner Dashboard
              </Link>
              <span>/</span>
              <span className="font-semibold text-gray-800">Refunds &amp; Policies</span>
            </div>
            <h1 className="text-2xl font-bold text-gray-900">Owner Refund Console</h1>
            <p className="text-xs text-gray-500">
              Review customer cancellations, gateway refund dispatches, offline cash/UPI settlements, and cancellation policy rules.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {memberships.length > 1 && (
              <select
                value={selectedTenantId}
                onChange={(e) => setSelectedTenantId(e.target.value)}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-medium"
              >
                {memberships.map((m) => (
                  <option key={m.tenantId} value={m.tenantId}>
                    {m.businessName}
                  </option>
                ))}
              </select>
            )}
            {canEditPolicy && (
              <button
                type="button"
                data-testid="open-policy-settings-btn"
                onClick={openPolicyEditor}
                className="rounded-lg border border-brand-600 bg-white px-3.5 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-50"
              >
                Cancellation Policy
              </button>
            )}
            {isAdminOrFinance && (
              <Link
                href="/admin/finance/reconciliation"
                className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Reconciliation Queue
              </Link>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">
            {error}
          </div>
        )}
        {actionMsg && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
            {actionMsg}
          </div>
        )}

        {/* Tenant Refund & Cancellation Policy Summary Card */}
        <section
          aria-label="Refund and cancellation policy"
          className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  {policy ? policy.policyName : 'Cancellation & Refund Policy'}
                </h2>
                {policy && (
                  <span className="rounded-full bg-brand-50 border border-brand-200 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                    v{policy.version}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Controls how much customers are refunded when cancelling online or offline bookings. Edits apply to new bookings only.
              </p>
            </div>
            {!canEditPolicy && (
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                View Only (Turf Owner edits policy)
              </span>
            )}
          </div>

          {loadingPolicy && !policy ? (
            <p className="text-xs text-slate-400">Loading facility refund policy...</p>
          ) : policy ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
                <p className="text-[11px] font-semibold text-emerald-800">
                  {policy.tier1MinHours}+ hours before slot
                </p>
                <p className="text-lg font-bold text-emerald-950 mt-0.5">
                  {Math.round(policy.tier1RefundBps / 100)}% Refund
                </p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                <p className="text-[11px] font-semibold text-amber-800">
                  {policy.tier2MinHours} – {policy.tier1MinHours} hours before slot
                </p>
                <p className="text-lg font-bold text-amber-950 mt-0.5">
                  {Math.round(policy.tier2RefundBps / 100)}% Refund
                </p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
                <p className="text-[11px] font-semibold text-rose-800">
                  Under {policy.tier2MinHours} hours before slot
                </p>
                <p className="text-lg font-bold text-rose-950 mt-0.5">
                  {Math.round(policy.tier3RefundBps / 100)}% Refund
                </p>
              </div>
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                <p className="text-[11px] font-semibold text-blue-800">Venue-Cancelled Slot</p>
                <p className="text-lg font-bold text-blue-950 mt-0.5">
                  {Math.round(policy.venueForcedRefundBps / 100)}% Refund
                </p>
              </div>
            </div>
          ) : null}
        </section>

        {/* Filter Bar */}
        <div className="bg-white rounded-xl border border-gray-200 p-4 flex flex-wrap items-center gap-3 text-xs">
          <div>
            <label className="font-semibold text-gray-600 mr-1.5">Status:</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as RefundStatus | '')}
              className="rounded-lg border border-gray-300 px-2.5 py-1.5 bg-white"
            >
              {STATUS_FILTERS.map((s) => (
                <option key={s || 'ALL'} value={s}>
                  {s === ''
                    ? 'All Statuses'
                    : s === 'REQUESTED'
                    ? 'Requested'
                    : s === 'PROCESSING'
                    ? 'Processing'
                    : s === 'PROCESSED'
                    ? 'Processed'
                    : s === 'RECONCILIATION_REQUIRED'
                    ? 'Needs Review'
                    : s === 'FAILED'
                    ? 'Failed'
                    : s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-semibold text-gray-600 mr-1.5">Method:</label>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="rounded-lg border border-gray-300 px-2.5 py-1.5 bg-white"
            >
              <option value="">All Methods</option>
              <option value="RAZORPAY">Razorpay</option>
              <option value="SIMULATED_GATEWAY">Online Gateway</option>
              <option value="CASH">Cash</option>
              <option value="UPI_OFFLINE">UPI (Offline)</option>
            </select>
          </div>
          <button
            type="button"
            onClick={loadRefunds}
            className="ml-auto rounded-lg border border-gray-300 px-3 py-1.5 font-semibold text-gray-700 hover:bg-gray-50"
          >
            Refresh ({totalElements})
          </button>
        </div>

        {/* Refunds Table */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-x-auto">
          {loading ? (
            <div className="p-10 text-center text-xs text-gray-400">Loading refunds...</div>
          ) : refunds.length === 0 ? (
            <div className="p-10 text-center text-xs text-gray-500">
              No refunds match the current filters.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 text-[11px] font-semibold uppercase text-gray-500">
                <tr>
                  <th className="py-3 px-4">Refund Ref</th>
                  <th className="py-3 px-4">Booking / Venue</th>
                  <th className="py-3 px-4">Amount</th>
                  <th className="py-3 px-4">Method & Type</th>
                  <th className="py-3 px-4">Reason</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {refunds.map((r) => (
                  <tr key={r.refundId} className="hover:bg-gray-50">
                    <td className="py-3 px-4 font-mono font-bold text-gray-900">
                      <Link
                        href={`/owner/refunds/${r.refundId}?tenantId=${selectedTenantId}`}
                        className="text-brand-700 hover:underline"
                      >
                        {r.refundReference}
                      </Link>
                      {r.gatewayRefundId && (
                        <div className="text-[10px] font-normal text-gray-500">{r.gatewayRefundId}</div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-gray-900">{r.bookingReference || '-'}</div>
                      <div className="text-[11px] text-gray-500">
                        {r.venueName} {r.groundName ? `· ${r.groundName}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-bold text-gray-900">{formatPaise(r.amountPaise)}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-gray-800">{formatStatusLabel(r.refundMethod)}</div>
                      <div className="text-[10px] text-gray-500">{formatStatusLabel(r.verificationType)}</div>
                    </td>
                    <td className="py-3 px-4 text-gray-700">{r.refundReason}</td>
                    <td className="py-3 px-4">
                      <StatusPill value={r.refundStatus} />
                      {r.refundStatus === 'FAILED' && r.failureReason && (
                        <div className="text-[10px] text-red-600 mt-1 max-w-[200px]">
                          {r.failureReason}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      {r.verificationType === 'STAFF_RECORDED' && r.refundStatus === 'REQUESTED' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSettlingRefund(r);
                            setSettleMode('settle_pending');
                            setSettleMethod(r.refundMethod === 'UPI_OFFLINE' ? 'UPI_OFFLINE' : 'CASH');
                            setSettleRef('');
                            setSettleNotes('');
                          }}
                          className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Record Payout
                        </button>
                      )}
                      {r.verificationType !== 'STAFF_RECORDED' && r.refundStatus === 'REQUESTED' && (
                        <button
                          type="button"
                          disabled={busyId === r.refundId}
                          onClick={() => handleReconcile(r.refundId)}
                          className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Process Refund
                        </button>
                      )}
                      {(r.refundStatus === 'PROCESSING' || r.refundStatus === 'RECONCILIATION_REQUIRED') && (
                        <button
                          type="button"
                          disabled={busyId === r.refundId}
                          onClick={() => handleReconcile(r.refundId)}
                          className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                          Reconcile
                        </button>
                      )}
                      {r.refundStatus === 'FAILED' &&
                        (!r.paymentRecordId || !activeOrSettledPaymentIds.has(r.paymentRecordId)) && (
                          <>
                            {r.verificationType !== 'STAFF_RECORDED' && (
                              <button
                                type="button"
                                disabled={busyId === r.refundId}
                                onClick={() => handleRetry(r.refundId)}
                                className="rounded bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                              >
                                Retry Refund
                              </button>
                            )}
                            {r.bookingId && r.paymentRecordId && (
                              <button
                                type="button"
                                disabled={busyId === r.refundId}
                                onClick={() => {
                                  setSettlingRefund(r);
                                  setSettleMode('fallback_new');
                                  setSettleMethod('CASH');
                                  setSettleRef('');
                                  setSettleNotes('');
                                }}
                                className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                Settle Offline
                              </button>
                            )}
                          </>
                        )}
                      {r.refundStatus === 'FAILED' &&
                        r.paymentRecordId &&
                        activeOrSettledPaymentIds.has(r.paymentRecordId) && (
                          <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                            Settled
                          </span>
                        )}
                      <Link
                        href={`/owner/refunds/${r.refundId}?tenantId=${selectedTenantId}`}
                        className="inline-block rounded border border-gray-300 px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-100"
                      >
                        Inspect
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </main>
      <Footer />

      {/* Settle Offline Modal */}
      {settlingRefund && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleSettleOffline}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs"
          >
            <h3 className="text-base font-bold text-gray-900">
              {settleMode === 'fallback_new'
                ? `Manual Offline Payout (${formatPaise(settlingRefund.amountPaise)})`
                : `Confirm Offline Refund Payout (${formatPaise(settlingRefund.amountPaise)})`}
            </h3>
            <p className="text-gray-600">
              Reference: <span className="font-mono font-semibold">{settlingRefund.refundReference}</span>
              {settleMode === 'fallback_new' && ' (Settling via Cash / Offline UPI fallback)'}
            </p>
            <div>
              <label className="block font-semibold text-gray-700 mb-1">Payout Method</label>
              <select
                value={settleMethod}
                onChange={(e) => setSettleMethod(e.target.value as 'CASH' | 'UPI_OFFLINE')}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 bg-white"
              >
                <option value="CASH">Cash (at Venue Counter)</option>
                <option value="UPI_OFFLINE">Offline UPI Transfer</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-gray-700 mb-1">
                External / UPI Transaction Reference {settleMethod === 'UPI_OFFLINE' ? '*' : '(optional)'}
              </label>
              <input
                type="text"
                required={settleMethod === 'UPI_OFFLINE'}
                value={settleRef}
                onChange={(e) => setSettleRef(e.target.value)}
                placeholder="UTR / Cash voucher ref"
                className="w-full rounded-lg border border-gray-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 mb-1">Notes</label>
              <input
                type="text"
                value={settleNotes}
                onChange={(e) => setSettleNotes(e.target.value)}
                placeholder="Handed over at reception"
                className="w-full rounded-lg border border-gray-300 px-3 py-2"
              />
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSettlingRefund(null)}
                className="flex-1 rounded-lg border border-gray-300 py-2 font-semibold text-gray-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === settlingRefund.refundId}
                className="flex-1 rounded-lg bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-700"
              >
                Mark Processed
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancellation Policy Modal */}
      {showPolicyModal && policy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleSavePolicy}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900">
                Tenant Cancellation Policy (v{policy.version})
              </h3>
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="text-gray-400 hover:text-gray-600"
              >
                ✕
              </button>
            </div>
            <p className="text-gray-500">
              Updates apply cleanly to new bookings only. Existing bookings keep their original policy snapshot.
            </p>

            <div>
              <label className="block font-semibold text-gray-700 mb-1">Policy Name</label>
              <input
                type="text"
                required
                maxLength={100}
                value={policy.policyName}
                onChange={(e) => setPolicy({ ...policy, policyName: e.target.value })}
                placeholder="e.g., Standard Turf Refund Policy"
                className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setPolicy({
                    ...policy,
                    policyName: 'Standard Turf Refund Policy',
                    tier1MinHours: 48,
                    tier1RefundBps: 10000,
                    tier2MinHours: 24,
                    tier2RefundBps: 5000,
                    tier3RefundBps: 0,
                    venueForcedRefundBps: 10000,
                  })
                }
                className="rounded border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                Preset: Standard (48h 100% / 24h 50% / 0%)
              </button>
              <button
                type="button"
                onClick={() =>
                  setPolicy({
                    ...policy,
                    policyName: 'Flexible Player Policy',
                    tier1MinHours: 24,
                    tier1RefundBps: 10000,
                    tier2MinHours: 12,
                    tier2RefundBps: 5000,
                    tier3RefundBps: 2500,
                    venueForcedRefundBps: 10000,
                  })
                }
                className="rounded border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                Preset: Flexible (24h 100% / 12h 50% / 25%)
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Tier 1 Min Hours</label>
                <input
                  type="number"
                  min={1}
                  value={policy.tier1MinHours}
                  onChange={(e) => setPolicy({ ...policy, tier1MinHours: Number(e.target.value) })}
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Tier 1 Refund (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={Math.round(policy.tier1RefundBps / 100)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      tier1RefundBps: Math.min(10000, Math.max(0, Math.round(Number(e.target.value) * 100))),
                    })
                  }
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Tier 2 Min Hours</label>
                <input
                  type="number"
                  min={0}
                  value={policy.tier2MinHours}
                  onChange={(e) => setPolicy({ ...policy, tier2MinHours: Number(e.target.value) })}
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Tier 2 Refund (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={Math.round(policy.tier2RefundBps / 100)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      tier2RefundBps: Math.min(10000, Math.max(0, Math.round(Number(e.target.value) * 100))),
                    })
                  }
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Late (&lt; Tier 2) Refund (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={Math.round(policy.tier3RefundBps / 100)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      tier3RefundBps: Math.min(10000, Math.max(0, Math.round(Number(e.target.value) * 100))),
                    })
                  }
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Venue-Cancelled Refund (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={Math.round(policy.venueForcedRefundBps / 100)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      venueForcedRefundBps: Math.min(10000, Math.max(0, Math.round(Number(e.target.value) * 100))),
                    })
                  }
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Calculation Basis</label>
                <select
                  value={policy.calculationBasis}
                  onChange={(e) =>
                    setPolicy({ ...policy, calculationBasis: e.target.value as CancellationPolicyConfig['calculationBasis'] })
                  }
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 bg-white"
                >
                  <option value="COLLECTED_PERCENT">COLLECTED_PERCENT</option>
                  <option value="BOOKING_VALUE_FEE">BOOKING_VALUE_FEE</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Allocation Strategy</label>
                <select
                  value={policy.allocationStrategy}
                  onChange={(e) =>
                    setPolicy({ ...policy, allocationStrategy: e.target.value as CancellationPolicyConfig['allocationStrategy'] })
                  }
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 bg-white"
                >
                  <option value="GATEWAY_FIRST_MOST_RECENT">GATEWAY_FIRST_MOST_RECENT</option>
                  <option value="MOST_RECENT_FIRST">MOST_RECENT_FIRST</option>
                  <option value="PROPORTIONAL">PROPORTIONAL</option>
                </select>
              </div>
            </div>
            <div className="flex gap-2 pt-3">
              <button
                type="button"
                onClick={() => setShowPolicyModal(false)}
                className="flex-1 rounded-lg border border-gray-300 py-2 font-semibold text-gray-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPolicy}
                className="flex-1 rounded-lg bg-brand-600 py-2 font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {savingPolicy ? 'Saving...' : 'Save Policy Version'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function OwnerRefundsPage() {
  return (
    <ProtectedRoute allowedRoles={['VENUE_OWNER', 'VENUE_MANAGER', 'FINANCE_MANAGER', 'PLATFORM_ADMIN']}>
      <OwnerRefundsContent />
    </ProtectedRoute>
  );
}
