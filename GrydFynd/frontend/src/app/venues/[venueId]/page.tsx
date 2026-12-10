'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  fetchPublicVenue,
  VenueDetailDto,
  PublicGroundDto,
} from '@/lib/api/discovery';
import { fetchGroundAvailability } from '@/lib/api/availability';
import { GroundAvailabilityResponse } from '@/types/availability';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { useAuthContext } from '@/providers/AuthProvider';
import { AvailabilityGrid } from '@/components/availability/AvailabilityGrid';
import { AvailabilityLegend } from '@/components/availability/AvailabilityLegend';
import { DateSelector } from '@/components/availability/DateSelector';
import { BuildingVenueIcon, MapPinIcon, PhoneIcon } from '@/components/ui/Icons';

function formatDateParam(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateFromUrl(): Date {
  if (typeof window !== 'undefined') {
    const raw = new URLSearchParams(window.location.search).get('date');
    if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const [y, m, day] = raw.split('-').map(Number);
      const parsed = new Date(y, m - 1, day);
      if (!Number.isNaN(parsed.getTime())) {
        parsed.setHours(0, 0, 0, 0);
        return parsed;
      }
    }
  }
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export default function VenueDetailPage() {
  const params = useParams();
  const { isAuthenticated } = useAuthContext();
  const venueId = params?.venueId as string;

  const [venue, setVenue] = useState<VenueDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedGround, setSelectedGround] = useState<PublicGroundDto | null>(null);
  const [openGameMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('mode') === 'open-game';
  });
  const [selectedDate, setSelectedDate] = useState<Date>(() => parseDateFromUrl());
  const [minPricePaise, setMinPricePaise] = useState<number | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    const raw = new URLSearchParams(window.location.search).get('minPricePaise');
    if (!raw) return undefined;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  });
  const [maxPricePaise, setMaxPricePaise] = useState<number | undefined>(() => {
    if (typeof window === 'undefined') return undefined;
    const raw = new URLSearchParams(window.location.search).get('maxPricePaise');
    if (!raw) return undefined;
    const n = parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  });
  const [availability, setAvailability] = useState<GroundAvailabilityResponse | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState('');
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [venue?.coverImageUrl]);

  useEffect(() => {
    if (!venueId) return;
    fetchPublicVenue(venueId)
      .then((data) => {
        setVenue(data);
        if (data.grounds && data.grounds.length > 0) {
          const sp =
            typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
          const urlGroundId = sp?.get('groundId');
          const urlSport = sp?.get('sport')?.toLowerCase();

          let matched: PublicGroundDto | undefined;
          if (urlGroundId) {
            matched = data.grounds.find((g) => g.groundId === urlGroundId);
          }
          if (!matched && urlSport) {
            matched = data.grounds.find(
              (g) => g.sport.toLowerCase() === urlSport || g.sportCode.toLowerCase() === urlSport
            );
          }
          setSelectedGround(matched || data.grounds[0]);
        }
      })
      .catch(() => setError('Venue not found or no longer available.'))
      .finally(() => setLoading(false));
  }, [venueId]);

  const loadAvailability = useCallback(async () => {
    if (!selectedGround) return;
    setSlotsLoading(true);
    setSlotsError('');
    const dateStr = formatDateParam(selectedDate);
    const res = await fetchGroundAvailability(selectedGround.groundId, dateStr);
    if (res.ok && res.data) {
      setAvailability(res.data);
    } else if (!res.ok) {
      setSlotsError(res.error || 'Failed to load slots');
      setAvailability(null);
    }
    setSlotsLoading(false);
  }, [selectedGround, selectedDate]);

  useEffect(() => {
    loadAvailability();
  }, [loadAvailability]);

  const handleSelectGround = (ground: PublicGroundDto) => {
    setSelectedGround(ground);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('groundId', ground.groundId);
      window.history.replaceState({}, '', url.toString());
    }
  };

  const handleJumpToTomorrow = () => {
    const tmr = new Date();
    tmr.setHours(0, 0, 0, 0);
    tmr.setDate(tmr.getDate() + 1);
    setSelectedDate(tmr);
  };

  if (loading) {
    return (
      <div className="flex flex-col min-h-screen bg-slate-50">
        <Header />
        <main className="flex-1 max-w-6xl mx-auto px-4 py-10 w-full">
          <div className="animate-pulse space-y-4">
            <div className="h-72 bg-slate-200 rounded-2xl" />
            <div className="h-8 bg-slate-200 rounded w-1/2" />
            <div className="h-4 bg-slate-200 rounded w-1/3" />
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (error || !venue) {
    return (
      <div className="flex flex-col min-h-screen bg-slate-50">
        <Header />
        <main className="flex-1 flex items-center justify-center">
          <div className="text-center py-20">
            <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <BuildingVenueIcon className="w-6 h-6" />
            </div>
            <p className="mt-4 font-semibold text-slate-700">{error || 'Venue not found'}</p>
            <Link href="/search" className="mt-4 inline-block btn-secondary text-sm px-6 py-2">
              ← Back to Find Venues
            </Link>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen bg-slate-50">
      <Header />
      <main className="flex-1 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full animate-fade-up space-y-8">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Link href={openGameMode ? '/search?mode=open-game' : '/search'} className="hover:text-brand-600 font-medium">
            ← Back to Find Venues
          </Link>
          <span>/</span>
          <span className="text-slate-800 font-semibold truncate">{venue.venueName}</span>
        </div>

        {openGameMode && (
          <div className="rounded-2xl border border-brand-200 bg-brand-50 px-5 py-3.5 text-xs text-brand-900">
            <span className="font-bold">Step 2 of 3 · Host an Open Game:</span> Choose a ground and tap any green time slot below to proceed to checkout and publish your Open Game.
          </div>
        )}

        {/* Cover image */}
        <div className="relative h-64 sm:h-72 rounded-2xl overflow-hidden bg-gradient-to-br from-brand-100 to-brand-200 shadow-md border border-slate-200/70 group">
          {venue.coverImageUrl && !imgError ? (
            <img
              src={venue.coverImageUrl}
              alt={venue.venueName}
              onError={() => setImgError(true)}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500 ease-out"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-400">
              <BuildingVenueIcon className="w-14 h-14" />
            </div>
          )}
        </div>

        {/* Venue Overview (Clean Full-Width, Zero Redundant Sidebar) */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 sm:p-7 space-y-5">
          <div>
            <h1 className="text-3xl font-bold text-slate-900">{venue.venueName}</h1>
            <p className="text-slate-500 mt-1.5 text-sm flex items-center gap-1.5">
              <MapPinIcon className="w-4 h-4 text-slate-400 flex-shrink-0" />
              <span>{venue.addressLine1}, {venue.city}, {venue.state}</span>
            </p>
            {venue.contactPhone && (
              <p className="text-slate-500 text-sm mt-1 flex items-center gap-1.5">
                <PhoneIcon className="w-4 h-4 text-slate-400 flex-shrink-0" />
                <span>{venue.contactPhone}</span>
              </p>
            )}
          </div>

          {venue.description && (
            <p className="text-slate-600 leading-relaxed text-sm sm:text-base">{venue.description}</p>
          )}

          <div className="flex flex-col sm:flex-row sm:items-start gap-5 pt-1">
            {venue.supportedSports.length > 0 && (
              <div>
                <h3 className="font-semibold text-slate-900 mb-2 text-xs uppercase tracking-wider">Sports</h3>
                <div className="flex flex-wrap gap-2">
                  {venue.supportedSports.map((s) => (
                    <span
                      key={s}
                      className="bg-brand-50 text-brand-700 border border-brand-200/70 text-xs px-3 py-1 rounded-full font-semibold"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {venue.amenities.length > 0 && (
              <div>
                <h3 className="font-semibold text-slate-900 mb-2 text-xs uppercase tracking-wider">Amenities</h3>
                <div className="flex flex-wrap gap-2">
                  {venue.amenities.map((a) => (
                    <span
                      key={a}
                      className="bg-blue-50 text-blue-700 border border-blue-100 text-xs px-3 py-1 rounded-full font-medium"
                    >
                      {a}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Single Unified Ground + Slot Booking Section */}
        <section
          id="slot-booking-panel"
          className="scroll-mt-20 bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-7 space-y-6"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                1. Choose Ground &amp; 2. Pick a Time Slot
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Click any ground below, choose a play date, and select an available green slot to book.
              </p>
            </div>

            {!isAuthenticated && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2 text-xs text-amber-800">
                <Link
                  href="/login"
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      sessionStorage.setItem('returnUrl', `/venues/${venueId}`);
                    }
                  }}
                  className="font-semibold underline hover:text-amber-950"
                >
                  Sign in
                </Link>{' '}
                to reserve a slot &amp; pay online.
              </div>
            )}
          </div>

          {venue.grounds.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {venue.grounds.map((g) => {
                const isSelected = selectedGround?.groundId === g.groundId;
                return (
                  <button
                    key={g.groundId}
                    type="button"
                    onClick={() => handleSelectGround(g)}
                    className={`text-left rounded-xl border p-3.5 transition-all duration-150 ${
                      isSelected
                        ? 'border-brand-600 bg-brand-50/70 ring-2 ring-brand-500/20 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-sm text-slate-900 leading-snug">{g.name}</div>
                      {isSelected && (
                        <span className="inline-flex items-center rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-bold text-white flex-shrink-0">
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {g.sport} · {g.slotDurationMinutes} min
                      {g.surfaceType ? ` · ${g.surfaceType}` : ''}
                    </div>
                    <div className="mt-2 text-xs font-bold text-brand-700">
                      {g.startingPriceDisplay ? `from ${g.startingPriceDisplay}` : 'Dynamic pricing'}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {selectedGround ? (
            <>
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-slate-50/80 rounded-xl border border-slate-200/70 p-4">
                <DateSelector date={selectedDate} onChange={setSelectedDate} />
                <AvailabilityLegend />
              </div>

              {slotsLoading ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-brand-600 border-t-transparent mb-3" />
                  Loading live slots for {selectedGround.name}...
                </div>
              ) : slotsError ? (
                <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl p-4">
                  {slotsError}
                </div>
              ) : availability ? (
                <AvailabilityGrid
                  availability={availability}
                  groundId={selectedGround.groundId}
                  venueId={venueId}
                  minPricePaise={minPricePaise}
                  maxPricePaise={maxPricePaise}
                  openGameMode={openGameMode}
                  onClearPriceFilter={() => {
                    setMinPricePaise(undefined);
                    setMaxPricePaise(undefined);
                  }}
                  onSelectNextDay={handleJumpToTomorrow}
                  onSlotConflict={(msg) => {
                    setSlotsError(msg + ' — Availability has been refreshed.');
                    loadAvailability();
                  }}
                />
              ) : null}
            </>
          ) : (
            <p className="text-sm text-slate-400">Select a ground above to view available time slots.</p>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}
