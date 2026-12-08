'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  fetchDiscoverySports,
  fetchDiscoveryCities,
  searchVenues,
  SportDto,
  VenueSummaryDto,
} from '@/lib/api/discovery';
import VenueCard from './VenueCard';

const SPORT_ICONS: Record<string, string> = {
  football: '⚽',
  cricket: '🏏',
  badminton: '🏸',
  basketball: '🏀',
  tennis: '🎾',
  volleyball: '🏐',
  swimming: '🏊',
  pickleball: '🏓',
  'table tennis': '🏓',
  squash: '🎱',
};

function getSportIcon(sportName: string): string {
  return SPORT_ICONS[sportName.toLowerCase()] || '🏅';
}

export default function MarketplaceHomepage() {
  const router = useRouter();
  const [sports, setSports] = useState<SportDto[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [featuredVenues, setFeaturedVenues] = useState<VenueSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState('');
  const [city, setCity] = useState('');

  useEffect(() => {
    async function load() {
      try {
        const [sportsData, citiesData, venuesData] = await Promise.allSettled([
          fetchDiscoverySports(),
          fetchDiscoveryCities(),
          searchVenues({ size: 6, sort: 'RELEVANCE' }),
        ]);

        if (sportsData.status === 'fulfilled') setSports(sportsData.value);
        if (citiesData.status === 'fulfilled') setCities(citiesData.value);
        if (venuesData.status === 'fulfilled') setFeaturedVenues(venuesData.value.venues);
      } catch {
        // graceful failure — page still renders
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  function handleSearch() {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (city) params.set('city', city);
    router.push(`/search?${params.toString()}`);
  }

  function handleSportClick(sportName: string) {
    router.push(`/search?sport=${encodeURIComponent(sportName)}`);
  }

  return (
    <div className="bg-slate-50">
      {/* ─── Hero Section ─── */}
      <section className="relative overflow-hidden bg-gradient-to-br from-brand-700 via-brand-800 to-slate-900 text-white py-20 sm:py-24 px-4">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              'radial-gradient(circle at 18% 25%, #4ade80 0%, transparent 45%), radial-gradient(circle at 82% 20%, #3b82f6 0%, transparent 40%)',
          }}
        />
        <div className="relative max-w-4xl mx-auto text-center animate-fade-up">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 backdrop-blur-sm border border-white/20 px-3.5 py-1.5 text-xs font-semibold text-brand-100 mb-6">
            <span className="h-2 w-2 rounded-full bg-brand-400 animate-pulse" />
            Real-time slot availability across India
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-white mb-5 leading-tight tracking-tight">
            Book Sports Venues,<br />
            <span className="text-brand-300">Instantly</span>
          </h1>

          <p className="text-brand-100/90 text-base sm:text-lg max-w-2xl mx-auto mb-9 leading-relaxed">
            Discover floodlit football turfs, box cricket arenas, and indoor badminton courts near you with guaranteed zero double bookings.
          </p>

          {/* Elevated Search Bar */}
          <div className="bg-white/95 backdrop-blur-md rounded-2xl p-3 flex flex-col sm:flex-row gap-2.5 shadow-2xl shadow-slate-950/25 max-w-3xl mx-auto border border-white/60">
            <input
              type="text"
              placeholder="Search venues, turfs, or sports..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              className="flex-1 px-4 py-3 rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 text-sm text-slate-900 placeholder:text-slate-400 transition-shadow"
            />
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="px-4 py-3 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-brand-500 text-sm text-slate-800 bg-white min-w-[140px]"
            >
              <option value="">All Cities</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleSearch}
              className="btn-primary px-8 py-3 rounded-xl text-sm whitespace-nowrap"
            >
              Search Venues
            </button>
          </div>

          {/* Smooth section quick links */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3 text-xs font-medium text-brand-100">
            {sports.length > 0 && (
              <a
                href="#browse-sports"
                className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 transition-all"
              >
                Browse by Sport ↓
              </a>
            )}
            <a
              href="#venues-near-you"
              className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 transition-all"
            >
              Featured Venues ↓
            </a>
            <a
              href="#how-it-works"
              className="px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 transition-all"
            >
              How It Works ↓
            </a>
          </div>
        </div>
      </section>

      {/* ─── Browse by Sport ─── */}
      {sports.length > 0 && (
        <section id="browse-sports" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 scroll-mt-20">
          <div className="flex items-end justify-between mb-6">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">Browse by Sport</h2>
              <p className="text-sm text-slate-500 mt-1">Jump straight into live availability for your favorite game.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
            {sports.map((sport) => (
              <button
                key={sport.id}
                type="button"
                onClick={() => handleSportClick(sport.name)}
                className="group flex flex-col items-center gap-2.5 p-5 bg-white rounded-2xl border border-slate-200/80 shadow-sm hover:border-brand-300 hover:shadow-md hover:-translate-y-1 transition-all duration-200"
              >
                <span className="text-3xl group-hover:scale-110 transition-transform duration-200">
                  {getSportIcon(sport.name)}
                </span>
                <span className="text-sm font-semibold text-slate-700 group-hover:text-brand-700 transition-colors">
                  {sport.name}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ─── Featured Venues ─── */}
      <section id="venues-near-you" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 pb-16 scroll-mt-20">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-2xl font-bold text-slate-900">Venues Near You</h2>
            <p className="text-sm text-slate-500 mt-1">Verified arenas ready for instant booking.</p>
          </div>
          <Link
            href="/search"
            className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700 font-semibold text-sm transition-colors"
          >
            <span>View all</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="bg-white border border-slate-200/70 rounded-2xl h-72 animate-pulse" />
            ))}
          </div>
        ) : featuredVenues.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {featuredVenues.map((v) => (
              <VenueCard key={v.venueId} venue={v} />
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 text-center py-16 px-4 text-slate-400">
            <span className="text-5xl">🏟️</span>
            <p className="mt-4 text-lg font-medium text-slate-600">No venues available yet</p>
            <p className="text-sm text-slate-400 mt-1">Check back soon as more venues join GrydFynd!</p>
          </div>
        )}
      </section>

      {/* ─── How It Works ─── */}
      <section id="how-it-works" className="bg-white border-y border-slate-200/80 py-16 px-4 scroll-mt-20">
        <div className="max-w-5xl mx-auto text-center">
          <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200/80 mb-3">
            Simple &amp; Reliable
          </span>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mb-10">How It Works</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                icon: '🔍',
                title: 'Search & Compare',
                desc: 'Find sports facilities near you filtered by sport, city, amenities, and live slot availability.',
                badge: 'bg-brand-50 text-brand-700 border-brand-200/70',
              },
              {
                icon: '📅',
                title: 'Reserve Instantly',
                desc: 'Lock your preferred time slot with real-time availability checks and zero double bookings.',
                badge: 'bg-blue-50 text-blue-700 border-blue-200/70',
              },
              {
                icon: '🏃',
                title: 'Show Up & Play',
                desc: 'Get instant confirmation receipts, calendar sync, and seamless venue check-in.',
                badge: 'bg-brand-50 text-brand-700 border-brand-200/70',
              },
            ].map((step, idx) => (
              <div
                key={step.title}
                className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-6 text-left hover:bg-white hover:shadow-md hover:border-brand-200 transition-all duration-300"
              >
                <div className="flex items-center justify-between mb-4">
                  <span className={`inline-flex items-center justify-center w-11 h-11 rounded-xl border text-xl ${step.badge}`}>
                    {step.icon}
                  </span>
                  <span className="text-xs font-bold text-slate-400">0{idx + 1}</span>
                </div>
                <h3 className="font-bold text-slate-900 text-base mb-1.5">{step.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ─── Partner CTA Banner ─── */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="rounded-3xl bg-gradient-to-r from-brand-600 via-brand-700 to-blue-700 p-8 sm:p-10 text-white shadow-xl flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="max-w-xl text-center md:text-left">
            <h2 className="text-2xl sm:text-3xl font-bold text-white">Own or manage a sports venue?</h2>
            <p className="text-brand-100 text-sm sm:text-base mt-2">
              Manage grounds, dynamic pricing, live multi-channel POS bookings, refunds, and financial ledgers from one unified dashboard.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 flex-shrink-0">
            <Link
              href="/owner/onboarding"
              className="inline-flex items-center justify-center px-6 py-3 rounded-xl bg-white text-brand-700 font-semibold text-sm hover:bg-brand-50 shadow-sm transition-all hover:-translate-y-0.5"
            >
              Partner With Us →
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
