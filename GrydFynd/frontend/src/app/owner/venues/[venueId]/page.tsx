'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { fetchVenue, updateVenueStatus, fetchOperatingHours, setOperatingHours } from '@/lib/api/venues';
import { fetchVenueGrounds } from '@/lib/api/grounds';
import { Venue, Ground, OperatingHours, VenueStatus } from '@/types/venue';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function VenueDetailContent() {
  const params = useParams();
  const venueId = params.venueId as string;
  const router = useRouter();

  const [venue, setVenue] = useState<Venue | null>(null);
  const [grounds, setGrounds] = useState<Ground[]>([]);
  const [operatingHours, setOperatingHoursState] = useState<OperatingHours[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [scheduleState, setScheduleState] = useState<
    Array<{ dayOfWeek: number; openTime: string; closeTime: string; closed: boolean }>
  >([]);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);
  const [scheduleMessage, setScheduleMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    const [venueRes, groundsRes, opHoursRes] = await Promise.all([
      fetchVenue(venueId),
      fetchVenueGrounds(venueId),
      fetchOperatingHours(venueId),
    ]);

    if (venueRes.ok && venueRes.data) {
      setVenue(venueRes.data);
    } else if (!venueRes.ok) {
      setLoadError(venueRes.error || 'Failed to load venue details.');
    } else {
      setLoadError('Failed to load venue details.');
    }
    if (groundsRes.ok && groundsRes.data) {
      setGrounds(groundsRes.data);
    }
    if (opHoursRes.ok && opHoursRes.data) {
      setOperatingHoursState(opHoursRes.data);
      // Map to initial schedule state
      const initialSchedule = [1, 2, 3, 4, 5, 6, 7].map((day) => {
        const found = opHoursRes.data.find((oh) => oh.dayOfWeek === day);
        return {
          dayOfWeek: day,
          openTime: found ? found.openTime.substring(0, 5) : '06:00',
          closeTime: found ? found.closeTime.substring(0, 5) : '23:00',
          closed: found ? found.closed : false,
        };
      });
      setScheduleState(initialSchedule);
    } else {
      // Default 7 days
      setScheduleState(
        [1, 2, 3, 4, 5, 6, 7].map((day) => ({
          dayOfWeek: day,
          openTime: '06:00',
          closeTime: '23:00',
          closed: false,
        }))
      );
    }
    setIsLoading(false);
  }, [venueId]);

  useEffect(() => {
    if (venueId) {
      loadData();
    }
  }, [venueId, loadData]);

  const handleStatusChange = async (newStatus: VenueStatus) => {
    if (!venue) return;
    const res = await updateVenueStatus(venue.id, newStatus);
    if (res.ok && res.data) {
      setVenue(res.data);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSchedule(true);
    setScheduleMessage(null);

    const res = await setOperatingHours(venueId, scheduleState);
    if (res.ok) {
      setOperatingHoursState(res.data);
      setScheduleMessage({ type: 'success', text: 'Operating schedule saved successfully!' });
    } else {
      setScheduleMessage({ type: 'error', text: res.error || 'Failed to save schedule.' });
    }
    setIsSavingSchedule(false);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-sm text-gray-500">Loading venue details...</p>
      </div>
    );
  }

  if (loadError || !venue) {
    return (
      <div className="min-h-screen flex flex-col bg-gray-50">
        <Header />
        <main className="flex-grow max-w-2xl w-full mx-auto px-4 py-12 text-center space-y-4">
          <p className="text-sm text-red-600">{loadError || 'Venue not found.'}</p>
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
      <main className="flex-grow max-w-6xl w-full mx-auto px-4 py-8">
        <PageBreadcrumb
          items={[
            { label: 'Owner Portal', href: '/owner/dashboard' },
            { label: 'Venues', href: '/owner/venues' },
            { label: venue.name },
          ]}
          backHref="/owner/venues"
          backLabel="Back to Venues"
        />
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-gray-900">{venue.name}</h1>
              <span
                className={`px-2.5 py-0.5 rounded text-xs font-bold uppercase tracking-wider ${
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
            <p className="text-xs text-gray-500 mt-0.5">
              Slug: <span className="font-mono">{venue.slug}</span> | Facility: {venue.tenantBusinessName}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={venue.venueStatus}
              onChange={(e) => handleStatusChange(e.target.value as VenueStatus)}
              className="bg-white border border-gray-300 text-xs rounded-lg px-2.5 py-2 font-medium text-gray-700 shadow-sm"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="MAINTENANCE">MAINTENANCE</option>
              <option value="INACTIVE">INACTIVE</option>
              <option value="DRAFT">DRAFT</option>
            </select>
            <Link
              href="/owner/calendar"
              className="bg-brand-600 text-white text-xs px-3.5 py-2 rounded-lg font-medium hover:bg-brand-700 shadow-sm"
            >
              🗓️ Unified Calendar
            </Link>
            <Link
              href={`/owner/venues/${venue.id}/availability`}
              className="bg-green-600 text-white text-xs px-3.5 py-2 rounded-lg font-medium hover:bg-green-700 shadow-sm"
            >
              📅 View Availability
            </Link>
            <Link
              href={`/owner/venues/${venue.id}/edit`}
              className="btn-secondary text-xs px-3.5 py-2 rounded-lg font-medium"
            >
              Edit Details
            </Link>
          </div>
        </div>

        {/* Venue Info Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm md:col-span-2">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Location & Contact</h3>
            <p className="text-sm font-medium text-gray-800">
              {venue.addressLine1}{venue.addressLine2 ? `, ${venue.addressLine2}` : ''}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">
              {venue.city}, {venue.state} — {venue.postalCode}
            </p>
            <div className="mt-4 pt-3 border-t border-gray-100 flex flex-wrap gap-4 text-xs text-gray-600">
              {venue.contactPhone && <span>📞 {venue.contactPhone}</span>}
              {venue.contactEmail && <span>✉️ {venue.contactEmail}</span>}
              <span>🕒 Timezone: {venue.timezone}</span>
            </div>
          </div>

          <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">
              Amenities ({venue.amenities?.length || 0})
            </h3>
            {venue.amenities && venue.amenities.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {venue.amenities.map((a) => (
                  <span
                    key={a.id}
                    className="px-2 py-0.5 rounded-full text-xs font-medium bg-brand-50 text-brand-700 border border-brand-200"
                  >
                    {a.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-400 italic">No amenities specified.</p>
            )}
          </div>
        </div>

        {/* Grounds Section */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm mb-8 overflow-hidden">
          <div className="p-6 border-b border-gray-100 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-gray-900">Grounds & Courts ({grounds.length})</h2>
              <p className="text-xs text-gray-500">Independently bookable playing spaces under this venue</p>
            </div>
            <Link
              href={`/owner/venues/${venue.id}/grounds/new`}
              className="btn-primary text-xs px-4 py-2 rounded-lg font-medium"
            >
              + Add Ground / Court
            </Link>
          </div>

          {grounds.length === 0 ? (
            <div className="p-8 text-center text-sm text-gray-400">
              No grounds configured yet. Click &ldquo;+ Add Ground / Court&rdquo; to add your first pitch or court.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 uppercase font-medium">
                  <tr>
                    <th className="py-3 px-4">Ground Name</th>
                    <th className="py-3 px-4">Sport</th>
                    <th className="py-3 px-4">Type & Surface</th>
                    <th className="py-3 px-4">Capacity</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Pricing Rules</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {grounds.map((g) => (
                    <tr key={g.id} className="hover:bg-gray-50">
                      <td className="py-3 px-4 font-semibold text-gray-900">{g.name}</td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded font-medium">
                          {g.sport.name}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-gray-600">
                        {g.groundType} &bull; {g.surfaceType || 'Standard'}
                      </td>
                      <td className="py-3 px-4 text-gray-600">{g.capacity} players</td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded font-medium ${
                            g.groundStatus === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800'
                              : g.groundStatus === 'MAINTENANCE'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {g.groundStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-brand-600 font-semibold">
                          {g.activePricingRuleCount} active
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Link
                          href={`/owner/grounds/${g.id}`}
                          className="text-brand-600 hover:text-brand-800 font-semibold"
                        >
                          Configure Pricing &rarr;
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Operating Hours Weekly Editor */}
        <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
          <div className="mb-4">
            <h2 className="text-lg font-bold text-gray-900">Weekly Operating Hours</h2>
            <p className="text-xs text-gray-500">Configure standard opening and closing windows for this facility.</p>
          </div>

          {scheduleMessage && (
            <div
              className={`mb-4 p-3 rounded-lg text-xs border ${
                scheduleMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-red-50 text-red-800 border-red-200'
              }`}
            >
              {scheduleMessage.text}
            </div>
          )}

          <form onSubmit={handleSaveSchedule}>
            <div className="space-y-3">
              {scheduleState.map((item, idx) => (
                <div
                  key={item.dayOfWeek}
                  className="flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-lg border border-gray-100 bg-gray-50 gap-3 text-xs"
                >
                  <span className="font-semibold text-gray-800 w-28">{DAY_NAMES[item.dayOfWeek - 1]}</span>

                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.closed}
                        onChange={(e) => {
                          const updated = [...scheduleState];
                          updated[idx].closed = e.target.checked;
                          setScheduleState(updated);
                        }}
                        className="rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                      />
                      <span className="text-gray-600 font-medium">Closed</span>
                    </label>

                    {!item.closed && (
                      <div className="flex items-center gap-2">
                        <input
                          type="time"
                          value={item.openTime}
                          onChange={(e) => {
                            const updated = [...scheduleState];
                            updated[idx].openTime = e.target.value;
                            setScheduleState(updated);
                          }}
                          className="rounded border border-gray-300 px-2 py-1 bg-white text-xs"
                        />
                        <span className="text-gray-400">to</span>
                        <input
                          type="time"
                          value={item.closeTime}
                          onChange={(e) => {
                            const updated = [...scheduleState];
                            updated[idx].closeTime = e.target.value;
                            setScheduleState(updated);
                          }}
                          className="rounded border border-gray-300 px-2 py-1 bg-white text-xs"
                        />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="submit"
                disabled={isSavingSchedule}
                className="btn-primary text-xs px-5 py-2.5 rounded-lg font-medium shadow-sm"
              >
                {isSavingSchedule ? 'Saving Schedule...' : 'Save Operating Hours'}
              </button>
            </div>
          </form>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function VenueDetailPage() {
  return (
    <ProtectedRoute allowedRoles={['VENUE_OWNER', 'VENUE_MANAGER']}>
      <VenueDetailContent />
    </ProtectedRoute>
  );
}
