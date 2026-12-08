'use client';

import React, { Suspense, useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { fetchPublicVenue, VenueDetailDto, PublicGroundDto } from '@/lib/api/discovery';
import { fetchGroundAvailability } from '@/lib/api/availability';
import { GroundAvailabilityResponse } from '@/types/availability';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { AvailabilityGrid } from '@/components/availability/AvailabilityGrid';
import { AvailabilityLegend } from '@/components/availability/AvailabilityLegend';
import { DateSelector } from '@/components/availability/DateSelector';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

function PublicVenueAvailabilityContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const venueId = params.venueId as string;
  const requestedGroundId = searchParams.get('groundId');

  const [venue, setVenue] = useState<VenueDetailDto | null>(null);
  const [grounds, setGrounds] = useState<PublicGroundDto[]>([]);
  const [selectedGroundId, setSelectedGroundId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  });
  const [availability, setAvailability] = useState<GroundAvailabilityResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSlotLoading, setIsSlotLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function init() {
      setIsLoading(true);
      setError(null);
      try {
        const publicVenue = await fetchPublicVenue(venueId);
        setVenue(publicVenue);
        const active = publicVenue.grounds || [];
        setGrounds(active);
        if (active.length > 0) {
          const matched = requestedGroundId
            ? active.find((g) => g.groundId === requestedGroundId)
            : null;
          setSelectedGroundId((matched || active[0]).groundId);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Venue not found or unavailable.');
      } finally {
        setIsLoading(false);
      }
    }
    if (venueId) {
      init();
    }
  }, [venueId, requestedGroundId]);

  const formatDateParam = (d: Date): string => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const loadAvailability = useCallback(async () => {
    if (!selectedGroundId) return;
    setIsSlotLoading(true);
    setError(null);
    const dateStr = formatDateParam(selectedDate);
    const res = await fetchGroundAvailability(selectedGroundId, dateStr);
    if (res.ok && res.data) {
      setAvailability(res.data);
    } else if (!res.ok) {
      setError(res.error || 'Failed to load availability');
      setAvailability(null);
    }
    setIsSlotLoading(false);
  }, [selectedGroundId, selectedDate]);

  useEffect(() => {
    loadAvailability();
  }, [loadAvailability]);

  const handleJumpToTomorrow = () => {
    const tmr = new Date();
    tmr.setHours(0, 0, 0, 0);
    tmr.setDate(tmr.getDate() + 1);
    setSelectedDate(tmr);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <Header />
      <main className="flex-1 py-8 animate-fade-up">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <PageBreadcrumb
            items={[
              { label: 'Find Venues', href: '/search' },
              { label: venue ? venue.venueName : 'Venue Overview', href: `/venues/${venueId}` },
              { label: 'Bookings & Availability' },
            ]}
            backHref={`/venues/${venueId}`}
            backLabel={venue ? venue.venueName : 'Venue Overview'}
          />

          <div className="mb-6">
            <h1 className="text-3xl font-extrabold text-slate-900">
              {venue ? venue.venueName : 'Sports Facility'} — Bookings &amp; Availability
            </h1>
            {venue && (
              <p className="mt-1 text-sm text-slate-600">
                {venue.addressLine1}, {venue.city}, {venue.state}
              </p>
            )}
          </div>

          {isLoading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500 shadow-sm">
              Loading facility details...
            </div>
          ) : grounds.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-500 shadow-sm">
              <p className="text-base font-medium text-slate-700">No bookable courts or grounds currently available.</p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Ground quick tabs + selector */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                <div className="flex flex-wrap gap-2">
                  {grounds.map((g) => {
                    const active = g.groundId === selectedGroundId;
                    return (
                      <button
                        key={g.groundId}
                        type="button"
                        onClick={() => setSelectedGroundId(g.groundId)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all ${
                          active
                            ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-brand-300 hover:bg-white'
                        }`}
                      >
                        {g.name} ({g.sport || 'Sport'})
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col gap-4 border-t border-slate-100 pt-4 md:flex-row md:items-center md:justify-between">
                  <div className="flex items-center gap-3">
                    <label htmlFor="publicGroundSelect" className="text-sm font-semibold text-slate-700">
                      Select Court/Ground:
                    </label>
                    <select
                      id="publicGroundSelect"
                      value={selectedGroundId}
                      onChange={(e) => setSelectedGroundId(e.target.value)}
                      className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-800 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                    >
                      {grounds.map((g) => (
                        <option key={g.groundId} value={g.groundId}>
                          {g.name} ({g.sport || 'Sport'})
                        </option>
                      ))}
                    </select>
                  </div>

                  <DateSelector date={selectedDate} onChange={(d) => setSelectedDate(d)} />
                </div>
              </div>

              {/* Legend */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <AvailabilityLegend />
              </div>

              {/* Grid */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                {isSlotLoading ? (
                  <div className="py-12 text-center text-slate-500">
                    <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-brand-600 border-t-transparent mb-3" />
                    Finding available slots...
                  </div>
                ) : error ? (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-sm text-red-700">
                    {error}
                  </div>
                ) : availability ? (
                  <div>
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <h2 className="text-lg font-bold text-slate-900">{availability.groundName}</h2>
                        <p className="text-xs text-slate-500">
                          All times shown in {availability.timezone}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-bold text-brand-700">
                          {availability.availableSlots}
                        </span>
                        <span className="text-sm text-slate-500"> / {availability.totalSlots} Slots Open</span>
                      </div>
                    </div>
                    <AvailabilityGrid
                      availability={availability}
                      groundId={selectedGroundId}
                      venueId={venueId}
                      onSelectNextDay={handleJumpToTomorrow}
                      onSlotConflict={(msg) => {
                        setError(msg + ' — Availability has been refreshed.');
                        loadAvailability();
                      }}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function PublicVenueAvailabilityPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
          Loading ground availability...
        </div>
      }
    >
      <PublicVenueAvailabilityContent />
    </Suspense>
  );
}
