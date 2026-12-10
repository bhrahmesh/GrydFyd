'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { createOpenGame } from '@/lib/api/opengames';
import type { BookingResponse } from '@/types/booking';
import type { OpenGameDetail, SkillLevel } from '@/types/opengame';

interface OpenGameHostModalProps {
  open: boolean;
  booking: BookingResponse | null;
  eligibleBookings?: BookingResponse[];
  onClose: () => void;
  onCreated: (detail: OpenGameDetail) => void;
}

const SKILL_OPTIONS: { value: SkillLevel; label: string; hint: string }[] = [
  { value: 'ALL_LEVELS', label: 'All Levels', hint: 'Welcomes beginners and seasoned players' },
  { value: 'BEGINNER', label: 'Beginner', hint: 'Casual pace, learning fundamentals' },
  { value: 'INTERMEDIATE', label: 'Intermediate', hint: 'Comfortable with regular match rules' },
  { value: 'COMPETITIVE', label: 'Competitive', hint: 'Fast-paced game, experienced players' },
];

export function OpenGameHostModal({
  open,
  booking,
  eligibleBookings,
  onClose,
  onCreated,
}: OpenGameHostModalProps) {
  const [selectedBookingId, setSelectedBookingId] = useState<string>(booking?.bookingId ?? '');
  const activeBooking =
    booking ??
    eligibleBookings?.find((b) => b.bookingId === selectedBookingId) ??
    eligibleBookings?.[0] ??
    null;

  const [title, setTitle] = useState(
    booking ? `Open Match at ${booking.venueName}` : 'Evening Open Game'
  );
  const [description, setDescription] = useState('');
  const [skillLevel, setSkillLevel] = useState<SkillLevel>('ALL_LEVELS');
  const [totalSpots, setTotalSpots] = useState<number>(10);
  const [hostGroupSize, setHostGroupSize] = useState<number>(2);
  const [costShareInr, setCostShareInr] = useState<string>('150');
  const [autoApprove, setAutoApprove] = useState<boolean>(true);
  const [shareHostPhone, setShareHostPhone] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBooking) {
      setError('Select a confirmed upcoming booking first.');
      return;
    }
    if (hostGroupSize >= totalSpots) {
      setError('Total spots must be greater than your group size so other players can join.');
      return;
    }
    const parsedShare = Math.max(0, Math.round(Number(costShareInr || '0') * 100));

    setSubmitting(true);
    setError(null);
    const res = await createOpenGame({
      bookingId: activeBooking.bookingId,
      title: title.trim(),
      description: description.trim() || undefined,
      skillLevel,
      totalSpots,
      hostGroupSize,
      costSharePaise: Number.isFinite(parsedShare) ? parsedShare : 0,
      autoApprove,
      shareHostPhone,
    });
    setSubmitting(false);

    if (res.ok && res.data) {
      onCreated(res.data);
    } else if (!res.ok) {
      setError(res.error ?? 'Could not publish Open Game.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Host an Open Game</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Invite solo players or small groups to share your confirmed slot.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2.5 py-1 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {booking ? (
            <div className="rounded-xl border border-brand-200 bg-brand-50/70 px-4 py-3 text-xs">
              <div className="font-semibold text-slate-900">{booking.venueName}</div>
              <div className="text-slate-600 mt-0.5">
                {booking.groundName} &middot; Ref {booking.bookingReference}
              </div>
              <div className="text-slate-500 mt-1">
                {new Intl.DateTimeFormat('en-IN', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: booking.venueTimezone || 'Asia/Kolkata',
                }).format(new Date(booking.startTime))}
              </div>
            </div>
          ) : eligibleBookings && eligibleBookings.length > 0 ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Confirmed Booking
              </label>
              <select
                value={activeBooking?.bookingId ?? ''}
                onChange={(e) => {
                  setSelectedBookingId(e.target.value);
                  const found = eligibleBookings.find((b) => b.bookingId === e.target.value);
                  if (found) setTitle(`Open Match at ${found.venueName}`);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              >
                {eligibleBookings.map((b) => (
                  <option key={b.bookingId} value={b.bookingId}>
                    {b.venueName} — {b.groundName} ({new Intl.DateTimeFormat('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: b.venueTimezone || 'Asia/Kolkata',
                    }).format(new Date(b.startTime))})
                  </option>
                ))}
              </select>
              <div className="mt-1.5 text-right">
                <Link
                  href="/search?mode=open-game"
                  onClick={onClose}
                  className="text-[11px] font-semibold text-brand-700 hover:underline"
                >
                  Or select a new venue &amp; book a fresh slot →
                </Link>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 flex items-center justify-between gap-3">
              <span>Select a venue and confirm your turf slot first to open it to players.</span>
              <Link
                href="/search?mode=open-game"
                onClick={onClose}
                className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 flex-shrink-0"
              >
                Select Venue →
              </Link>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Match Title
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Evening 6v6 Turf Kickabout"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Total Players
              </label>
              <input
                type="number"
                min={2}
                max={30}
                value={totalSpots}
                onChange={(e) => setTotalSpots(Math.max(2, Number(e.target.value)))}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Your Group Size
              </label>
              <input
                type="number"
                min={1}
                max={Math.max(1, totalSpots - 1)}
                value={hostGroupSize}
                onChange={(e) => setHostGroupSize(Math.max(1, Number(e.target.value)))}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Split per Player (₹)
              </label>
              <input
                type="number"
                min={0}
                step={10}
                value={costShareInr}
                onChange={(e) => setCostShareInr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="text-xs text-slate-500 -mt-1">
            {Math.max(0, totalSpots - hostGroupSize)} open spots will be visible to players on the board.
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Skill Level
            </label>
            <select
              value={skillLevel}
              onChange={(e) => setSkillLevel(e.target.value as SkillLevel)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
            >
              {SKILL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} — {opt.hint}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Match Notes (Optional)
            </label>
            <textarea
              rows={3}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Mention equipment, turf footwear, bib colours, or reporting time."
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none"
            />
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 cursor-pointer">
            <input
              type="checkbox"
              checked={autoApprove}
              onChange={(e) => setAutoApprove(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <span className="text-xs text-slate-700">
              <strong className="font-semibold text-slate-900 block">
                Instant confirmation for players
              </strong>
              When disabled, players send a join request that you approve from the lobby.
            </span>
          </label>

          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 cursor-pointer">
            <input
              type="checkbox"
              checked={shareHostPhone}
              onChange={(e) => setShareHostPhone(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <span className="text-xs text-slate-700">
              <strong className="font-semibold text-slate-900 block">
                Share my phone number with confirmed players
              </strong>
              Optional. Co-player phone numbers are always hidden from other guests for privacy; everyone can coordinate in the match lobby chat.
            </span>
          </label>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !activeBooking}
              className="rounded-xl bg-brand-600 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {submitting ? 'Publishing...' : 'Publish Open Game'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
