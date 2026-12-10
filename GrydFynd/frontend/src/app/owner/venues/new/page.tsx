'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import { createVenue } from '@/lib/api/venues';
import { fetchAmenities } from '@/lib/api/catalog';
import { Amenity } from '@/types/venue';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';

function NewVenueContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();

  const memberships: { tenantId: string; businessName: string }[] = React.useMemo(
    () => user?.memberships || [],
    [user?.memberships]
  );
  const queryTenantId = searchParams.get('tenantId') || '';

  const [tenantId, setTenantId] = useState(
    queryTenantId || (memberships.length > 0 ? memberships[0].tenantId : '')
  );

  useEffect(() => {
    if (!tenantId) {
      const next = queryTenantId || (memberships.length > 0 ? memberships[0].tenantId : '');
      if (next) setTenantId(next);
    }
  }, [tenantId, queryTenantId, memberships]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [addressLine2, setAddressLine2] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [availableAmenities, setAvailableAmenities] = useState<Amenity[]>([]);
  const [selectedAmenityIds, setSelectedAmenityIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    fetchAmenities().then((res) => {
      if (res.ok && res.data) {
        setAvailableAmenities(res.data);
      }
    });
  }, []);

  const toggleAmenity = (id: string) => {
    setSelectedAmenityIds((prev) =>
      prev.includes(id) ? prev.filter((aId) => aId !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenantId) {
      setError('Please select an active tenant facility.');
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const res = await createVenue(tenantId, {
        name,
        description: description || undefined,
        addressLine1,
        addressLine2: addressLine2 || undefined,
        city,
        state,
        postalCode,
        contactPhone: contactPhone || undefined,
        contactEmail: contactEmail || undefined,
        amenityIds: selectedAmenityIds,
      });

      if (res.ok) {
        router.push(`/owner/venues/${res.data.id}`);
      } else {
        setError(res.error || 'Failed to create venue.');
      }
    } catch {
      setError('An unexpected network error occurred.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      <Header />
      <main className="flex-grow max-w-3xl w-full mx-auto px-4 py-8">
        <div className="mb-6">
          <Link href="/owner/venues" className="text-xs text-brand-600 hover:underline">
            &larr; Back to Venues
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-2">Add New Sports Facility (Venue)</h1>
          <p className="text-xs text-gray-500">
            A venue represents a physical sports center or turf park containing one or more grounds/courts.
          </p>
        </div>

        <div className="bg-white p-6 sm:p-8 rounded-xl border border-gray-200 shadow-sm">
          {memberships.length === 0 ? (
            <div className="py-8 text-center space-y-3">
              <h2 className="text-base font-bold text-gray-900">Business Profile Required First</h2>
              <p className="text-xs text-gray-600 max-w-md mx-auto">
                Register your turf business name and city before creating your first venue.
              </p>
              <Link href="/owner/onboarding" className="btn-primary inline-block text-xs px-5 py-2.5 rounded-lg font-medium">
                Complete Business Setup &rarr;
              </Link>
            </div>
          ) : (
          <>
          {error && (
            <div className="mb-6 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            {memberships.length > 1 && (
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Assign To Business Facility *
                </label>
                <select
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                >
                  {memberships.map((m) => (
                    <option key={m.tenantId} value={m.tenantId}>
                      {m.businessName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="name" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                Venue Name *
              </label>
              <input
                id="name"
                type="text"
                required
                placeholder="e.g. Smash & Score Turf - Indiranagar"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div>
              <label htmlFor="description" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                Description
              </label>
              <textarea
                id="description"
                rows={3}
                placeholder="Describe your arena, surface quality, lighting, and amenities..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="addressLine1" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Address Line 1 *
                </label>
                <input
                  id="addressLine1"
                  type="text"
                  required
                  placeholder="100 Feet Road, 12th Main"
                  value={addressLine1}
                  onChange={(e) => setAddressLine1(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label htmlFor="addressLine2" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Address Line 2 (Optional)
                </label>
                <input
                  id="addressLine2"
                  type="text"
                  placeholder="Near Metro Station"
                  value={addressLine2}
                  onChange={(e) => setAddressLine2(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="city" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  City *
                </label>
                <input
                  id="city"
                  type="text"
                  required
                  placeholder="Bengaluru"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label htmlFor="state" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  State *
                </label>
                <input
                  id="state"
                  type="text"
                  required
                  placeholder="Karnataka"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label htmlFor="postalCode" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Postal Code *
                </label>
                <input
                  id="postalCode"
                  type="text"
                  required
                  placeholder="560038"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="contactPhone" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Venue Contact Phone
                </label>
                <input
                  id="contactPhone"
                  type="tel"
                  placeholder="+91 9876543210"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label htmlFor="contactEmail" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Venue Contact Email
                </label>
                <input
                  id="contactEmail"
                  type="email"
                  placeholder="indiranagar@turf.com"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </div>

            {/* Amenities selection */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 uppercase mb-2">
                Available Amenities
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {availableAmenities.map((amenity) => {
                  const isChecked = selectedAmenityIds.includes(amenity.id);
                  return (
                    <button
                      type="button"
                      key={amenity.id}
                      onClick={() => toggleAmenity(amenity.id)}
                      className={`p-2.5 rounded-lg border text-xs font-medium text-left flex items-center justify-between transition-colors ${
                        isChecked
                          ? 'bg-brand-50 border-brand-500 text-brand-800'
                          : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      <span>{amenity.name}</span>
                      <span className="text-xs">{isChecked ? '✓' : '+'}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-gray-100 flex items-center justify-between">
              <Link href="/owner/venues" className="text-xs font-medium text-gray-500 hover:text-gray-800">
                Cancel
              </Link>
              <button
                type="submit"
                disabled={isSubmitting}
                className="btn-primary text-xs px-6 py-2.5 rounded-lg font-medium shadow-sm"
              >
                {isSubmitting ? 'Creating Venue...' : 'Save Venue'}
              </button>
            </div>
          </form>
          </>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function NewVenuePage() {
  return (
    <ProtectedRoute allowedRoles={['VENUE_OWNER', 'VENUE_MANAGER']}>
      <NewVenueContent />
    </ProtectedRoute>
  );
}
