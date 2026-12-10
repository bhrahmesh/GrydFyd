'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { createGround, createPricingRule } from '@/lib/api/grounds';
import { fetchVenue } from '@/lib/api/venues';
import { fetchSports } from '@/lib/api/catalog';
import { Sport, Venue, GroundType } from '@/types/venue';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';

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
  const [hourlyRateRupees, setHourlyRateRupees] = useState('800');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSportChange = (nextSportId: string) => {
    setSportId(nextSportId);
    const chosen = sports.find((s) => s.id === nextSportId);
    if (!chosen) return;
    switch (chosen.code.toUpperCase()) {
      case 'BADMINTON':
      case 'TENNIS':
      case 'PICKLEBALL':
      case 'TABLE_TENNIS':
        setCapacity(4);
        break;
      case 'SQUASH':
        setCapacity(2);
        break;
      case 'BASKETBALL':
        setCapacity(10);
        break;
      case 'CRICKET':
        setCapacity(16);
        break;
      case 'FOOTBALL':
        setCapacity(14);
        break;
      default:
        setCapacity(12);
    }
  };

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

    const parsedRate = parseFloat(hourlyRateRupees);
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      setError('Please enter a valid hourly rate in ₹ (greater than 0).');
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

      if (res.ok && res.data) {
        const pricePaise = Math.round(parsedRate * 100);
        await createPricingRule(res.data.id, {
          ruleName: 'Standard Hourly Rate',
          ruleType: 'REGULAR',
          dayOfWeek: null,
          startTime: '06:00',
          endTime: '23:00',
          pricePaise,
          priority: 0,
        });
        router.push(`/owner/venues/${venueId}?launched=1`);
      } else if (!res.ok) {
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
        <div className="mb-6">
          <Link href={`/owner/venues/${venueId}`} className="text-xs text-brand-600 hover:underline">
            &larr; Back to {venue?.name || 'Venue'}
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-2">Add Ground / Court</h1>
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
                onChange={(e) => handleSportChange(e.target.value)}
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                <label htmlFor="hourlyRateRupees" className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Standard Hourly Rate (&#8377;) *
                </label>
                <input
                  id="hourlyRateRupees"
                  type="number"
                  min={1}
                  step="50"
                  required
                  value={hourlyRateRupees}
                  onChange={(e) => setHourlyRateRupees(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  Applies daily (6 AM – 11 PM); customize peak/weekend pricing anytime.
                </p>
              </div>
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
