'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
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
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

function formatDateParam(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export default function VenueDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { isAuthenticated } = useAuthContext();
  const venueId = params?.venueId as string;

  const [venue, setVenue] = useState<VenueDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedGround, setSelectedGround] = useState<PublicGroundDto | null>(null);
  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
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
          const urlGroundId =
            typeof window !== 'undefined'
              ? new URLSearchParams(window.location.search).get('groundId')
              : null;
          const matched = urlGroundId
            ? data.grounds.find((g) => g.groundId === urlGroundId)
            : null;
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

  const handleSelectGround = (ground: PublicGroundDto, shouldScroll = false) => {
    setSelectedGround(ground);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('groundId', ground.groundId);
      window.history.replaceState({}, '', url.toString());
    }
    if (shouldScroll && typeof document !== 'undefined') {
      document.getElementById('slot-booking-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
            <span className="text-5xl">🏟️</span>
            <p className="mt-4 font-semibold text-slate-700">{error || 'Venue not found'}</p>
            <Link href="/search" className="inline-block mt-4 btn-secondary text-sm px-6 py-2">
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
        <PageBreadcrumb
          items={[
            { label: 'Find Venues', href: '/search' },
            { label: venue.venueName },
          ]}
          backHref="/search"
          backLabel="Back to Find Venues"
        />

        {/* Cover image */}
        <div className="relative h-72 rounded-2xl overflow-hidden bg-gradient-to-br from-brand-100 to-brand-200 mb-6 shadow-md border border-slate-200/70 group">
          {venue.coverImageUrl && !imgError ? (
            <img
              src={venue.coverImageUrl}
              alt={venue.venueName}
              onError={() => setImgError(true)}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-500 ease-out"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <span className="text-7xl">🏟️</span>
            </div>
          )}
        </div>

        {/* Top overview & Ground Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          <div className="lg:col-span-2 space-y-6">
            <div>
              <h1 className="text-3xl font-bold text-slate-900">{venue.venueName}</h1>
              <p className="text-slate-500 mt-1.5 text-sm">
                📍 {venue.addressLine1}, {venue.city}, {venue.state}
              </p>
              {venue.contactPhone && (
                <p className="text-slate-500 text-sm mt-0.5">📞 {venue.contactPhone}</p>
              )}
            </div>

            {venue.description && (
              <p className="text-slate-600 leading-relaxed text-sm sm:text-base">{venue.description}</p>
            )}

            {/* Sports */}
            {venue.supportedSports.length > 0 && (
              <div>
                <h3 className="font-semibold text-slate-900 mb-2 text-sm uppercase tracking-wider">Sports</h3>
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

            {/* Amenities */}
            {venue.amenities.length > 0 && (
              <div>
                <h3 className="font-semibold text-slate-900 mb-2 text-sm uppercase tracking-wider">Amenities</h3>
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

            {/* Interactive Grounds Grid */}
            {venue.grounds.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-lg font-bold text-slate-900">
                    Select a Ground ({venue.grounds.length})
                  </h2>
                  <span className="text-xs text-slate-500">Click any ground to load its live slots</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {venue.grounds.map((g) => {
                    const isSelected = selectedGround?.groundId === g.groundId;
                    return (
                      <div
                        key={g.groundId}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectGround(g, true)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectGround(g, true);
                          }
                        }}
                        className={`cursor-pointer rounded-2xl border p-4 transition-all duration-200 ${
                          isSelected
                            ? 'border-brand-500 bg-brand-50/70 shadow-md ring-2 ring-brand-500/20'
                            : 'border-slate-200 bg-white hover:border-brand-300 hover:shadow-md hover:-translate-y-0.5'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-bold text-sm text-slate-900">{g.name}</div>
                          {isSelected && (
                            <span className="inline-flex items-center rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-bold text-white flex-shrink-0">
                              Selected
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-1">
                          {g.sport} · {g.slotDurationMinutes} min slots
                          {g.surfaceType ? ` · ${g.surfaceType}` : ''}
                        </div>
                        <div className="mt-3 pt-2.5 border-t border-slate-200/70 flex items-center justify-between gap-2">
                          {g.startingPriceDisplay ? (
                            <span className="text-xs font-bold text-brand-700">
                              from {g.startingPriceDisplay}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Dynamic pricing</span>
                          )}
                          <Link
                            href={`/venues/${venueId}/availability?groundId=${g.groundId}`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-xs font-semibold text-blue-600 hover:text-blue-800 hover:underline"
                          >
                            Open Ground Page →
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Right: Quick Action & Booking Summary Card */}
          <div>
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sticky top-20 space-y-4">
              <div>
                <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand-50 text-brand-700 border border-brand-200/70">
                  Instant Online Booking
                </span>
                <h3 className="font-bold text-slate-900 text-lg mt-2">Reserve a Slot</h3>
              </div>

              {!isAuthenticated && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">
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
                  to lock a slot &amp; complete payment. Browsing is always free.
                </div>
              )}

              {selectedGround ? (
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-1.5 text-xs">
                  <div className="text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                    Active Ground
                  </div>
                  <div className="font-bold text-sm text-slate-900">{selectedGround.name}</div>
                  <div className="text-slate-600">
                    {selectedGround.sport} · {selectedGround.slotDurationMinutes} min duration
                  </div>
                  {selectedGround.startingPriceDisplay && (
                    <div className="text-brand-700 font-semibold">
                      Starting from {selectedGround.startingPriceDisplay}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-400">No grounds available at this venue.</p>
              )}

              <div className="space-y-2.5 pt-1">
                <a
                  href="#slot-booking-panel"
                  className="btn-primary w-full text-center text-sm"
                >
                  Choose Date &amp; Time Slot ↓
                </a>
                {selectedGround && (
                  <Link
                    href={`/venues/${venueId}/availability?groundId=${selectedGround.groundId}`}
                    className="btn-secondary w-full text-center text-xs"
                  >
                    Open Dedicated Ground View ↗
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Full-Width Dynamic Slot Booking Section */}
        <section
          id="slot-booking-panel"
          className="scroll-mt-20 bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-7 space-y-6"
        >
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-100 pb-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                Book a Slot{selectedGround ? ` — ${selectedGround.name}` : ''}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Live slot timings &amp; dynamic pricing (Morning, Standard, Evening Peak &amp; Weekend rates). Click any green slot to reserve.
              </p>
            </div>

            {selectedGround && (
              <Link
                href={`/venues/${venueId}/availability?groundId=${selectedGround.groundId}`}
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline whitespace-nowrap"
              >
                Full Screen Schedule ↗
              </Link>
            )}
          </div>

          {/* Ground switcher pills inside slot section */}
          {venue.grounds.length > 1 && (
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Switch ground">
              {venue.grounds.map((g) => {
                const active = selectedGround?.groundId === g.groundId;
                return (
                  <button
                    key={g.groundId}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectGround(g, false)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all duration-150 ${
                      active
                        ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-brand-300 hover:bg-white'
                    }`}
                  >
                    {g.name} ({g.sport})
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
