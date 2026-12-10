'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { useAuth } from '@/hooks/useAuth';
import { hasPlayerAccess, resolveUserPortal } from '@/lib/auth/roles';
import { fetchMyOpenGames, listOpenGames } from '@/lib/api/opengames';
import { fetchMyBookings } from '@/lib/api/bookings';
import type { OpenGameSummary, SkillLevel } from '@/types/opengame';
import type { BookingResponse } from '@/types/booking';
import { OpenGameHostModal } from '@/components/opengame/OpenGameHostModal';
import { CalendarIcon, MapPinIcon, UsersIcon } from '@/components/ui/Icons';

const SKILL_LABEL: Record<SkillLevel, string> = {
  ALL_LEVELS: 'All Levels',
  BEGINNER: 'Beginner',
  INTERMEDIATE: 'Intermediate',
  COMPETITIVE: 'Competitive',
};

function formatSlotWindow(startIso: string, endIso: string, tz?: string) {
  const zone = tz || 'Asia/Kolkata';
  const datePart = new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: zone,
  }).format(new Date(startIso));
  const timeFmt = new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: zone,
  });
  return `${datePart} · ${timeFmt.format(new Date(startIso))} – ${timeFmt.format(new Date(endIso))}`;
}

function OpenGameCard({
  game,
  highlighted = false,
}: {
  game: OpenGameSummary;
  highlighted?: boolean;
}) {
  const fillPercent = Math.min(100, Math.round((game.confirmedCount / Math.max(1, game.totalSpots)) * 100));

  return (
    <Link
      href={`/open-games/${game.gameId}`}
      className={`group flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-xs transition-all hover:border-brand-300 hover:shadow-md ${
        highlighted ? 'border-brand-500 ring-2 ring-brand-500/20' : 'border-slate-200'
      }`}
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-700 border border-brand-200/70">
              {game.sportName}
            </span>
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              {SKILL_LABEL[game.skillLevel]}
            </span>
          </div>
          {game.myStatus ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 border border-blue-200">
                {game.myRole === 'HOST' ? 'Hosting' : game.myStatus === 'CONFIRMED' ? 'Joined' : game.myStatus}
              </span>
              {game.myRole === 'HOST' && game.pendingCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-purple-50 px-2.5 py-0.5 text-[11px] font-semibold text-purple-800 border border-purple-200">
                  {game.pendingCount} request{game.pendingCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
          ) : (
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                game.spotsAvailable > 0 && game.status === 'OPEN'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {game.status === 'OPEN'
                ? `${game.spotsAvailable} ${game.spotsAvailable === 1 ? 'spot' : 'spots'} open`
                : game.status}
            </span>
          )}
        </div>

        <h3 className="text-base font-bold text-slate-900 group-hover:text-brand-700 transition-colors line-clamp-1">
          {game.title}
        </h3>

        <div className="mt-2.5 space-y-1.5 text-xs text-slate-600">
          <div className="flex items-center gap-1.5">
            <MapPinIcon className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
            <span className="truncate">
              {game.venueName}
              {game.city ? ` · ${game.city}` : ''}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <CalendarIcon className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
            <span>{formatSlotWindow(game.startTime, game.endTime, game.timezone)}</span>
          </div>
        </div>

        {game.description && (
          <p className="mt-3 text-xs text-slate-500 line-clamp-2 leading-relaxed">
            {game.description}
          </p>
        )}
      </div>

      <div className="mt-4 pt-3.5 border-t border-slate-100 space-y-2.5">
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
              <UsersIcon className="w-3.5 h-3.5 text-slate-400" />
              {game.confirmedCount} of {game.totalSpots} players
            </span>
            <span className="text-slate-500">
              {game.autoApprove ? 'Instant join' : 'Host approval'}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-brand-600 transition-all"
              style={{ width: `${fillPercent}%` }}
            />
          </div>
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500">
            Host: <strong className="font-medium text-slate-700">{game.hostName}</strong>
          </span>
          <span className="font-bold text-slate-900">
            {game.costSharePaise === 0 ? 'Free' : `${game.costShareDisplay} / player`}
          </span>
        </div>
      </div>
    </Link>
  );
}

function OpenGamesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated } = useAuth();
  const isPlayer = isAuthenticated && hasPlayerAccess(user) && resolveUserPortal(user) === 'PLAYER';
  const hostedId = searchParams.get('hosted');
  const initialTab = searchParams.get('tab') === 'my' ? 'MY' : 'BROWSE';

  const [tab, setTab] = useState<'BROWSE' | 'MY'>(initialTab);

  useEffect(() => {
    if (searchParams.get('tab') === 'my') {
      setTab('MY');
    }
  }, [searchParams]);
  const [games, setGames] = useState<OpenGameSummary[]>([]);
  const [myGames, setMyGames] = useState<OpenGameSummary[]>([]);
  const [eligibleBookings, setEligibleBookings] = useState<BookingResponse[]>([]);
  const [sport, setSport] = useState('');
  const [city, setCity] = useState('');
  const [skillLevel, setSkillLevel] = useState<SkillLevel | ''>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hostModalOpen, setHostModalOpen] = useState(false);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await listOpenGames({ sport, city, skillLevel });
    if (res.ok && res.data) {
      setGames(res.data);
    } else if (!res.ok) {
      setError(res.error ?? 'Failed to load open games.');
    }

    if (isPlayer) {
      const [myRes, bRes] = await Promise.all([fetchMyOpenGames(), fetchMyBookings(0, 50)]);
      if (myRes.ok && myRes.data) {
        setMyGames(myRes.data);
      }
      if (bRes.ok && bRes.data) {
        const hostedIds = new Set((myRes.ok && myRes.data ? myRes.data : []).map((g) => g.bookingId));
        const now = Date.now();
        setEligibleBookings(
          bRes.data.bookings.filter(
            (b) =>
              b.bookingStatus === 'CONFIRMED' &&
              new Date(b.endTime).getTime() > now &&
              !hostedIds.has(b.bookingId)
          )
        );
      }
    }
    setLoading(false);
  }, [sport, city, skillLevel, isPlayer]);

  useEffect(() => {
    loadBoard();
  }, [loadBoard]);

  const displayedGames = tab === 'MY' ? myGames : games;

  const uniqueCities = useMemo(
    () => Array.from(new Set(games.map((g) => g.city).filter(Boolean) as string[])).sort(),
    [games]
  );

  const handleHostClick = () => {
    if (!isAuthenticated) {
      router.push('/login?role=player&next=/search?mode=open-game');
      return;
    }
    if (eligibleBookings.length === 0) {
      router.push('/search?mode=open-game');
      return;
    }
    setHostModalOpen(true);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <Header />

      <main className="flex-1 py-8">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-6">
          {/* Header Banner */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-brand-700 mb-1">
                Community Matchmaking
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900">Open Games</h1>
              <p className="text-sm text-slate-600 mt-1 max-w-2xl">
                Join confirmed matches near you or open your booked turf to solo players and small groups looking for teammates.
              </p>
            </div>
            <div className="flex items-center gap-2.5 flex-shrink-0">
              <button
                type="button"
                onClick={handleHostClick}
                className="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-brand-700"
              >
                + Host an Open Game
              </button>
            </div>
          </div>

          {hostedId && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-xs text-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="font-bold text-sm text-emerald-950">
                  Open Game Live &amp; Visible to Players ✓
                </div>
                <div className="mt-0.5 text-emerald-800">
                  Your slot booking is confirmed and listed on the Open Games board. Click your match card below to review incoming player requests, manage the squad, or post instructions.
                </div>
              </div>
              <Link
                href={`/open-games/${hostedId}`}
                className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 flex-shrink-0 self-start sm:self-center"
              >
                Manage Match &amp; Requests →
              </Link>
            </div>
          )}

          {/* Tabs & Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {isPlayer && (
              <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 self-start">
                <button
                  type="button"
                  onClick={() => setTab('BROWSE')}
                  className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors ${
                    tab === 'BROWSE'
                      ? 'bg-brand-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Browse Matches ({games.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('MY')}
                  className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors ${
                    tab === 'MY'
                      ? 'bg-brand-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  My Open Games ({myGames.length})
                </button>
              </div>
            )}

            {tab === 'BROWSE' && (
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  value={sport}
                  onChange={(e) => setSport(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-700 focus:border-brand-500 focus:outline-none"
                >
                  <option value="">All Sports</option>
                  <option value="Cricket">Cricket</option>
                  <option value="Football">Football</option>
                  <option value="Badminton">Badminton</option>
                  <option value="Tennis">Tennis</option>
                  <option value="Pickleball">Pickleball</option>
                  <option value="Basketball">Basketball</option>
                </select>

                <select
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-700 focus:border-brand-500 focus:outline-none"
                >
                  <option value="">All Cities</option>
                  {uniqueCities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  value={skillLevel}
                  onChange={(e) => setSkillLevel(e.target.value as SkillLevel | '')}
                  className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-700 focus:border-brand-500 focus:outline-none"
                >
                  <option value="">All Skill Levels</option>
                  <option value="ALL_LEVELS">All Levels</option>
                  <option value="BEGINNER">Beginner</option>
                  <option value="INTERMEDIATE">Intermediate</option>
                  <option value="COMPETITIVE">Competitive</option>
                </select>

                {(sport || city || skillLevel) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSport('');
                      setCity('');
                      setSkillLevel('');
                    }}
                    className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="h-56 rounded-2xl bg-slate-200 animate-pulse" />
              ))}
            </div>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          ) : displayedGames.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center shadow-xs">
              <h3 className="text-base font-bold text-slate-900">
                {tab === 'MY' ? 'No Open Games yet' : 'No matching Open Games found'}
              </h3>
              <p className="mt-1.5 text-sm text-slate-500 max-w-md mx-auto">
                {tab === 'MY'
                  ? 'Host an Open Game from any confirmed booking or join one from the community board.'
                  : 'Try clearing your filters or book a turf slot and invite other players.'}
              </p>
              <div className="mt-5 flex justify-center gap-3">
                <Link
                  href="/search"
                  className="rounded-xl bg-brand-600 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-700"
                >
                  Find Venues
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {displayedGames.map((game) => (
                <OpenGameCard
                  key={game.gameId}
                  game={game}
                  highlighted={Boolean(hostedId && game.gameId === hostedId)}
                />
              ))}
            </div>
          )}
        </div>
      </main>

      <Footer />

      <OpenGameHostModal
        open={hostModalOpen}
        booking={null}
        eligibleBookings={eligibleBookings}
        onClose={() => setHostModalOpen(false)}
        onCreated={(detail) => {
          setHostModalOpen(false);
          router.push(`/open-games/${detail.game.gameId}`);
        }}
      />
    </div>
  );
}

export default function OpenGamesPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50" />}>
      <OpenGamesContent />
    </Suspense>
  );
}
