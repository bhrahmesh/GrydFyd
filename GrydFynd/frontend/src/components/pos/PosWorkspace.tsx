'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import type { TenantMembership } from '@/types/auth';
import type {
  AssistedBookingResponse,
  AssistedBookingSource,
  BookingPriceQuoteResponse,
  OfflinePaymentMethod,
  PosDailySummaryResponse,
  PosSlot,
  PosVenue,
} from '@/types/pos';
import {
  createAssistedBooking,
  fetchPosAvailability,
  fetchPosDailySummary,
  fetchPosQuote,
  fetchPosVenues,
  lookupPosCustomer,
} from '@/lib/api/pos';
import {
  formatPaise,
  formatTimeInZone,
  getTodayDateStr,
  addDaysToDateStr,
} from '@/lib/calendar/timezone';
import { useCalendarRealtime } from '@/hooks/useCalendarRealtime';
import { CalendarConnectionStatus } from '@/components/calendar/CalendarConnectionStatus';
import { BookingReceipt } from './BookingReceipt';
import { PosDailySummary } from './PosDailySummary';

function newActionKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `pos-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const SOURCE_TABS: Array<{ value: AssistedBookingSource; label: string; ownerOnly?: boolean }> = [
  { value: 'WALK_IN', label: 'Walk-in' },
  { value: 'PHONE', label: 'Phone' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'EXTERNAL', label: 'External' },
  { value: 'OWNER_CREATED', label: 'Owner Created', ownerOnly: true },
];

export function PosWorkspace() {
  const { user, accessToken, isAuthenticated, refreshSession } = useAuth();
  const memberships: TenantMembership[] = useMemo(
    () =>
      (user?.memberships || []).filter(
        (m) => m.role === 'GROUND_STAFF' || m.role === 'VENUE_MANAGER' || m.role === 'VENUE_OWNER'
      ),
    [user?.memberships]
  );

  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [venues, setVenues] = useState<PosVenue[]>([]);
  const [selectedVenueId, setSelectedVenueId] = useState('');
  const [selectedGroundId, setSelectedGroundId] = useState('');
  const [dateStr, setDateStr] = useState(() => getTodayDateStr('Asia/Kolkata'));
  const [slots, setSlots] = useState<PosSlot[]>([]);
  const [selectedSlot, setSelectedSlot] = useState<PosSlot | null>(null);
  const [loadingSlots, setLoadingSlots] = useState(false);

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
  const [paymentMode, setPaymentMode] = useState<'pay_now' | 'pay_later'>('pay_now');
  const [paymentMethod, setPaymentMethod] = useState<OfflinePaymentMethod>('CASH');
  const [amountRupees, setAmountRupees] = useState('');
  const [upiRef, setUpiRef] = useState('');

  const [summary, setSummary] = useState<PosDailySummaryResponse | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdReceipt, setCreatedReceipt] = useState<AssistedBookingResponse | null>(null);

  const idempotencyKeyRef = useRef<string>(newActionKey());
  const dateDirtyRef = useRef<boolean>(false);
  const availSeqRef = useRef<number>(0);
  const summarySeqRef = useRef<number>(0);

  useEffect(() => {
    if (memberships.length > 0 && !selectedTenantId) {
      setSelectedTenantId(memberships[0].tenantId);
    }
  }, [memberships, selectedTenantId]);

  const activeMembership = useMemo(
    () => memberships.find((m) => m.tenantId === selectedTenantId) || null,
    [memberships, selectedTenantId]
  );

  const isPlatformAdmin = Boolean(user?.globalRoles?.includes('PLATFORM_ADMIN'));
  const canCreateOwnerCreated =
    isPlatformAdmin ||
    activeMembership?.role === 'VENUE_OWNER' ||
    activeMembership?.role === 'VENUE_MANAGER';
  const canCollectOfflinePayments =
    isPlatformAdmin ||
    activeMembership?.role === 'VENUE_OWNER' ||
    activeMembership?.role === 'VENUE_MANAGER' ||
    Boolean(activeMembership?.canCollectOfflinePayments);

  useEffect(() => {
    setPaymentMode(canCollectOfflinePayments ? 'pay_now' : 'pay_later');
  }, [canCollectOfflinePayments]);

  useEffect(() => {
    if (!selectedTenantId) return;
    let cancelled = false;
    fetchPosVenues(selectedTenantId).then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        setVenues(res.data);
        if (res.data.length > 0) {
          const firstV = res.data[0];
          setSelectedVenueId(firstV.venueId);
          if (!dateDirtyRef.current) {
            setDateStr(getTodayDateStr(firstV.timezone || 'Asia/Kolkata'));
          }
          setSelectedGroundId(firstV.grounds[0]?.groundId || '');
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedTenantId]);

  const activeVenue = useMemo(
    () => venues.find((v) => v.venueId === selectedVenueId) || null,
    [venues, selectedVenueId]
  );
  const venueTimezone = activeVenue?.timezone || 'Asia/Kolkata';

  const loadAvailability = useCallback(async () => {
    if (!selectedTenantId || !selectedGroundId || !dateStr) return;
    const reqId = ++availSeqRef.current;
    setLoadingSlots(true);
    const res = await fetchPosAvailability(selectedTenantId, selectedGroundId, dateStr);
    if (reqId !== availSeqRef.current) return;
    if (res.ok && res.data) {
      setSlots(res.data.slots);
    } else {
      setSlots([]);
    }
    setLoadingSlots(false);
  }, [selectedTenantId, selectedGroundId, dateStr]);

  const loadSummary = useCallback(async () => {
    if (!selectedTenantId || !selectedVenueId) return;
    const reqId = ++summarySeqRef.current;
    setLoadingSummary(true);
    const res = await fetchPosDailySummary(selectedTenantId, selectedVenueId, dateStr);
    if (reqId !== summarySeqRef.current) return;
    if (res.ok && res.data) {
      setSummary(res.data);
    }
    setLoadingSummary(false);
  }, [selectedTenantId, selectedVenueId, dateStr]);

  useEffect(() => {
    loadAvailability();
  }, [loadAvailability]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const realtimeScope = useMemo(() => {
    if (!selectedTenantId || !selectedVenueId) return null;
    return {
      tenantId: selectedTenantId,
      venueId: selectedVenueId,
      rangeFromIso: `${dateStr}T00:00:00Z`,
      rangeToIso: `${addDaysToDateStr(dateStr, 2)}T00:00:00Z`,
      selectedGroundIds: selectedGroundId ? [selectedGroundId] : [],
    };
  }, [selectedTenantId, selectedVenueId, selectedGroundId, dateStr]);

  const { syncState, retryConnection } = useCalendarRealtime({
    enabled: Boolean(selectedTenantId && selectedVenueId),
    isAuthenticated,
    accessToken,
    refreshSession,
    scope: realtimeScope,
    onRelevantChange: () => {
      loadAvailability();
      loadSummary();
    },
    onReconnected: () => {
      loadAvailability();
      loadSummary();
    },
  });

  useEffect(() => {
    if (!selectedTenantId || !selectedGroundId || !selectedSlot) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    fetchPosQuote(selectedTenantId, {
      groundId: selectedGroundId,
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
  }, [selectedTenantId, selectedGroundId, selectedSlot, source]);

  const handleLookup = async () => {
    setLookupMsg(null);
    setRegisteredCustomer(null);
    const res = await lookupPosCustomer(selectedTenantId, { phone: lookupPhone });
    if (res.ok && res.data?.found && res.data.customer) {
      setRegisteredCustomer(res.data.customer);
      idempotencyKeyRef.current = newActionKey();
    } else if (res.ok) {
      setLookupMsg('No unique active registered user matched that phone.');
    } else {
      setLookupMsg(res.error || 'Lookup failed');
    }
  };

  const resetForNextBooking = () => {
    setCreatedReceipt(null);
    setSelectedSlot(null);
    setQuote(null);
    setGuestName('');
    setGuestPhone('');
    setRegisteredCustomer(null);
    setLookupPhone('');
    setExtPlatform('');
    setExtRef('');
    setNotes('');
    setUpiRef('');
    setAmountRupees('');
    setPaymentMode(canCollectOfflinePayments ? 'pay_now' : 'pay_later');
    setError(null);
    idempotencyKeyRef.current = newActionKey();
    loadAvailability();
    loadSummary();
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenantId || !selectedGroundId || !selectedSlot) {
      setError('Select an available slot first.');
      return;
    }
    setError(null);
    setSubmitting(true);

    const parsedPaise = Math.round(Number(amountRupees || 0) * 100);
    const initialPayment =
      paymentMode === 'pay_now' && canCollectOfflinePayments
        ? {
            method: paymentMethod,
            amountPaise: parsedPaise,
            externalTransactionRef: paymentMethod === 'UPI_OFFLINE' ? upiRef || null : null,
          }
        : null;

    const res = await createAssistedBooking(
      selectedTenantId,
      {
        groundId: selectedGroundId,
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
        initialPayment,
      },
      idempotencyKeyRef.current
    );

    setSubmitting(false);

    if (res.ok) {
      setCreatedReceipt(res.data);
      loadAvailability();
      loadSummary();
      return;
    }

    if (res.status === 409) {
      setError(res.error || 'Slot just became unavailable. Your customer details are preserved — select another slot.');
      setSelectedSlot(null);
      setQuote(null);
      await loadAvailability();
      idempotencyKeyRef.current = newActionKey();
      return;
    }

    // Preserve exact idempotencyKeyRef on network failure / 5xx so safe retry replays cleanly
    setError(
      res.error ||
        'Request failed before confirmation. Check connectivity and retry safely (same idempotency key preserved).'
    );
  };

  const bookableSlots = slots.filter(
    (s) => source === 'WALK_IN' || !s.inProgressWalkIn
  );

  return (
    <div className="space-y-5">
      {/* Header bar */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-amber-100 text-amber-800">
            Staff POS Terminal
          </span>
          <h1 className="text-xl font-bold text-gray-900 mt-1">Multi-Channel Assisted Booking</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <CalendarConnectionStatus
            syncState={syncState}
            isStale={false}
            lastRefreshedAt={null}
            onRetryConnection={retryConnection}
          />
          <Link
            href="/staff/bookings"
            className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            Booking History
          </Link>
          <Link
            href="/staff/calendar"
            className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            Live Calendar
          </Link>
        </div>
      </div>

      {createdReceipt ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-emerald-900">
                Booking Confirmed ({createdReceipt.bookingReference})
              </p>
              <p className="text-xs text-emerald-800">
                Booking saved on the live schedule. Print acknowledgement or create another booking.
              </p>
            </div>
            <button
              type="button"
              onClick={resetForNextBooking}
              className="px-4 py-2 rounded-lg bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              + New POS Booking
            </button>
          </div>
          <BookingReceipt booking={createdReceipt} onClose={resetForNextBooking} />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT PANEL: Venue, Ground, Date, Availability & Booking Source */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-gray-200 p-5 shadow-xs space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {memberships.length > 0 && (
                <div>
                  <label htmlFor="pos-tenant" className="block text-xs font-semibold text-gray-600 mb-1">
                    Facility Tenant
                  </label>
                  <select
                    id="pos-tenant"
                    value={selectedTenantId}
                    onChange={(e) => {
                      setSelectedTenantId(e.target.value);
                      setSelectedSlot(null);
                      idempotencyKeyRef.current = newActionKey();
                    }}
                    className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-xs font-medium"
                  >
                    {memberships.map((m) => (
                      <option key={m.tenantId} value={m.tenantId}>
                        {m.businessName} ({m.role})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="pos-venue" className="block text-xs font-semibold text-gray-600 mb-1">
                  Venue
                </label>
                <select
                  id="pos-venue"
                  value={selectedVenueId}
                  onChange={(e) => {
                    const v = venues.find((item) => item.venueId === e.target.value);
                    setSelectedVenueId(e.target.value);
                    setSelectedGroundId(v?.grounds[0]?.groundId || '');
                    setSelectedSlot(null);
                    idempotencyKeyRef.current = newActionKey();
                  }}
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-xs font-medium"
                >
                  {venues.map((v) => (
                    <option key={v.venueId} value={v.venueId}>
                      {v.name} ({v.city})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="pos-ground" className="block text-xs font-semibold text-gray-600 mb-1">
                  Ground / Court
                </label>
                <select
                  id="pos-ground"
                  value={selectedGroundId}
                  onChange={(e) => {
                    setSelectedGroundId(e.target.value);
                    setSelectedSlot(null);
                    idempotencyKeyRef.current = newActionKey();
                  }}
                  className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-xs font-medium"
                >
                  {(activeVenue?.grounds || []).map((g) => (
                    <option key={g.groundId} value={g.groundId}>
                      {g.name} ({g.sportName})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Source pills */}
            <div>
              <span className="block text-xs font-semibold text-gray-600 mb-1.5">Booking Source</span>
              <div className="flex flex-wrap gap-2">
                {SOURCE_TABS.filter((t) => !t.ownerOnly || canCreateOwnerCreated).map((tab) => (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => {
                      setSource(tab.value);
                      idempotencyKeyRef.current = newActionKey();
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                      source === tab.value
                        ? 'bg-brand-600 text-white border-brand-600'
                        : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Date navigator */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    dateDirtyRef.current = true;
                    setLoadingSlots(true);
                    setSlots([]);
                    setDateStr(getTodayDateStr(venueTimezone));
                    setSelectedSlot(null);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-gray-300 bg-gray-50 text-xs font-semibold text-gray-800 hover:bg-gray-100"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dateDirtyRef.current = true;
                    setLoadingSlots(true);
                    setSlots([]);
                    setDateStr(addDaysToDateStr(dateStr, 1));
                    setSelectedSlot(null);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-700 hover:bg-gray-50"
                >
                  +1 Day
                </button>
                <input
                  type="date"
                  aria-label="Booking Date"
                  value={dateStr}
                  onChange={(e) => {
                    dateDirtyRef.current = true;
                    setLoadingSlots(true);
                    setSlots([]);
                    setDateStr(e.target.value);
                    setSelectedSlot(null);
                  }}
                  className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-medium"
                />
              </div>
              <button
                type="button"
                onClick={loadAvailability}
                className="text-xs font-semibold text-brand-700 hover:underline"
              >
                ↻ Refresh Slots
              </button>
            </div>

            {/* Slots grid */}
            <div>
              <span className="block text-xs font-semibold text-gray-600 mb-2">
                Available Slots ({venueTimezone})
              </span>
              {loadingSlots ? (
                <p className="text-xs text-gray-400 py-8 text-center">Loading ground availability...</p>
              ) : bookableSlots.length === 0 ? (
                <p className="text-xs text-gray-500 py-8 text-center">No operating schedule slots for this date.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                  {bookableSlots.map((slot) => {
                    const isAvailable = slot.status === 'AVAILABLE';
                    const isSelected = selectedSlot?.startTime === slot.startTime;
                    return (
                      <button
                        key={slot.startTime}
                        type="button"
                        disabled={!isAvailable}
                        onClick={() => {
                          setSelectedSlot(slot);
                          setError(null);
                          idempotencyKeyRef.current = newActionKey();
                        }}
                        className={`rounded-xl border p-3 text-left transition min-h-[68px] ${
                          isSelected
                            ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-500 text-brand-950'
                            : isAvailable
                            ? 'border-emerald-300 bg-emerald-50/70 hover:bg-emerald-100 text-gray-900'
                            : 'border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed'
                        }`}
                      >
                        <div className="text-xs font-bold">
                          {formatTimeInZone(slot.startTime, venueTimezone)} –{' '}
                          {formatTimeInZone(slot.endTime, venueTimezone)}
                        </div>
                        <div className="text-[11px] font-semibold mt-1">
                          {isAvailable && slot.pricePaise != null
                            ? formatPaise(slot.pricePaise)
                            : slot.status}
                        </div>
                        {slot.inProgressWalkIn && (
                          <span className="inline-block mt-1 px-1.5 py-0.5 text-[10px] rounded bg-amber-100 text-amber-800 font-bold">
                            In Progress
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT PANEL: Customer, Quote, Payment & Confirm */}
          <form
            onSubmit={handleConfirmBooking}
            className="lg:col-span-5 bg-white rounded-xl border border-gray-200 p-5 shadow-xs space-y-4 h-fit"
          >
            <h2 className="text-base font-bold text-gray-900 border-b border-gray-100 pb-2">
              Customer & Offline Settlement
            </h2>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700"
              >
                {error}
              </div>
            )}

            {source === 'EXTERNAL' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-gray-50 border border-gray-200">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Platform Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={extPlatform}
                    onChange={(e) => {
                      setExtPlatform(e.target.value);
                      idempotencyKeyRef.current = newActionKey();
                    }}
                    placeholder="Playo / Hudle"
                    className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    External Booking Ref *
                  </label>
                  <input
                    type="text"
                    required
                    value={extRef}
                    onChange={(e) => {
                      setExtRef(e.target.value);
                      idempotencyKeyRef.current = newActionKey();
                    }}
                    placeholder="EXT-12345"
                    className="w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs bg-white"
                  />
                </div>
              </div>
            )}

            {/* Customer Mode */}
            <div className="space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCustomerMode('guest');
                    idempotencyKeyRef.current = newActionKey();
                  }}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold border ${
                    customerMode === 'guest'
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-white text-gray-700 border-gray-300'
                  }`}
                >
                  Guest Customer (No Signup)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomerMode('registered');
                    idempotencyKeyRef.current = newActionKey();
                  }}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold border ${
                    customerMode === 'registered'
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-white text-gray-700 border-gray-300'
                  }`}
                >
                  Registered Account
                </button>
              </div>

              {customerMode === 'guest' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="pos-guest-name" className="block text-xs font-semibold text-gray-700 mb-1">
                      Customer Name *
                    </label>
                    <input
                      id="pos-guest-name"
                      type="text"
                      required
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="Walk-in player"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="pos-guest-phone" className="block text-xs font-semibold text-gray-700 mb-1">
                      Phone Number *
                    </label>
                    <input
                      id="pos-guest-phone"
                      type="tel"
                      required
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      placeholder="9876543210"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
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
                      placeholder="Exact registered phone"
                      className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleLookup}
                      className="px-3.5 py-2 rounded-lg border border-gray-300 bg-gray-50 text-xs font-semibold hover:bg-gray-100"
                    >
                      Find Exact Match
                    </button>
                  </div>
                  {registeredCustomer && (
                    <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-900 flex items-center justify-between">
                      <span>
                        <strong>{registeredCustomer.fullName}</strong> ({registeredCustomer.phone})
                      </span>
                      <button
                        type="button"
                        onClick={() => setRegisteredCustomer(null)}
                        className="text-emerald-700 underline"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                  {lookupMsg && <p className="text-xs text-amber-700">{lookupMsg}</p>}
                </div>
              )}
            </div>

            {/* Quote box */}
            <div className="rounded-xl bg-gray-50 border border-gray-200 p-3.5 text-xs space-y-1.5">
              {selectedSlot && quote ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-gray-600">Selected Slot</span>
                    <span className="font-semibold text-gray-900">
                      {formatTimeInZone(selectedSlot.startTime, venueTimezone)} –{' '}
                      {formatTimeInZone(selectedSlot.endTime, venueTimezone)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">
                      Rate ({quote.ruleBreakdown[0]?.ruleName || 'Server Quote'})
                    </span>
                    <span className="font-bold text-base text-gray-900">
                      {formatPaise(quote.totalPricePaise)}
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-gray-500">Select an available slot on the left to calculate price.</p>
              )}
            </div>

            {/* Payment section */}
            <div className="space-y-2.5 border-t border-gray-100 pt-3">
              <div className="flex gap-2">
                {canCollectOfflinePayments && (
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMode('pay_now');
                      idempotencyKeyRef.current = newActionKey();
                    }}
                    className={`flex-1 py-2 rounded-lg text-xs font-semibold border ${
                      paymentMode === 'pay_now'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-gray-700 border-gray-300'
                    }`}
                  >
                    Record Payment Now
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMode('pay_later');
                    idempotencyKeyRef.current = newActionKey();
                  }}
                  className={`flex-1 py-2 rounded-lg text-xs font-semibold border ${
                    paymentMode === 'pay_later'
                      ? 'bg-amber-700 text-white border-amber-700'
                      : 'bg-white text-gray-700 border-gray-300'
                  }`}
                >
                  Pay Later (Unpaid)
                </button>
              </div>

              {!canCollectOfflinePayments && (
                <p className="text-[11px] text-amber-700">
                  Account policy: Offline payment collection requires owner authorization. Bookings confirm as UNPAID.
                </p>
              )}

              {paymentMode === 'pay_now' && canCollectOfflinePayments && (
                <div className="space-y-2.5 p-3 rounded-lg bg-gray-50 border border-gray-200 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('CASH')}
                      className={`py-2 rounded-lg font-semibold border ${
                        paymentMethod === 'CASH'
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-white text-gray-700 border-gray-300'
                      }`}
                    >
                      Cash
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('UPI_OFFLINE')}
                      className={`py-2 rounded-lg font-semibold border ${
                        paymentMethod === 'UPI_OFFLINE'
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-white text-gray-700 border-gray-300'
                      }`}
                    >
                      Offline UPI
                    </button>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="pos-pay-amount" className="font-semibold text-gray-700">
                        Amount Received (₹)
                      </label>
                      {quote && (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setAmountRupees(String(quote.totalPricePaise / 100))}
                            className="text-[11px] text-brand-700 hover:underline"
                          >
                            Full
                          </button>
                          <button
                            type="button"
                            onClick={() => setAmountRupees(String(Math.floor(quote.totalPricePaise / 200)))}
                            className="text-[11px] text-brand-700 hover:underline"
                          >
                            Half
                          </button>
                        </div>
                      )}
                    </div>
                    <input
                      id="pos-pay-amount"
                      type="number"
                      min="1"
                      max={quote ? quote.totalPricePaise / 100 : undefined}
                      step="1"
                      required
                      value={amountRupees}
                      onChange={(e) => {
                        setAmountRupees(e.target.value);
                        idempotencyKeyRef.current = newActionKey();
                      }}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white"
                    />
                    {quote && Number(amountRupees || 0) * 100 < quote.totalPricePaise && (
                      <p className="text-[11px] text-amber-700 mt-1">
                        Remaining Outstanding:{' '}
                        {formatPaise(Math.max(0, quote.totalPricePaise - Math.round(Number(amountRupees || 0) * 100)))}
                      </p>
                    )}
                  </div>

                  {paymentMethod === 'UPI_OFFLINE' && (
                    <div>
                      <label htmlFor="pos-upi-ref" className="block font-semibold text-gray-700 mb-1">
                        External UPI Reference (Optional)
                      </label>
                      <input
                        id="pos-upi-ref"
                        type="text"
                        value={upiRef}
                        onChange={(e) => setUpiRef(e.target.value)}
                        placeholder="UPI Ref / UTR"
                        className="w-full rounded-lg border border-gray-300 px-3 py-1.5 text-xs bg-white"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div>
              <label htmlFor="pos-notes" className="block text-xs font-semibold text-gray-700 mb-1">
                Operational Notes
              </label>
              <input
                id="pos-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional note for staff / owner"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !selectedSlot || !quote}
              className="w-full py-3 rounded-xl bg-brand-600 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50 shadow-xs"
            >
              {submitting ? 'Acquiring Confirmed Slot...' : 'Confirm Booking'}
            </button>
          </form>
        </div>
      )}

      <PosDailySummary summary={summary} isLoading={loadingSummary} />
    </div>
  );
}
