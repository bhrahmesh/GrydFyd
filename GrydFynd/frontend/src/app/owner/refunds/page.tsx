'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

const ROLE_LABELS: Record<string, string> = {
  VENUE_OWNER: 'Turf Owner',
  VENUE_MANAGER: 'Venue Manager',
  FINANCE_MANAGER: 'Finance Manager',
  PLATFORM_ADMIN: 'Platform Admin',
};
import {
  fetchTenantRefunds,
  fetchTenantCancellationPolicy,
  updateTenantCancellationPolicy,
  retryFailedRefund,
  reconcileRefund,
  settleOfflineRefund,
} from '@/lib/api/refunds';
import type {
  CancellationPolicyConfig,
  RefundItem,
  RefundStatus,
} from '@/types/payment';
import type { TenantMembership } from '@/types/auth';
import { formatPaise } from '@/lib/calendar/timezone';
import { formatPaymentMethod, formatVerificationType } from '@/lib/paymentLabels';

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

  // Settle offline modal state
  const [settlingRefund, setSettlingRefund] = useState<RefundItem | null>(null);
  const [settleRef, setSettleRef] = useState('');
  const [settleNotes, setSettleNotes] = useState('');

  // Cancellation Policy modal/panel state
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [policy, setPolicy] = useState<CancellationPolicyConfig | null>(null);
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

  useEffect(() => {
    loadRefunds();
  }, [loadRefunds]);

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
    const res = await reconcileRefund(selectedTenantId, refundId);
    if (res.ok && res.data) {
      setActionMsg(`Reconciled ${res.data.refundReference}: status is now ${res.data.refundStatus}.`);
      await loadRefunds();
    } else if (!res.ok) {
      setError(res.error ?? 'Reconcile failed');
    }
    setBusyId(null);
  };

  const handleRetry = async (refundId: string) => {
    setBusyId(refundId);
    setActionMsg(null);
    const res = await retryFailedRefund(selectedTenantId, refundId, {
      notes: 'Retry initiated from Owner Refunds Console',
      dispatchImmediately: true,
    });
    if (res.ok && res.data) {
      setActionMsg(`Created retry refund ${res.data.refundReference} (${res.data.refundStatus}).`);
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
    const res = await settleOfflineRefund(selectedTenantId, settlingRefund.refundId, {
      method: settlingRefund.refundMethod === 'UPI_OFFLINE' ? 'UPI_OFFLINE' : 'CASH',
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
  const isPlatformAdmin = Boolean(user?.globalRoles?.includes('PLATFORM_ADMIN'));
  const canEditPolicy = activeMembership?.role === 'VENUE_OWNER' || isPlatformAdmin;

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      <Header />
      <main className="flex-grow max-w-6xl w-full mx-auto px-4 py-8 space-y-6">
        <PageBreadcrumb
          items={[
            { label: 'Owner Portal', href: '/owner/dashboard' },
            { label: 'Refunds & Policy' },
          ]}
          backHref="/owner/dashboard"
          backLabel="Back to Owner Dashboard"
        />
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-gray-200 pb-5">
          <div>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
              Refunds &amp; Cancellation Rules
            </span>
            <h1 className="text-2xl font-bold text-gray-900 mt-1">Refunds &amp; Cancellation Policy</h1>
            <p className="text-xs text-gray-500">
              Review customer cancellation refunds, record offline settlements, and configure your venue cancellation rules.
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
                    {m.businessName} ({ROLE_LABELS[m.role] || m.role})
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
                Configure Cancellation Policy
              </button>
            )}
            {isPlatformAdmin && (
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
                  {s || 'All Statuses'}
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
              <option value="CASHFREE">Cashfree Online</option>
              <option value="SIMULATED_GATEWAY">Online Gateway</option>
              <option value="CASH">Cash</option>
              <option value="UPI_OFFLINE">UPI (Venue)</option>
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
                      <div className="font-semibold text-gray-800">{formatPaymentMethod(r.refundMethod)}</div>
                      <div className="text-[10px] text-gray-500">{formatVerificationType(r.verificationType)}</div>
                    </td>
                    <td className="py-3 px-4 text-gray-700">{r.refundReason}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          r.refundStatus === 'PROCESSED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : r.refundStatus === 'FAILED'
                            ? 'bg-red-100 text-red-800'
                            : r.refundStatus === 'RECONCILIATION_REQUIRED'
                            ? 'bg-orange-100 text-orange-800'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {r.refundStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2">
                      {r.verificationType === 'STAFF_RECORDED' && r.refundStatus === 'REQUESTED' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSettlingRefund(r);
                            setSettleRef('');
                            setSettleNotes('');
                          }}
                          className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Record Payout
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
                      {r.refundStatus === 'FAILED' && r.verificationType !== 'STAFF_RECORDED' && (
                        <button
                          type="button"
                          disabled={busyId === r.refundId}
                          onClick={() => handleRetry(r.refundId)}
                          className="rounded bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                        >
                          Retry Refund
                        </button>
                      )}
                      <Link
                        href={`/owner/refunds/${r.refundId}?tenantId=${selectedTenantId}`}
                        className="rounded border border-gray-300 px-2.5 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-100"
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
              Confirm Offline Refund Payout ({formatPaise(settlingRefund.amountPaise)})
            </h3>
            <p className="text-gray-600">
              Reference: <span className="font-mono font-semibold">{settlingRefund.refundReference}</span> ({settlingRefund.refundMethod})
            </p>
            <div>
              <label className="block font-semibold text-gray-700 mb-1">
                External / UPI Transaction Reference {settlingRefund.refundMethod === 'UPI_OFFLINE' ? '*' : '(optional)'}
              </label>
              <input
                type="text"
                required={settlingRefund.refundMethod === 'UPI_OFFLINE'}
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
              Updates apply cleanly to new bookings only. Existing bookings remain governed by their immutable acquisition snapshot.
            </p>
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
                <label className="block font-semibold text-gray-700 mb-1">Tier 1 Refund (bps)</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={policy.tier1RefundBps}
                  onChange={(e) => setPolicy({ ...policy, tier1RefundBps: Number(e.target.value) })}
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
                <label className="block font-semibold text-gray-700 mb-1">Tier 2 Refund (bps)</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={policy.tier2RefundBps}
                  onChange={(e) => setPolicy({ ...policy, tier2RefundBps: Number(e.target.value) })}
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Tier 3 (&lt; Tier 2) bps</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={policy.tier3RefundBps}
                  onChange={(e) => setPolicy({ ...policy, tier3RefundBps: Number(e.target.value) })}
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Venue-Forced bps</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={policy.venueForcedRefundBps}
                  onChange={(e) => setPolicy({ ...policy, venueForcedRefundBps: Number(e.target.value) })}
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
