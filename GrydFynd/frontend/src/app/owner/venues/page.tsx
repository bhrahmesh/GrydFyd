'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import { fetchTenantVenues } from '@/lib/api/venues';
import { Venue } from '@/types/venue';
import { TenantMembership } from '@/types/auth';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { resolveVenueCoverImage } from '@/lib/venueVisuals';
import {
  ArrowRightIcon,
  BuildingVenueIcon,
  MapPinIcon,
  PhoneIcon,
  PlusIcon,
} from '@/components/ui/Icons';
import { StatusPill } from '@/components/ui/StatusPill';

function VenuesContent() {
  const { user } = useAuth();
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [venues, setVenues] = useState<Venue[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const memberships: TenantMembership[] = useMemo(
    () => user?.memberships || [],
    [user?.memberships]
  );

  useEffect(() => {
    if (memberships.length > 0 && !selectedTenantId) {
      setSelectedTenantId(memberships[0].tenantId);
    }
  }, [memberships, selectedTenantId]);

  const loadVenues = useCallback(async (tenantId: string) => {
    setIsLoading(true);
    const res = await fetchTenantVenues(tenantId);
    if (res.ok && res.data) {
      setVenues(res.data);
    } else {
      setVenues([]);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    if (selectedTenantId) {
      loadVenues(selectedTenantId);
    }
  }, [selectedTenantId, loadVenues]);

  const activeTenant = memberships.find((m) => m.tenantId === selectedTenantId);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Header />
      <main className="flex-grow max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between pb-6 border-b border-slate-200 gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Link href="/owner/dashboard" className="text-brand-600 hover:underline font-medium">
                &larr; Owner Dashboard
              </Link>
              <span>/</span>
              <span className="font-semibold text-slate-800">Venues</span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 mt-1.5">
              Venues &amp; Sports Facilities
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Managing courts, operating hours, and pricing under {activeTenant?.businessName || 'your business'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {memberships.length > 1 && (
              <select
                value={selectedTenantId}
                onChange={(e) => setSelectedTenantId(e.target.value)}
                className="bg-white border border-slate-300 rounded-xl text-sm px-3.5 py-2 font-medium text-slate-700 shadow-xs"
              >
                {memberships.map((m) => (
                  <option key={m.tenantId} value={m.tenantId}>
                    {m.businessName}
                  </option>
                ))}
              </select>
            )}
            <Link
              href={
                memberships.length > 0
                  ? `/owner/venues/new?tenantId=${selectedTenantId}`
                  : '/owner/onboarding'
              }
              className="btn-primary inline-flex items-center gap-1.5 text-xs px-4 py-2.5 rounded-xl font-semibold shadow-sm"
            >
              <PlusIcon className="w-3.5 h-3.5" />
              {memberships.length > 0 ? 'Add New Venue' : 'Set Up Business First'}
            </Link>
          </div>
        </div>

        {/* Venues Grid */}
        <div className="mt-7">
          {memberships.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-12 text-center">
              <div className="w-12 h-12 bg-brand-50 text-brand-600 rounded-full flex items-center justify-center mx-auto mb-3">
                <BuildingVenueIcon className="w-6 h-6" />
              </div>
              <h3 className="text-base font-semibold text-slate-900">Complete Your Facility Profile First</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 mb-6">
                Register your turf business details once so you can add venues, courts, pricing, and go live to players.
              </p>
              <Link href="/owner/onboarding" className="btn-primary text-xs px-5 py-2.5 rounded-xl">
                Start Facility Setup &rarr;
              </Link>
            </div>
          ) : isLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-72 rounded-2xl bg-slate-200 animate-pulse" />
              ))}
            </div>
          ) : venues.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-12 text-center">
              <div className="w-12 h-12 bg-brand-50 text-brand-600 rounded-full flex items-center justify-center mx-auto mb-3">
                <BuildingVenueIcon className="w-6 h-6" />
              </div>
              <h3 className="text-base font-semibold text-slate-900">No Venues Created Yet</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 mb-6">
                Add your first sports facility to begin configuring courts, operating hours, and pricing rules.
              </p>
              <Link
                href={`/owner/venues/new?tenantId=${selectedTenantId}`}
                className="btn-primary text-xs px-4 py-2 rounded-xl"
              >
                Create First Venue
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {venues.map((venue) => (
                <div
                  key={venue.id}
                  className="group bg-white rounded-2xl border border-slate-200/80 shadow-xs hover:border-brand-300 hover:shadow-md transition-all flex flex-col justify-between overflow-hidden"
                >
                  <div>
                    <div className="relative h-36 bg-slate-900 overflow-hidden">
                      <img
                        src={resolveVenueCoverImage(
                          venue.coverImageUrl,
                          null,
                          venue.name,
                          venue.description
                        )}
                        alt={venue.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-slate-900/15 to-transparent" />
                      <div className="absolute top-3 left-3">
                        {venue.groundCount === 0 ? (
                          <span className="inline-flex items-center rounded-full bg-amber-50/95 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 shadow-sm">
                            Needs Ground
                          </span>
                        ) : venue.published && venue.venueStatus === 'ACTIVE' ? (
                          <span className="inline-flex items-center rounded-full bg-emerald-50/95 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-800 shadow-sm">
                            Live to Players
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-slate-100/95 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-700 shadow-sm">
                            Unpublished
                          </span>
                        )}
                      </div>
                      <div className="absolute top-3 right-3">
                        <StatusPill value={venue.venueStatus} className="shadow-sm bg-white/95" />
                      </div>
                      <div className="absolute bottom-3 left-3">
                        <span className="inline-flex items-center rounded-full bg-slate-950/75 backdrop-blur-xs px-2.5 py-0.5 text-[11px] font-semibold text-white">
                          {venue.groundCount} {venue.groundCount === 1 ? 'Ground / Court' : 'Grounds / Courts'}
                        </span>
                      </div>
                    </div>

                    <div className="p-5">
                      <h3 className="font-bold text-slate-900 text-base leading-snug">{venue.name}</h3>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                        {venue.description || 'Configure courts, operating hours, and booking rules.'}
                      </p>

                      <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
                        <p className="flex items-center gap-1.5">
                          <MapPinIcon className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                          <span className="truncate">{venue.addressLine1}, {venue.city}</span>
                        </p>
                        {venue.contactPhone && (
                          <p className="flex items-center gap-1.5">
                            <PhoneIcon className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                            <span>{venue.contactPhone}</span>
                          </p>
                        )}
                      </div>

                      {venue.amenities && venue.amenities.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {venue.amenities.slice(0, 3).map((a) => (
                            <span
                              key={a.id}
                              className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600"
                            >
                              {a.name}
                            </span>
                          ))}
                          {venue.amenities.length > 3 && (
                            <span className="px-1.5 py-0.5 text-[10px] text-slate-400">
                              +{venue.amenities.length - 3} more
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="px-5 py-3 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between">
                    <Link
                      href={`/owner/calendar`}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      View Schedule
                    </Link>
                    <Link
                      href={`/owner/venues/${venue.id}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-800"
                    >
                      Manage Facility
                      <ArrowRightIcon className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function VenuesPage() {
  return (
    <ProtectedRoute allowedRoles={['VENUE_OWNER', 'VENUE_MANAGER']}>
      <VenuesContent />
    </ProtectedRoute>
  );
}
