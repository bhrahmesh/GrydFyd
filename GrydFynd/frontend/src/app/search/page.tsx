'use client';

import React, { Suspense, useEffect, useState, useCallback, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  searchVenues,
  fetchDiscoverySports,
  fetchDiscoveryCities,
  fetchDiscoveryAmenities,
  VenueSummaryDto,
  SportDto,
  AmenityDto,
  SortMode,
} from '@/lib/api/discovery';
import VenueCard from '@/components/marketplace/VenueCard';
import FilterSidebar from '@/components/marketplace/FilterSidebar';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { SearchIcon } from '@/components/ui/Icons';

function VenueSkeleton() {
  return (
    <div className="bg-gray-100 rounded-2xl animate-pulse overflow-hidden">
      <div className="h-48 bg-gray-200" />
      <div className="p-4 space-y-2">
        <div className="h-4 bg-gray-200 rounded w-3/4" />
        <div className="h-3 bg-gray-200 rounded w-1/2" />
        <div className="h-3 bg-gray-200 rounded w-1/3" />
      </div>
    </div>
  );
}

function paiseParamToRupees(param: string | null): string {
  if (!param) return '';
  const n = parseInt(param, 10);
  if (!Number.isFinite(n) || n < 0) return '';
  return String(Math.round(n / 100));
}

function SearchPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Filter state from URL
  const [q, setQ] = useState(searchParams.get('q') || '');
  const [city, setCity] = useState(searchParams.get('city') || '');
  const [sport, setSport] = useState(searchParams.get('sport') || '');
  const [minPriceRupees, setMinPriceRupees] = useState(() =>
    paiseParamToRupees(searchParams.get('minPricePaise'))
  );
  const [maxPriceRupees, setMaxPriceRupees] = useState(() =>
    paiseParamToRupees(searchParams.get('maxPricePaise'))
  );
  const [selectedAmenityIds, setSelectedAmenityIds] = useState<string[]>(
    searchParams.getAll('amenityIds')
  );
  const [date, setDate] = useState(searchParams.get('date') || '');
  const [latitude, setLatitude] = useState<number | undefined>(() => {
    const v = searchParams.get('latitude');
    if (!v) return undefined;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : undefined;
  });
  const [longitude, setLongitude] = useState<number | undefined>(() => {
    const v = searchParams.get('longitude');
    if (!v) return undefined;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : undefined;
  });
  const [radiusKm, setRadiusKm] = useState(searchParams.get('radiusKm') || '');
  const [locationError, setLocationError] = useState('');
  const [sort, setSort] = useState<SortMode>(
    (searchParams.get('sort') as SortMode) || 'RELEVANCE'
  );
  const isOpenGameMode = searchParams.get('mode') === 'open-game';
  const [page, setPage] = useState(() => {
    const p = parseInt(searchParams.get('page') || '0', 10);
    return Number.isFinite(p) && p >= 0 ? p : 0;
  });

  // Results state
  const [venues, setVenues] = useState<VenueSummaryDto[]>([]);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Catalogs
  const [sports, setSports] = useState<SportDto[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [amenities, setAmenities] = useState<AmenityDto[]>([]);

  const debounceRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    Promise.allSettled([
      fetchDiscoverySports(),
      fetchDiscoveryCities(),
      fetchDiscoveryAmenities(),
    ]).then(([s, c, a]) => {
      if (s.status === 'fulfilled') setSports(s.value);
      if (c.status === 'fulfilled') setCities(c.value);
      if (a.status === 'fulfilled') setAmenities(a.value);
    });
  }, []);

  const hasLocation = latitude !== undefined && longitude !== undefined;

  const minPricePaiseNum = minPriceRupees ? parseInt(minPriceRupees, 10) * 100 : undefined;
  const maxPricePaiseNum = maxPriceRupees ? parseInt(maxPriceRupees, 10) * 100 : undefined;
  const hasInvalidPriceRange =
    minPricePaiseNum !== undefined &&
    maxPricePaiseNum !== undefined &&
    minPricePaiseNum > maxPricePaiseNum;

  const doSearch = useCallback(async () => {
    if (hasInvalidPriceRange) {
      setVenues([]);
      setTotalElements(0);
      setTotalPages(0);
      setError('Minimum price cannot exceed maximum price.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const parsedRadius = hasLocation && radiusKm ? parseFloat(radiusKm) : undefined;
      const result = await searchVenues({
        q: q || undefined,
        city: city || undefined,
        sport: sport || undefined,
        minPricePaise: minPricePaiseNum,
        maxPricePaise: maxPricePaiseNum,
        amenityIds: selectedAmenityIds.length > 0 ? selectedAmenityIds : undefined,
        date: date || undefined,
        latitude,
        longitude,
        radiusKm:
          parsedRadius !== undefined && Number.isFinite(parsedRadius) ? parsedRadius : undefined,
        sort,
        page,
        size: 24,
      });
      setVenues(result.venues);
      setTotalElements(result.totalElements);
      setTotalPages(result.totalPages);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load venues. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [
    q,
    city,
    sport,
    minPricePaiseNum,
    maxPricePaiseNum,
    hasInvalidPriceRange,
    selectedAmenityIds,
    date,
    latitude,
    longitude,
    hasLocation,
    radiusKm,
    sort,
    page,
  ]);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const delay = q || minPriceRupees || maxPriceRupees ? 250 : 0;
    debounceRef.current = setTimeout(() => doSearch(), delay);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [doSearch, q, minPriceRupees, maxPriceRupees]);

  const handleToggleAmenity = (id: string) => {
    setSelectedAmenityIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setPage(0);
  };

  const handleRequestLocation = () => {
    setLocationError('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationError('Geolocation is not supported by your browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(Number(pos.coords.latitude.toFixed(6)));
        setLongitude(Number(pos.coords.longitude.toFixed(6)));
        setRadiusKm('');
        setSort('DISTANCE_ASC');
        setPage(0);
      },
      () => {
        setLocationError('Unable to retrieve your location. Please check browser permissions.');
      },
      { timeout: 10000 }
    );
  };

  const handleClearLocation = () => {
    setLatitude(undefined);
    setLongitude(undefined);
    setRadiusKm('');
    if (sort === 'DISTANCE_ASC') setSort('RELEVANCE');
    setPage(0);
  };

  const handleReset = () => {
    setQ('');
    setCity('');
    setSport('');
    setMinPriceRupees('');
    setMaxPriceRupees('');
    setSelectedAmenityIds([]);
    setDate('');
    setLatitude(undefined);
    setLongitude(undefined);
    setRadiusKm('');
    setLocationError('');
    setSort('RELEVANCE');
    setPage(0);
    router.push('/search');
  };

  const sportNames = sports.map((s) => s.name);

  return (
    <div className="flex flex-col min-h-screen bg-slate-50">
      <Header />
      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full animate-fade-up">
        <div className="mb-6 space-y-3">
          {isOpenGameMode && (
            <div className="rounded-2xl border border-brand-200 bg-brand-50 px-5 py-3.5 text-xs text-brand-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="font-bold">Step 1 of 3 · Host an Open Game:</span> Select a venue below to pick your ground and time slot. You can open the match to teammates during checkout.
              </div>
              <button
                type="button"
                onClick={() => router.push('/open-games')}
                className="font-semibold text-brand-700 hover:underline self-start sm:self-center flex-shrink-0"
              >
                ← Back to Open Games
              </button>
            </div>
          )}
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">Find Venues</h1>
            <p className="text-sm text-slate-500 mt-1">
              Search turfs, filter by sport, play date, or slot price, and pick your slot.
            </p>
          </div>
        </div>

        <div className="mb-6 flex gap-3">
          <input
            type="text"
            placeholder="Search venues, cities, or locations..."
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
            className="flex-1 px-4 py-3 rounded-xl border border-slate-200 bg-white shadow-sm focus:outline-none focus:ring-2 focus:ring-brand-500 text-sm text-slate-900 placeholder:text-slate-400 transition-shadow"
          />
        </div>

        <div className="flex flex-col md:flex-row gap-6">
          <FilterSidebar
            city={city}
            sport={sport}
            minPriceRupees={minPriceRupees}
            maxPriceRupees={maxPriceRupees}
            selectedAmenityIds={selectedAmenityIds}
            date={date}
            hasLocation={hasLocation}
            radiusKm={radiusKm}
            locationError={locationError}
            cities={cities}
            sports={sportNames}
            amenities={amenities}
            onCityChange={(v) => {
              setCity(v);
              setPage(0);
            }}
            onSportChange={(v) => {
              setSport(v);
              setPage(0);
            }}
            onPriceRangeChange={(minR, maxR) => {
              setMinPriceRupees(minR);
              setMaxPriceRupees(maxR);
              setPage(0);
            }}
            onToggleAmenity={handleToggleAmenity}
            onDateChange={(v) => {
              setDate(v);
              setPage(0);
            }}
            onRequestLocation={handleRequestLocation}
            onClearLocation={handleClearLocation}
            onRadiusChange={(v) => {
              setRadiusKm(v);
              setPage(0);
            }}
            onReset={handleReset}
          />

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5 flex-wrap">
                <p className="text-sm text-gray-600 font-medium">
                  {loading
                    ? 'Searching venues...'
                    : totalElements === 0
                    ? 'No venues found'
                    : `${totalElements} venue${totalElements !== 1 ? 's' : ''} found`}
                </p>
                {date && (
                  <span className="text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                    Open on {date}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="search-sort" className="text-xs text-gray-500 font-medium">
                  Sort:
                </label>
                <select
                  id="search-sort"
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value as SortMode);
                    setPage(0);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option value="RELEVANCE">Default</option>
                  {hasLocation && <option value="DISTANCE_ASC">Nearest First</option>}
                  <option value="PRICE_ASC">Price: Low to High</option>
                  <option value="PRICE_DESC">Price: High to Low</option>
                  <option value="NAME_ASC">Name: A to Z</option>
                </select>
              </div>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 mb-4 text-sm">
                {error}
              </div>
            )}

            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {[...Array(6)].map((_, i) => (
                  <VenueSkeleton key={i} />
                ))}
              </div>
            ) : venues.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 text-center py-16 px-4">
                <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                  <SearchIcon className="w-6 h-6" />
                </div>
                <p className="mt-4 font-semibold text-slate-700">No venues match your filters</p>
                <p className="text-sm text-slate-400 mt-1">
                  {hasLocation && radiusKm
                    ? `No matching venues found within ${radiusKm} km of your location.`
                    : 'Try adjusting your date, price, or sport filters.'}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                  {hasLocation && radiusKm && (
                    <button
                      type="button"
                      onClick={() => {
                        setRadiusKm('');
                        setSort('DISTANCE_ASC');
                        setPage(0);
                      }}
                      className="btn-primary text-xs px-4 py-2"
                    >
                      Search All Distances (Nearest First)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleReset}
                    className="btn-secondary text-xs px-5 py-2"
                  >
                    Clear filters
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {venues.map((v) => (
                    <VenueCard
                      key={v.venueId}
                      venue={v}
                      filterContext={{
                        date: date || undefined,
                        sport: sport || undefined,
                        minPricePaise: minPricePaiseNum,
                        maxPricePaise: maxPricePaiseNum,
                        mode: isOpenGameMode ? 'open-game' : undefined,
                      }}
                    />
                  ))}
                </div>

                {totalPages > 1 && (
                  <div className="flex justify-center gap-2 mt-8">
                    <button
                      type="button"
                      disabled={page === 0}
                      onClick={() => setPage(page - 1)}
                      className="px-4 py-2 rounded-lg border border-gray-200 text-sm disabled:opacity-40 hover:bg-gray-50"
                    >
                      ← Previous
                    </button>
                    <span className="px-4 py-2 text-sm text-gray-600">
                      Page {page + 1} of {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={page >= totalPages - 1}
                      onClick={() => setPage(page + 1)}
                      className="px-4 py-2 rounded-lg border border-gray-200 text-sm disabled:opacity-40 hover:bg-gray-50"
                    >
                      Next →
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-gray-500">
          Loading search...
        </div>
      }
    >
      <SearchPageContent />
    </Suspense>
  );
}
