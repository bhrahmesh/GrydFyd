'use client';

import React from 'react';
import type { AssistedBookingResponse } from '@/types/pos';
import { formatPaise, formatTimeInZone } from '@/lib/calendar/timezone';
import { formatPaymentMethod, formatVerificationType } from '@/lib/paymentLabels';

interface BookingReceiptProps {
  booking: AssistedBookingResponse;
  onClose?: () => void;
}

export function BookingReceipt({ booking, onClose }: BookingReceiptProps) {
  const tz = booking.venueTimezone || 'Asia/Kolkata';

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 print:shadow-none print:border-0">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-200 pb-4 mb-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-brand-700">
            GrydFynd Booking Acknowledgement
          </p>
          <h2 className="text-xl font-bold text-gray-900 mt-1">
            {booking.bookingReference}
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Generated: {new Date(booking.receiptGeneratedAt).toLocaleString('en-IN')}
          </p>
        </div>

        <div className="flex items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-800 hover:bg-gray-50"
          >
            Print Acknowledgement
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg bg-brand-600 text-xs font-semibold text-white hover:bg-brand-700"
            >
              Done
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm mb-5">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase text-gray-400">Facility & Slot</p>
          <p className="font-semibold text-gray-900">{booking.venueName}</p>
          <p className="text-gray-700">
            {booking.groundName} ({booking.sportName})
          </p>
          <p className="text-gray-700">
            {booking.localStartTime.slice(0, 10)} • {formatTimeInZone(booking.startTime, tz)} –{' '}
            {formatTimeInZone(booking.endTime, tz)} ({booking.durationMinutes} min)
          </p>
          <p className="text-xs text-gray-500">
            Source: <span className="font-semibold text-gray-800">{booking.bookingSource}</span> • Status:{' '}
            <span className="font-semibold text-emerald-700">{booking.reservationStatus}</span>
          </p>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase text-gray-400">Customer & Operator</p>
          <p className="font-semibold text-gray-900">
            {booking.customerName || 'Customer'}{' '}
            <span className="ml-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold bg-gray-100 text-gray-700">
              {booking.guestCustomer ? 'Guest' : 'Registered'}
            </span>
          </p>
          {booking.customerPhone && <p className="text-xs text-gray-600">Phone: {booking.customerPhone}</p>}
          {booking.createdByName && <p className="text-xs text-gray-500">Recorded by: {booking.createdByName}</p>}
          {booking.externalPlatformName && (
            <p className="text-xs text-gray-600">
              Platform: {booking.externalPlatformName} ({booking.externalBookingReference})
            </p>
          )}
        </div>
      </div>

      <div className="rounded-lg bg-gray-50 border border-gray-200 p-4 mb-4">
        <div className="grid grid-cols-3 gap-4 text-center sm:text-left">
          <div>
            <p className="text-[11px] font-medium text-gray-500 uppercase">Total Booking Value</p>
            <p className="text-base font-bold text-gray-900 mt-0.5">
              {formatPaise(booking.priceSnapshotPaise)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-gray-500 uppercase">Amount Recorded</p>
            <p className="text-base font-bold text-emerald-700 mt-0.5">
              {formatPaise(booking.collectedPaise)}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-gray-500 uppercase">Outstanding Balance</p>
            <p className="text-base font-bold text-amber-700 mt-0.5">
              {formatPaise(booking.outstandingPaise)}
            </p>
          </div>
        </div>
        <div className="mt-2 pt-2 border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-gray-700">
            Payment Status: <span data-testid="receipt-payment-status">{booking.paymentStatus}</span>
          </span>
          {booking.payments && booking.payments.length > 0 && (
            <span className="text-gray-600">
              Methods: {Array.from(new Set(booking.payments.map((p) => p.paymentMethod))).join(', ')} (Staff-Recorded)
            </span>
          )}
        </div>
      </div>

      {booking.payments && booking.payments.length > 0 && (
        <div className="mb-4">
          <p className="text-xs font-semibold text-gray-600 mb-2">Staff-Recorded Payment Entries</p>
          <div className="divide-y divide-gray-100 border border-gray-200 rounded-lg text-xs">
            {booking.payments.map((p) => (
              <div key={p.paymentId} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-gray-900">{formatPaymentMethod(p.paymentMethod)}</span>
                  <span className="ml-2 text-gray-500">({formatVerificationType(p.verificationType)})</span>
                  {p.externalTransactionRef && (
                    <span className="ml-2 font-mono text-gray-600">Ref: {p.externalTransactionRef}</span>
                  )}
                </div>
                <div className="font-semibold text-gray-900">{formatPaise(p.amountPaise)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="text-[11px] text-gray-500 border-t border-gray-100 pt-3">
        {booking.receiptDisclaimer}
      </p>
    </div>
  );
}
