'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { SlotDto, SlotStatus } from '@/types/availability';
import { createHold } from '@/lib/api/bookings';
import { useAuth } from '@/hooks/useAuth';

interface SlotCardProps {
  slot: SlotDto;
  timezone: string;
  groundId?: string;
  venueId?: string;
  openGameMode?: boolean;
  onSlotConflict?: (message: string) => void;
}

const STATUS_STYLES: Record<SlotStatus, string> = {
  AVAILABLE:
    'bg-white border-brand-300 hover:border-brand-500 hover:bg-brand-50/70 hover:-translate-y-0.5 hover:shadow-md cursor-pointer',
  UNAVAILABLE: 'bg-red-50/70 border-red-200 opacity-75 cursor-not-allowed',
  CLOSED: 'bg-slate-100 border-slate-200 opacity-55 cursor-not-allowed',
  UNPRICED: 'bg-amber-50 border-amber-200 opacity-75 cursor-not-allowed',
  PAST: 'bg-slate-50 border-slate-200 opacity-45 cursor-not-allowed',
};

const STATUS_LABELS: Record<SlotStatus, string> = {
  AVAILABLE: 'Available',
  UNAVAILABLE: 'Booked',
  CLOSED: 'Closed',
  UNPRICED: 'No Price',
  PAST: 'Past',
};

function formatTime(isoString: string, timezone: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: timezone,
  }).format(new Date(isoString));
}

export function SlotCard({ slot, timezone, groundId, openGameMode = false, onSlotConflict }: SlotCardProps) {
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const [isBooking, setIsBooking] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);

  const startLabel = formatTime(slot.startTime, timezone);
  const endLabel = formatTime(slot.endTime, timezone);

  const handleClick = async () => {
    if (slot.status !== 'AVAILABLE' || !groundId || isBooking) return;

    if (!isAuthenticated) {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('returnUrl', window.location.pathname + window.location.search);
      }
      router.push('/login');
      return;
    }

    setIsBooking(true);
    setBookingError(null);

    const idempotencyKey = `${groundId}-${slot.startTime}-${Date.now()}`;

    const res = await createHold(
      { groundId, startTime: slot.startTime, endTime: slot.endTime },
      idempotencyKey
    );

    if (res.ok && res.data) {
      router.push(`/checkout/${res.data.bookingId}${openGameMode ? '?mode=open-game' : ''}`);
    } else if (!res.ok) {
      const msg = res.error ?? 'Failed to book slot';
      setBookingError(msg);
      setIsBooking(false);
      if (onSlotConflict) {
        onSlotConflict(msg);
      }
    }
  };

  return (
    <div
      className={`group rounded-xl border p-3 transition-all duration-200 ${STATUS_STYLES[slot.status]} ${
        isBooking ? 'opacity-60 animate-pulse' : ''
      }`}
      title={`${startLabel} – ${endLabel}: ${STATUS_LABELS[slot.status]}`}
      onClick={handleClick}
      role={slot.status === 'AVAILABLE' && groundId ? 'button' : undefined}
      tabIndex={slot.status === 'AVAILABLE' && groundId ? 0 : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') handleClick();
      }}
    >
      <p className="text-xs font-semibold text-slate-700 leading-snug">
        {startLabel} – {endLabel}
      </p>
      {slot.status === 'AVAILABLE' && slot.priceDisplay && (
        <p className="mt-1.5 text-sm font-bold text-brand-700">{slot.priceDisplay}</p>
      )}
      <div className="mt-1.5 flex items-center justify-between gap-1">
        <span
          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            slot.status === 'AVAILABLE'
              ? 'bg-brand-100 text-brand-800'
              : slot.status === 'UNAVAILABLE'
              ? 'bg-red-100 text-red-700'
              : 'bg-slate-200 text-slate-600'
          }`}
        >
          {isBooking ? 'Holding...' : STATUS_LABELS[slot.status]}
        </span>
        {slot.status === 'AVAILABLE' && groundId && !isBooking && (
          <span className="text-[10px] font-semibold text-brand-600 opacity-0 group-hover:opacity-100 transition-opacity">
            Book →
          </span>
        )}
      </div>
      {bookingError && <p className="mt-1 text-[10px] text-red-600 font-medium">{bookingError}</p>}
    </div>
  );
}
