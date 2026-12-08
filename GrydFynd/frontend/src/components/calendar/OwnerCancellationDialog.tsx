'use client';

import React, { useState, useEffect } from 'react';
import { cancelCalendarReservation } from '@/lib/api/calendar';
import { previewTenantCancellation } from '@/lib/api/refunds';
import type { CalendarEventDetail } from '@/types/calendar';
import type { CancellationPreviewResponse, CancellationReasonCode } from '@/types/payment';
import { formatPaise } from '@/lib/calendar/timezone';
import { formatPaymentMethod, formatVerificationType } from '@/lib/paymentLabels';

interface OwnerCancellationDialogProps {
  tenantId: string;
  detail: CalendarEventDetail | null;
  onClose: () => void;
  onCancelled: () => void;
}

const REASON_OPTIONS: { value: CancellationReasonCode; label: string }[] = [
  { value: 'VENUE_REQUESTED', label: 'Venue Requested Cancellation (Venue-forced 100%)' },
  { value: 'MAINTENANCE_RELATED', label: 'Emergency Maintenance (Venue-forced 100%)' },
  { value: 'OPERATIONAL_CLOSURE', label: 'Operational Closure (Venue-forced 100%)' },
  { value: 'FORCE_MAJEURE', label: 'Weather / Force Majeure (Venue-forced 100%)' },
  { value: 'CUSTOMER_REQUESTED', label: 'Customer Requested via Phone/POS (Policy Tiers)' },
];

export function OwnerCancellationDialog({
  tenantId,
  detail,
  onClose,
  onCancelled,
}: OwnerCancellationDialogProps) {
  const [reasonCode, setReasonCode] = useState<CancellationReasonCode>('VENUE_REQUESTED');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState<CancellationPreviewResponse | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState('');

  useEffect(() => {
    if (detail) {
      setReasonCode('VENUE_REQUESTED');
      setReason('');
      setNotes('');
      setError(null);
      setIsSubmitting(false);
      setIdemKey(`owner-cxl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    } else {
      setPreview(null);
    }
  }, [detail]);

  useEffect(() => {
    if (!detail || !tenantId) return;
    let cancelled = false;
    setLoadingPreview(true);
    previewTenantCancellation(tenantId, detail.reservationId, reasonCode).then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        setPreview(res.data);
      } else if (!res.ok) {
        setError(res.error || 'Failed to evaluate refund policy');
      }
      setLoadingPreview(false);
    });
    return () => {
      cancelled = true;
    };
  }, [detail, tenantId, reasonCode]);

  if (!detail) return null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError(null);

    const res = await cancelCalendarReservation(tenantId, detail.reservationId, {
      reason: reason.trim() || reasonCode,
      notes: notes.trim() || undefined,
      reasonCode,
      expectedRefundPaise: preview ? preview.expectedRefundPaise : undefined,
      idempotencyKey: idemKey,
    });

    if (res.ok) {
      setIsSubmitting(false);
      onCancelled();
      onClose();
    } else {
      setError(res.error || 'Failed to cancel booking.');
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Cancel Customer Reservation"
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-gray-200">
        <h3 className="text-lg font-bold text-gray-900">
          Cancel Reservation {detail.bookingReference || ''}?
        </h3>
        <p className="text-xs text-gray-600 mt-1 mb-3">
          Transitions reservation to <span className="font-semibold">CANCELLED</span>, releases the slot immediately,
          and initiates policy-governed refunds.
        </p>

        {loadingPreview ? (
          <div className="mb-3 rounded-lg bg-gray-100 p-3 text-xs text-gray-500 animate-pulse">
            Computing policy refund breakdown...
          </div>
        ) : preview ? (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs space-y-1.5">
            <div className="flex justify-between text-gray-700">
              <span>Collected Paid</span>
              <span className="font-semibold">{formatPaise(preview.validCollectedPaise)}</span>
            </div>
            <div className="flex justify-between text-emerald-900 font-bold">
              <span>Refund to Issue ({Math.round(preview.matchedRefundBps / 100)}%)</span>
              <span>{formatPaise(preview.expectedRefundPaise)}</span>
            </div>
            {preview.cancellationChargePaise > 0 && (
              <div className="flex justify-between text-amber-800">
                <span>Retained Cancellation Charge</span>
                <span>{formatPaise(preview.cancellationChargePaise)}</span>
              </div>
            )}
            {preview.allocations.length > 0 && (
              <div className="pt-1 border-t border-emerald-200 text-[11px] text-gray-600">
                {preview.allocations.map((a) => (
                  <div key={a.paymentRecordId} className="flex justify-between">
                    <span>
                      {formatPaymentMethod(a.paymentMethod)} ({formatVerificationType(a.verificationType)})
                    </span>
                    <span className="font-medium">{formatPaise(a.allocatedRefundPaise)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {error && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleConfirm} className="space-y-3 text-sm">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Cancellation Category *
            </label>
            <select
              value={reasonCode}
              onChange={(e) => setReasonCode(e.target.value as CancellationReasonCode)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white focus:border-red-400 focus:outline-none"
            >
              {REASON_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Cancellation Reason *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Heavy rain closure, Customer called to cancel"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-red-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Operational Notes (optional)
            </label>
            <textarea
              rows={2}
              placeholder="Internal reference or notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-red-400 focus:outline-none resize-none"
            />
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="flex-1 rounded-lg border border-gray-300 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Keep Booking
            </button>
            <button
              type="submit"
              disabled={isSubmitting || loadingPreview}
              className="flex-1 rounded-lg bg-red-600 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {isSubmitting ? 'Cancelling...' : 'Confirm Cancellation'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
