'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { createGround } from '@/lib/api/grounds';
import { fetchVenue } from '@/lib/api/venues';
import { fetchSports } from '@/lib/api/catalog';
import { Sport, Venue, GroundType } from '@/types/venue';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

function NewGroundContent() {
  const router = useRouter();
  const params = useParams();
  const venueId = params.venueId as string;

  const [venue, setVenue] = useState<Venue | null>(null);
  const [sports, setSports] = useState<Sport[]>([]);
  const [name, setName] = useState('');
  const [sportId, setSportId] = useState('');
  const [description, setDescription] = useState('');
  const [groundType, setGroundType] = useState<GroundType>('OUTDOOR');
  const [surfaceType, setSurfaceType] = useState('Artificial Turf');
  const [capacity, setCapacity] = useState(14);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    Promise.all([fetchVenue(venueId), fetchSports()]).then(([vRes, sRes]) => {
      if (vRes.ok && vRes.data) setVenue(vRes.data);
      if (sRes.ok && sRes.data) {
        setSports(sRes.data);
        if (sRes.data.length > 0) setSportId(sRes.data[0].id);
      }
    });
  }, [venueId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sportId) {
      setError('Please select a sport.');
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const res = await createGround(venueId, {
        name,
        sportId,
        description: description || undefined,
        groundType,
        surfaceType: surfaceType || undefined,
        capacity,
      });

      if (res.ok) {
        router.push(`/owner/grounds/${res.data.id}`);
      } else {
        setError(res.error || 'Failed to create ground.');
      }
    } catch {
      setError('An unexpected error occurred.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      <Header />
      <main className="flex-grow max-w-2xl w-full mx-auto px-4 py-8">
        <PageBreadcrumb
          items={[
            { label: 'Owner Portal', href: '/owner/dashboard' },
            { label: 'Venues', href: '/owner/venues' },
            { label: venue?.name || 'Venue', href: `/owner/venues/${venueId}` },
            { label: 'Add Ground / Court' },
          ]}
          backHref={`/owner/venues/${venueId}`}
          backLabel={`Back to ${venue?.name || 'Venue'}`}
        />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Add Ground / Court</h1>
          <p className="text-xs text-gray-500">
            Define a pitch, court, or swimming pool for bookings under this venue.
          </p>
        </div>

        <div className="bg-white p-6 sm:p-8 rounded-xl border border-gray-200 shadow-sm">
          {error && (
            <div className="mb-6 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="name" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                Ground Name *
              </label>
              <input
                id="name"
                type="text"
                required
                placeholder="e.g. Pitch A (7v7 Football Turf)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div>
              <label htmlFor="sportId" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                Supported Sport *
              </label>
              <select
                id="sportId"
                value={sportId}
                onChange={(e) => setSportId(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              >
                {sports.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="groundType" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Enclosure Type
                </label>
                <select
                  id="groundType"
                  value={groundType}
                  onChange={(e) => setGroundType(e.target.value as GroundType)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                >
                  <option value="OUTDOOR">OUTDOOR (Open Sky)</option>
                  <option value="INDOOR">INDOOR (Air Conditioned / Hall)</option>
                  <option value="COVERED">COVERED (Roof Shed)</option>
                </select>
              </div>

              <div>
                <label htmlFor="surfaceType" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Playing Surface
                </label>
                <input
                  id="surfaceType"
                  type="text"
                  placeholder="e.g. Artificial Turf / Synthetic / Wooden"
                  value={surfaceType}
                  onChange={(e) => setSurfaceType(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="capacity" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                Maximum Player Capacity *
              </label>
              <input
                id="capacity"
                type="number"
                min={1}
                max={100}
                required
                value={capacity}
                onChange={(e) => setCapacity(parseInt(e.target.value, 10))}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div>
              <label htmlFor="description" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                Description & Dimension Details
              </label>
              <textarea
                id="description"
                rows={2}
                placeholder="e.g. Dimensions 100ft x 60ft, 50mm monofilament turf yarn..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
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
                {isSubmitting ? 'Adding Ground...' : 'Add Ground'}
              </button>
            </div>
          </form>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function NewGroundPage() {
  return (
    <ProtectedRoute allowedRoles={['VENUE_OWNER', 'VENUE_MANAGER']}>
      <NewGroundContent />
    </ProtectedRoute>
  );
}
