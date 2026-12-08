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
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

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
    <div className="min-h-screen flex flex-col bg-gray-50">
      <Header />
      <main className="flex-grow max-w-6xl w-full mx-auto px-4 py-8">
        <PageBreadcrumb
          items={[
            { label: 'Owner Portal', href: '/owner/dashboard' },
            { label: 'Venues & Facilities' },
          ]}
          backHref="/owner/dashboard"
          backLabel="Owner Dashboard"
        />
        <div className="flex flex-col md:flex-row md:items-center md:justify-between pb-6 border-b border-gray-200 gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              Venues & Sports Facilities
            </h1>
            <p className="text-xs text-gray-500">
              Managing locations under {activeTenant?.businessName || 'your business'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {memberships.length > 1 && (
              <select
                value={selectedTenantId}
                onChange={(e) => setSelectedTenantId(e.target.value)}
                className="bg-white border border-gray-300 rounded-lg text-sm px-3 py-2 font-medium text-gray-700 shadow-sm"
              >
                {memberships.map((m) => (
                  <option key={m.tenantId} value={m.tenantId}>
                    {m.businessName}
                  </option>
                ))}
              </select>
            )}
            <Link
              href={`/owner/venues/new?tenantId=${selectedTenantId}`}
              className="btn-primary text-xs px-4 py-2.5 rounded-lg font-medium shadow-sm"
            >
              + Add New Venue
            </Link>
          </div>
        </div>

        {/* Venues Grid */}
        <div className="mt-8">
          {isLoading ? (
            <div className="py-16 text-center text-sm text-gray-400">Loading venues...</div>
          ) : venues.length === 0 ? (
            <div className="bg-white border border-dashed border-gray-300 rounded-xl p-12 text-center">
              <div className="w-12 h-12 bg-brand-50 text-brand-600 rounded-full flex items-center justify-center mx-auto mb-3 font-bold text-lg">
                🏟️
              </div>
              <h3 className="text-base font-semibold text-gray-900">No Venues Created Yet</h3>
              <p className="text-xs text-gray-500 max-w-sm mx-auto mt-1 mb-6">
                Add your first sports facility to begin configuring courts, operating hours, and pricing rules.
              </p>
              <Link
                href={`/owner/venues/new?tenantId=${selectedTenantId}`}
                className="btn-primary text-xs px-4 py-2 rounded-lg"
              >
                Create First Venue
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {venues.map((venue) => (
                <div
                  key={venue.id}
                  className="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all flex flex-col justify-between overflow-hidden"
                >
                  <div className="p-5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold text-gray-900 text-lg">{venue.name}</h3>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                          venue.venueStatus === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-800'
                            : venue.venueStatus === 'MAINTENANCE'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {venue.venueStatus}
                      </span>
                    </div>

                    <p className="text-xs text-gray-500 mt-1 line-clamp-2">
                      {venue.description || 'No description provided.'}
                    </p>

                    <div className="mt-4 pt-3 border-t border-gray-100 space-y-1.5 text-xs text-gray-600">
                      <p className="flex items-center gap-1.5">
                        <span className="text-gray-400">📍</span> {venue.addressLine1}, {venue.city}
                      </p>
                      {venue.contactPhone && (
                        <p className="flex items-center gap-1.5">
                          <span className="text-gray-400">📞</span> {venue.contactPhone}
                        </p>
                      )}
                    </div>

                    {/* Amenities pills */}
                    {venue.amenities && venue.amenities.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1">
                        {venue.amenities.slice(0, 3).map((a) => (
                          <span
                            key={a.id}
                            className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-gray-100 text-gray-600"
                          >
                            {a.name}
                          </span>
                        ))}
                        {venue.amenities.length > 3 && (
                          <span className="px-1.5 py-0.5 text-[10px] text-gray-400">
                            +{venue.amenities.length - 3} more
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
                    <span className="text-xs font-semibold text-brand-700">
                      {venue.groundCount} {venue.groundCount === 1 ? 'Ground / Court' : 'Grounds / Courts'}
                    </span>
                    <Link
                      href={`/owner/venues/${venue.id}`}
                      className="text-xs font-semibold text-brand-600 hover:text-brand-800"
                    >
                      Manage &rarr;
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
