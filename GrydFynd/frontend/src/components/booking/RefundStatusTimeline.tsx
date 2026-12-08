'use client';

import React from 'react';
import type { RefundItem, RefundStatus } from '@/types/payment';
import { formatPaise } from '@/lib/calendar/timezone';

const STATUS_BADGE: Record<RefundStatus, string> = {
  REQUESTED: 'bg-amber-100 text-amber-800 border-amber-200',
  PROCESSING: 'bg-blue-100 text-blue-800 border-blue-200',
  PROCESSED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  FAILED: 'bg-red-100 text-red-800 border-red-200',
  RECONCILIATION_REQUIRED: 'bg-orange-100 text-orange-800 border-orange-200',
};

const VERIFICATION_LABEL: Record<string, string> = {
  GATEWAY_VERIFIED: 'Online Payment Gateway',
  SIMULATED_DEV: 'Online Payment Gateway',
  STAFF_RECORDED: 'Offline Staff Recorded',
};

interface RefundStatusTimelineProps {
  refunds: RefundItem[];
  title?: string;
  compact?: boolean;
}

export function RefundStatusTimeline({
  refunds,
  title = 'Refund Status & Breakdown',
  compact = false,
}: RefundStatusTimelineProps) {
  if (!refunds || refunds.length === 0) return null;

  return (
    <div
      data-testid="refund-status-timeline"
      className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm space-y-3"
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-gray-900">{title}</h3>
        <span className="text-xs font-semibold text-gray-500">
          {refunds.length} {refunds.length === 1 ? 'record' : 'records'}
        </span>
      </div>

      <div className="space-y-2.5">
        {refunds.map((refund) => {
          const badgeCls =
            STATUS_BADGE[refund.refundStatus] ?? 'bg-gray-100 text-gray-700 border-gray-200';

          return (
            <div
              key={refund.refundId}
              data-testid={`refund-card-${refund.refundReference}`}
              className="rounded-lg border border-gray-200 bg-gray-50/70 p-3.5 text-xs space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-gray-900">
                    {refund.refundReference}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${badgeCls}`}
                  >
                    {refund.refundStatus}
                  </span>
                </div>
                <span className="text-sm font-extrabold text-gray-900">
                  {formatPaise(refund.amountPaise)}
                </span>
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600">
                <span>
                  Method: <strong>{refund.refundMethod}</strong>
                </span>
                <span>
                  Verification:{' '}
                  <strong>{VERIFICATION_LABEL[refund.verificationType] || refund.verificationType}</strong>
                </span>
                <span>
                  Reason: <strong>{refund.refundReason}</strong>
                </span>
              </div>

              {refund.gatewayRefundId && (
                <div className="text-[11px] text-gray-500 font-mono">
                  Gateway Refund ID: {refund.gatewayRefundId}
                </div>
              )}

              {refund.externalTransactionRef && (
                <div className="text-[11px] text-gray-500 font-mono">
                  External Reference: {refund.externalTransactionRef}
                </div>
              )}

              {!compact && refund.refundStatus === 'RECONCILIATION_REQUIRED' && (
                <div className="rounded border border-orange-200 bg-orange-50 px-2.5 py-1.5 text-[11px] text-orange-900">
                  Gateway response timed out or remained ambiguous. Automatic reconciliation is verifying
                  settlement cleanly without duplicating the refund.
                </div>
              )}

              {!compact && refund.refundStatus === 'FAILED' && (
                <div className="rounded border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-800">
                  {refund.failureReason || 'Gateway rejected or failed this refund attempt.'}
                </div>
              )}

              <div className="flex flex-wrap justify-between text-[10px] text-gray-400 pt-1 border-t border-gray-200/70">
                <span>Requested: {new Date(refund.requestedAt).toLocaleString()}</span>
                {refund.processedAt && (
                  <span className="text-emerald-700 font-medium">
                    Processed: {new Date(refund.processedAt).toLocaleString()}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
