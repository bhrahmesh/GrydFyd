'use client';

import React, { useState, useEffect } from 'react';
import { previewCustomerCancellation } from '@/lib/api/refunds';
import type { CancellationPreviewResponse } from '@/types/payment';
import { formatPaise } from '@/lib/calendar/timezone';
import { formatPaymentMethod, formatVerificationType } from '@/lib/paymentLabels';

export interface CancellationConfirmPayload {
  reason: string;
  expectedRefundPaise?: number;
  idempotencyKey: string;
}

interface CancellationDialogProps {
  open: boolean;
  bookingId?: string;
  onClose: () => void;
  onConfirm: (reason: string, details?: CancellationConfirmPayload) => void;
  isLoading?: boolean;
}

export function CancellationDialog({
  open,
  bookingId,
  onClose,
  onConfirm,
  isLoading,
}: CancellationDialogProps) {
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<CancellationPreviewResponse | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState<string>('');

  useEffect(() => {
    if (!open) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    setIdemKey(`cxl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

    if (!bookingId) return;
    let cancelled = false;
    setLoadingPreview(true);
    setPreviewError(null);
    previewCustomerCancellation(bookingId, 'CUSTOMER_REQUESTED').then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        setPreview(res.data);
      } else if (!res.ok) {
        setPreviewError(res.error ?? 'Unable to compute refund preview.');
      }
      setLoadingPreview(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, bookingId]);

  if (!open) return null;

  const disallowed = preview ? !preview.allowed : false;

  return (
    <div
      data-testid="cancellation-preview-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-gray-200 space-y-4">
        <div>
          <h3 className="text-lg font-bold text-gray-900">Cancel Booking?</h3>
          <p className="text-xs text-gray-600 mt-1">
            This releases your slot immediately for other players.
          </p>
        </div>

        {loadingPreview && (
          <div className="rounded-xl bg-gray-100 p-4 text-xs text-gray-500 animate-pulse">
            Calculating cancellation policy & refund breakdown...
          </div>
        )}

        {previewError && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {previewError}
          </div>
        )}

        {preview && (
          <div
            data-testid="cancellation-preview-summary"
            className="rounded-xl border border-gray-200 bg-gray-50 p-4 space-y-2.5 text-xs"
          >
            <div className="flex justify-between text-gray-600">
              <span>Applied Policy</span>
              <span className="font-semibold text-gray-900">
                {preview.policyName} ({Math.round(preview.matchedRefundBps / 100)}% refund tier)
              </span>
            </div>
            <div className="flex justify-between text-gray-600">
              <span>Window Tier</span>
              <span className="font-medium text-gray-800">{preview.matchedTierLabel}</span>
            </div>
            <div className="flex justify-between text-gray-600">
              <span>Collected Payments</span>
              <span className="font-semibold text-gray-900">
                {formatPaise(preview.validCollectedPaise)}
              </span>
            </div>
            <div className="flex justify-between text-emerald-700 font-bold text-sm pt-2 border-t border-gray-200">
              <span>Estimated Refund</span>
              <span data-testid="preview-expected-refund">{formatPaise(preview.expectedRefundPaise)}</span>
            </div>
            {preview.cancellationChargePaise > 0 && (
              <div className="flex justify-between text-amber-800 font-medium">
                <span>Retained Cancellation Charge</span>
                <span>{formatPaise(preview.cancellationChargePaise)}</span>
              </div>
            )}

            {preview.allocations.length > 0 && (
              <div className="pt-2 border-t border-gray-200 space-y-1">
                <p className="text-[11px] font-semibold text-gray-500 uppercase">Refund Allocation</p>
                {preview.allocations.map((a) => (
                  <div key={a.paymentRecordId} className="flex justify-between text-[11px] text-gray-700">
                    <span>
                      {formatPaymentMethod(a.paymentMethod)} ({formatVerificationType(a.verificationType)})
                    </span>
                    <span className="font-semibold">{formatPaise(a.allocatedRefundPaise)}</span>
                  </div>
                ))}
              </div>
            )}

            {!preview.allowed && preview.disallowReason && (
              <div className="rounded-lg border border-red-300 bg-red-50 p-2.5 text-red-800 font-medium">
                {preview.disallowReason}
              </div>
            )}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-gray-700 mb-1">
            Reason (optional)
          </label>
          <textarea
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-red-400 focus:outline-none focus:ring-1 focus:ring-red-400 resize-none"
            rows={2}
            placeholder="e.g. Change of plans"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <div className="flex gap-3 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="flex-1 rounded-lg border border-gray-300 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            Keep Booking
          </button>
          <button
            type="button"
            data-testid="confirm-cancel-booking-btn"
            onClick={() =>
              onConfirm(reason, {
                reason,
                expectedRefundPaise: preview ? preview.expectedRefundPaise : undefined,
                idempotencyKey: idemKey,
              })
            }
            disabled={isLoading || loadingPreview || disallowed}
            className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {isLoading ? 'Cancelling...' : 'Confirm Cancel'}
          </button>
        </div>
      </div>
    </div>
  );
}
