'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { fetchVenue, updateVenue } from '@/lib/api/venues';
import { fetchAmenities } from '@/lib/api/catalog';
import { Amenity, Venue } from '@/types/venue';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

function EditVenueContent() {
  const router = useRouter();
  const params = useParams();
  const venueId = params.venueId as string;

  const [venue, setVenue] = useState<Venue | null>(null);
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
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    Promise.all([fetchVenue(venueId), fetchAmenities()]).then(([vRes, aRes]) => {
      if (vRes.ok && vRes.data) {
        const v = vRes.data;
        setVenue(v);
        setName(v.name);
        setDescription(v.description || '');
        setAddressLine1(v.addressLine1);
        setAddressLine2(v.addressLine2 || '');
        setCity(v.city);
        setState(v.state);
        setPostalCode(v.postalCode);
        setContactPhone(v.contactPhone || '');
        setContactEmail(v.contactEmail || '');
        setSelectedAmenityIds(v.amenities?.map((a) => a.id) || []);
      } else if (!vRes.ok) {
        setError(vRes.error || 'Failed to load venue details.');
      } else {
        setError('Failed to load venue details.');
      }
      if (aRes.ok && aRes.data) {
        setAvailableAmenities(aRes.data);
      }
      setIsLoading(false);
    });
  }, [venueId]);

  const toggleAmenity = (id: string) => {
    setSelectedAmenityIds((prev) =>
      prev.includes(id) ? prev.filter((aId) => aId !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await updateVenue(venueId, {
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
        router.push(`/owner/venues/${venueId}`);
      } else {
        setError(res.error || 'Failed to update venue.');
      }
    } catch {
      setError('An unexpected error occurred.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-sm text-gray-400">Loading venue...</p>
      </div>
    );
  }

  if (!venue) {
    return (
      <div className="min-h-screen flex flex-col bg-gray-50">
        <Header />
        <main className="flex-grow max-w-2xl w-full mx-auto px-4 py-12 text-center space-y-4">
          <p className="text-sm text-red-600">{error || 'Venue not found.'}</p>
          <Link href="/owner/venues" className="inline-block text-xs font-medium text-brand-600 hover:underline">
            &larr; Back to Venues
          </Link>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      <Header />
      <main className="flex-grow max-w-3xl w-full mx-auto px-4 py-8">
        <PageBreadcrumb
          items={[
            { label: 'Owner Portal', href: '/owner/dashboard' },
            { label: 'Venues', href: '/owner/venues' },
            { label: venue.name || 'Venue', href: `/owner/venues/${venueId}` },
            { label: 'Edit Details' },
          ]}
          backHref={`/owner/venues/${venueId}`}
          backLabel="Back to Venue"
        />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Edit Venue Details</h1>
        </div>

        <div className="bg-white p-6 sm:p-8 rounded-xl border border-gray-200 shadow-sm">
          {error && (
            <div className="mb-6 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label htmlFor="name" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                Venue Name *
              </label>
              <input
                id="name"
                type="text"
                required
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
                  value={addressLine1}
                  onChange={(e) => setAddressLine1(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label htmlFor="addressLine2" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Address Line 2
                </label>
                <input
                  id="addressLine2"
                  type="text"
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
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="contactPhone" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Contact Phone
                </label>
                <input
                  id="contactPhone"
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label htmlFor="contactEmail" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Contact Email
                </label>
                <input
                  id="contactEmail"
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </div>

            {/* Amenities */}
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
              <Link href={`/owner/venues/${venueId}`} className="text-xs font-medium text-gray-500 hover:text-gray-800">
                Cancel
              </Link>
              <button
                type="submit"
                disabled={isSubmitting}
                className="btn-primary text-xs px-6 py-2.5 rounded-lg font-medium shadow-sm"
              >
                {isSubmitting ? 'Updating Venue...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function EditVenuePage() {
  return (
    <ProtectedRoute allowedRoles={['VENUE_OWNER', 'VENUE_MANAGER']}>
      <EditVenueContent />
    </ProtectedRoute>
  );
}
