'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import type { CalendarGround } from '@/types/calendar';
import type {
  AssistedBookingResponse,
  AssistedBookingSource,
  BookingPriceQuoteResponse,
  OfflinePaymentMethod,
  PosSlot,
} from '@/types/pos';
import {
  createAssistedBooking,
  fetchPosAvailability,
  fetchPosQuote,
  lookupPosCustomer,
} from '@/lib/api/pos';
import { formatPaise, formatTimeInZone } from '@/lib/calendar/timezone';

interface AssistedBookingModalProps {
  open: boolean;
  tenantId: string;
  venueId?: string;
  venueTimezone: string;
  grounds: CalendarGround[];
  isLoadingGrounds?: boolean;
  canCreateOwnerCreated: boolean;
  canCollectOfflinePayments: boolean;
  initialDate?: string;
  initialGroundId?: string;
  onClose: () => void;
  onCreated: (booking: AssistedBookingResponse) => void;
}

function generateUuidKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `pos-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function AssistedBookingModal({
  open,
  tenantId,
  venueId,
  venueTimezone,
  grounds,
  isLoadingGrounds = false,
  canCreateOwnerCreated,
  canCollectOfflinePayments,
  initialDate,
  initialGroundId,
  onClose,
  onCreated,
}: AssistedBookingModalProps) {
  const activeGrounds = useMemo(
    () => grounds.filter((g) => g.groundStatus === 'ACTIVE'),
    [grounds]
  );
  const [groundId, setGroundId] = useState('');
  const [dateStr, setDateStr] = useState(initialDate || new Date().toISOString().slice(0, 10));
  const [slots, setSlots] = useState<PosSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<PosSlot | null>(null);
  const [source, setSource] = useState<AssistedBookingSource>('WALK_IN');
  const [customerMode, setCustomerMode] = useState<'guest' | 'registered'>('guest');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [registeredCustomer, setRegisteredCustomer] = useState<{
    customerId: string;
    fullName: string;
    phone: string | null;
  } | null>(null);
  const [lookupMsg, setLookupMsg] = useState<string | null>(null);
  const [extPlatform, setExtPlatform] = useState('');
  const [extRef, setExtRef] = useState('');
  const [notes, setNotes] = useState('');
  const [quote, setQuote] = useState<BookingPriceQuoteResponse | null>(null);
  const [payNow, setPayNow] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<OfflinePaymentMethod>('CASH');
  const [amountRupees, setAmountRupees] = useState('');
  const [upiRef, setUpiRef] = useState('');
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const idempotencyKeyRef = useRef<string>(generateUuidKey());

  useEffect(() => {
    if (!open) return;
    setError(null);
    const preferredGround =
      initialGroundId && activeGrounds.some((g) => g.groundId === initialGroundId)
        ? initialGroundId
        : activeGrounds[0]?.groundId || '';
    setGroundId(preferredGround);
    if (initialDate) setDateStr(initialDate);
    setSelectedSlot(null);
    setQuote(null);
    idempotencyKeyRef.current = generateUuidKey();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialGroundId, initialDate]);

  // Sync groundId if active grounds arrive after the modal opens or change with venue.
  useEffect(() => {
    if (!open || activeGrounds.length === 0) return;
    if (!groundId || !activeGrounds.some((g) => g.groundId === groundId)) {
      const fallback =
        initialGroundId && activeGrounds.some((g) => g.groundId === initialGroundId)
          ? initialGroundId
          : activeGrounds[0].groundId;
      setGroundId(fallback);
      setSelectedSlot(null);
      setQuote(null);
    }
  }, [open, activeGrounds, initialGroundId, groundId]);

  useEffect(() => {
    if (!open || !tenantId || !groundId || !dateStr) {
      setSlots([]);
      setLoadingSlots(false);
      return;
    }
    let cancelled = false;
    setLoadingSlots(true);
    fetchPosAvailability(tenantId, groundId, dateStr).then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        setSlots(res.data.slots);
      } else {
        setSlots([]);
      }
      setLoadingSlots(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, tenantId, groundId, dateStr]);

  useEffect(() => {
    if (!open || !tenantId || !groundId || !selectedSlot) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    fetchPosQuote(tenantId, {
      groundId,
      startTime: selectedSlot.startTime,
      endTime: selectedSlot.endTime,
      source,
    }).then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        setQuote(res.data);
        setAmountRupees(String(res.data.totalPricePaise / 100));
      } else {
        setQuote(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, tenantId, groundId, selectedSlot, source]);

  if (!open) return null;

  const handleLookup = async () => {
    setLookupMsg(null);
    setRegisteredCustomer(null);
    const res = await lookupPosCustomer(tenantId, { phone: lookupPhone });
    if (res.ok && res.data?.found && res.data.customer) {
      setRegisteredCustomer(res.data.customer);
    } else if (res.ok) {
      setLookupMsg('No unique active registered customer matched that exact phone.');
    } else {
      setLookupMsg(res.error || 'Customer lookup failed');
    }
  };

  const refreshAvailability = async () => {
    const res = await fetchPosAvailability(tenantId, groundId, dateStr);
    if (res.ok && res.data) {
      setSlots(res.data.slots);
    }
    setSelectedSlot(null);
    setQuote(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groundId || !selectedSlot) {
      setError('Select a ground and available time slot.');
      return;
    }
    setError(null);
    setSubmitting(true);

    const parsedPaise = Math.round(Number(amountRupees || 0) * 100);
    const res = await createAssistedBooking(
      tenantId,
      {
        groundId,
        startTime: selectedSlot.startTime,
        endTime: selectedSlot.endTime,
        source,
        customer:
          customerMode === 'registered' && registeredCustomer
            ? { customerId: registeredCustomer.customerId }
            : { customerId: null, name: guestName, phone: guestPhone },
        notes: notes || null,
        externalPlatformName: source === 'EXTERNAL' ? extPlatform : null,
        externalBookingReference: source === 'EXTERNAL' ? extRef : null,
        expectedPricePaise: quote?.totalPricePaise ?? null,
        initialPayment:
          payNow && canCollectOfflinePayments && parsedPaise > 0
            ? {
                method: paymentMethod,
                amountPaise: parsedPaise,
                externalTransactionRef: paymentMethod === 'UPI_OFFLINE' ? upiRef || null : null,
              }
            : null,
      },
      idempotencyKeyRef.current
    );

    setSubmitting(false);

    if (res.ok) {
      onCreated(res.data);
      return;
    }

    if (res.status === 409) {
      setError(res.error || 'Slot conflict detected. Customer inputs kept — choose another slot.');
      await refreshAvailability();
      idempotencyKeyRef.current = generateUuidKey();
      return;
    }

    setError(res.error || 'Failed to create booking.');
  };

  const selectableSlots = slots.filter(
    (s) => s.status === 'AVAILABLE' && (source === 'WALK_IN' || !s.inProgressWalkIn)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create Assisted Booking"
    >
      <div className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl border border-gray-200 p-6">
        <div className="flex items-center justify-between border-b border-gray-200 pb-3 mb-4">
          <h3 className="text-lg font-bold text-gray-900">Create Assisted Booking</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-semibold text-gray-500 hover:text-gray-800 px-2 py-1"
          >
            ✕ Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {!isLoadingGrounds && activeGrounds.length === 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
              <p className="font-medium">
                {grounds.length === 0
                  ? 'No grounds are configured for this venue yet. Add a ground before creating an assisted booking.'
                  : 'All grounds in this venue are currently inactive or paused. Activate a ground to accept bookings.'}
              </p>
              {canCreateOwnerCreated && venueId && (
                <Link
                  href={
                    grounds.length === 0
                      ? `/owner/venues/${venueId}/grounds/new`
                      : `/owner/venues/${venueId}`
                  }
                  onClick={onClose}
                  className="inline-flex items-center rounded-md bg-amber-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800"
                >
                  {grounds.length === 0 ? '+ Add Ground' : 'Manage Grounds'}
                </Link>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="assisted-booking-ground" className="block text-xs font-semibold text-gray-700 mb-1">
                Ground
              </label>
              <select
                id="assisted-booking-ground"
                value={groundId}
                disabled={activeGrounds.length === 0}
                onChange={(e) => {
                  setGroundId(e.target.value);
                  setSelectedSlot(null);
                  idempotencyKeyRef.current = generateUuidKey();
                }}
                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-xs disabled:bg-gray-100 disabled:text-gray-500"
              >
                {activeGrounds.length === 0 ? (
                  <option value="">
                    {isLoadingGrounds
                      ? 'Loading grounds...'
                      : grounds.length > 0
                        ? 'No active grounds available'
                        : 'No grounds configured'}
                  </option>
                ) : (
                  activeGrounds.map((g) => (
                    <option key={g.groundId} value={g.groundId}>
                      {g.name} ({g.sportName})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Date</label>
              <input
                type="date"
                value={dateStr}
                onChange={(e) => {
                  setDateStr(e.target.value);
                  setSelectedSlot(null);
                  idempotencyKeyRef.current = generateUuidKey();
                }}
                className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">Source</label>
              <select
                value={source}
                onChange={(e) => {
                  setSource(e.target.value as AssistedBookingSource);
                  idempotencyKeyRef.current = generateUuidKey();
                }}
                className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-xs"
              >
                <option value="WALK_IN">Walk-in</option>
                <option value="PHONE">Phone</option>
                <option value="WHATSAPP">WhatsApp (Manual)</option>
                {canCreateOwnerCreated && <option value="OWNER_CREATED">Owner Created</option>}
                <option value="EXTERNAL">External Platform (Manual)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">
              Available Time Slots ({venueTimezone})
            </label>
            {loadingSlots ? (
              <p className="text-xs text-gray-400">Checking live availability...</p>
            ) : selectableSlots.length === 0 ? (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                No bookable slots available for this selection.
              </p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-40 overflow-y-auto p-1">
                {selectableSlots.map((slot) => {
                  const active = selectedSlot?.startTime === slot.startTime;
                  return (
                    <button
                      key={slot.startTime}
                      type="button"
                      onClick={() => {
                        setSelectedSlot(slot);
                        idempotencyKeyRef.current = generateUuidKey();
                      }}
                      className={`rounded-lg border px-2 py-2 text-left text-xs transition ${
                        active
                          ? 'border-brand-600 bg-brand-50 text-brand-900 ring-1 ring-brand-600'
                          : 'border-gray-200 bg-white hover:border-brand-300'
                      }`}
                    >
                      <div className="font-semibold">
                        {formatTimeInZone(slot.startTime, venueTimezone)} –{' '}
                        {formatTimeInZone(slot.endTime, venueTimezone)}
                      </div>
                      <div className="text-[11px] text-gray-600">
                        {slot.pricePaise != null ? formatPaise(slot.pricePaise) : ''}
                        {slot.inProgressWalkIn ? ' • In Progress' : ''}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {source === 'EXTERNAL' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-gray-50 border border-gray-200">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Platform Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Playo, Hudle"
                  value={extPlatform}
                  onChange={(e) => setExtPlatform(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">External Reference</label>
                <input
                  type="text"
                  required
                  placeholder="External ID"
                  value={extRef}
                  onChange={(e) => setExtRef(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          )}

          <div className="border-t border-gray-200 pt-3 space-y-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setCustomerMode('guest')}
                className={`px-3 py-1 rounded-md text-xs font-semibold ${
                  customerMode === 'guest' ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700'
                }`}
              >
                Guest Customer
              </button>
              <button
                type="button"
                onClick={() => setCustomerMode('registered')}
                className={`px-3 py-1 rounded-md text-xs font-semibold ${
                  customerMode === 'registered' ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700'
                }`}
              >
                Registered Customer Lookup
              </button>
            </div>

            {customerMode === 'guest' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Guest Name *</label>
                  <input
                    type="text"
                    required
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Player name"
                    className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Guest Phone *</label>
                  <input
                    type="tel"
                    required
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder="10-digit mobile"
                    className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="tel"
                    value={lookupPhone}
                    onChange={(e) => setLookupPhone(e.target.value)}
                    placeholder="Exact phone number"
                    className="flex-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleLookup}
                    className="px-3 py-1.5 rounded-lg border border-gray-300 bg-gray-50 text-xs font-semibold hover:bg-gray-100"
                  >
                    Lookup
                  </button>
                </div>
                {registeredCustomer && (
                  <p className="text-xs text-emerald-700 font-semibold">
                    Linked: {registeredCustomer.fullName} ({registeredCustomer.phone})
                  </p>
                )}
                {lookupMsg && <p className="text-xs text-amber-700">{lookupMsg}</p>}
              </div>
            )}
          </div>

          {quote && canCollectOfflinePayments && (
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-gray-700">
                  Total Price: {formatPaise(quote.totalPricePaise)}
                </span>
                <label className="inline-flex items-center gap-1.5 font-semibold text-gray-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={payNow}
                    onChange={(e) => setPayNow(e.target.checked)}
                  />
                  Record initial offline payment
                </label>
              </div>
              {payNow && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as OfflinePaymentMethod)}
                    className="rounded border border-gray-300 px-2 py-1.5 text-xs bg-white"
                  >
                    <option value="CASH">Cash (Staff Recorded)</option>
                    <option value="UPI_OFFLINE">Offline UPI (External)</option>
                  </select>
                  <input
                    type="number"
                    min="1"
                    max={quote.totalPricePaise / 100}
                    step="1"
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                    placeholder="Amount (₹)"
                    className="rounded border border-gray-300 px-2 py-1.5 text-xs bg-white"
                  />
                  {paymentMethod === 'UPI_OFFLINE' && (
                    <input
                      type="text"
                      value={upiRef}
                      onChange={(e) => setUpiRef(e.target.value)}
                      placeholder="UPI Transaction Ref"
                      className="rounded border border-gray-300 px-2 py-1.5 text-xs bg-white"
                    />
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Operational Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes"
              className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-gray-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedSlot}
              className="px-4 py-2 rounded-lg bg-brand-600 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {submitting ? 'Confirming...' : 'Confirm Booking'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
