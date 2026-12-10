'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import {
  confirmAttendanceFromNotification,
  fetchMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/lib/api/notifications';
import type { NotificationItem } from '@/types/notification';
import { BellIcon } from '@/components/ui/Icons';
import { getNotificationActionLabel, getNotificationMeta } from '@/lib/notificationsUi';

type FilterTab = 'ALL' | 'REMINDERS' | 'BOOKINGS' | 'OPEN_GAMES' | 'JOIN_REQUESTS';

function formatTimestamp(iso: string) {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso));
}

function NotificationsContent() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [tab, setTab] = useState<FilterTab>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchMyNotifications();
    setLoading(false);
    if (res.ok && res.data) {
      setItems(res.data.notifications);
      setUnreadCount(res.data.unreadCount);
      setError(null);
    } else if (!res.ok) {
      setError(res.error ?? 'Failed to load notifications.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const out = { ALL: items.length, REMINDERS: 0, BOOKINGS: 0, OPEN_GAMES: 0, JOIN_REQUESTS: 0 };
    for (const n of items) {
      const grp = getNotificationMeta(n.category).group;
      out[grp] += 1;
    }
    return out;
  }, [items]);

  const filtered = useMemo(() => {
    if (tab === 'ALL') return items;
    return items.filter((n) => getNotificationMeta(n.category).group === tab);
  }, [items, tab]);

  const handleConfirmComing = async (id: string) => {
    setActingId(id);
    const res = await confirmAttendanceFromNotification(id);
    setActingId(null);
    if (res.ok) load();
  };

  const handleMarkRead = async (id: string) => {
    await markNotificationRead(id);
    load();
  };

  const handleMarkAllRead = async () => {
    await markAllNotificationsRead();
    load();
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <Header />

      <main className="flex-1 py-8">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                <Link href="/search" className="text-brand-700 font-semibold hover:underline">
                  Find Venues
                </Link>
                <span>/</span>
                <span className="font-medium text-slate-800">Notifications</span>
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2.5">
                <BellIcon className="w-6 h-6 text-brand-600" />
                Notifications &amp; Slot Reminders
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Confirm attendance ahead of upcoming turf slots, review refund timelines, and track Open Game invites.
              </p>
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 self-start"
              >
                Mark all read ({unreadCount})
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'ALL', label: `All (${counts.ALL})` },
                { key: 'REMINDERS', label: `Slot Reminders (${counts.REMINDERS})` },
                { key: 'BOOKINGS', label: `Personal Turf Bookings (${counts.BOOKINGS})` },
                { key: 'OPEN_GAMES', label: `My Open Games (${counts.OPEN_GAMES})` },
                { key: 'JOIN_REQUESTS', label: `Incoming Join Requests (${counts.JOIN_REQUESTS})` },
              ] as { key: FilterTab; label: string }[]
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold border transition-colors ${
                  tab === t.key
                    ? 'bg-brand-600 text-white border-brand-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-24 rounded-2xl bg-slate-200 animate-pulse" />
              ))}
            </div>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {error}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-xs">
              <p className="text-base font-bold text-slate-900">No notifications in this view</p>
              <p className="text-sm text-slate-500 mt-1">
                When you book a turf or join an Open Game, pre-slot reminders and updates appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((n) => {
                const badge = getNotificationMeta(n.category);
                return (
                  <div
                    key={n.notificationId}
                    className={`rounded-2xl border p-5 shadow-xs space-y-3 transition-colors ${
                      n.read ? 'border-slate-200 bg-white' : 'border-brand-200 bg-brand-50/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        {!n.read && <span className="w-2 h-2 rounded-full bg-brand-600" />}
                        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.badgeClass}`}>
                          {badge.label}
                        </span>
                        <h2 className="text-sm font-bold text-slate-900">{n.title}</h2>
                      </div>
                      <span className="text-xs text-slate-400">{formatTimestamp(n.createdAt)}</span>
                    </div>

                    <p className="text-sm text-slate-700 leading-relaxed">{n.message}</p>

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      {n.requiresAttendanceResponse && n.attendanceResponse !== 'COMING' && (
                        <button
                          type="button"
                          disabled={actingId === n.notificationId}
                          onClick={() => handleConfirmComing(n.notificationId)}
                          className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                        >
                          {actingId === n.notificationId ? 'Confirming...' : "Confirm I'm Coming"}
                        </button>
                      )}

                      {n.attendanceResponse === 'COMING' && (
                        <span className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                          Attendance Confirmed
                        </span>
                      )}

                      {n.bookingId && n.requiresAttendanceResponse && (
                        <Link
                          href={`/bookings/${n.bookingId}?action=cancel`}
                          className="rounded-xl border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          Review Refund &amp; Cancel Slot
                        </Link>
                      )}

                      {n.actionUrl && (
                        <Link
                          href={n.actionUrl}
                          className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          {getNotificationActionLabel(n)}
                        </Link>
                      )}

                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => handleMarkRead(n.notificationId)}
                          className="text-xs font-medium text-slate-500 hover:text-slate-800 ml-auto"
                        >
                          Mark as read
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}

export default function NotificationsPage() {
  return (
    <ProtectedRoute allowedRoles={['CUSTOMER']}>
      <NotificationsContent />
    </ProtectedRoute>
  );
}
