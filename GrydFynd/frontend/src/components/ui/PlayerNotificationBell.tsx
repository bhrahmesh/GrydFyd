'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BellIcon } from '@/components/ui/Icons';
import {
  confirmAttendanceFromNotification,
  fetchMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/lib/api/notifications';
import type { NotificationItem } from '@/types/notification';
import { getNotificationActionLabel, getNotificationMeta } from '@/lib/notificationsUi';

function formatRelative(iso: string) {
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(new Date(iso));
}

export function PlayerNotificationBell() {
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchMyNotifications();
    setLoading(false);
    if (res.ok && res.data) {
      setUnreadCount(res.data.unreadCount);
      setItems(res.data.notifications);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleConfirmComing = async (id: string) => {
    setActingId(id);
    const res = await confirmAttendanceFromNotification(id);
    setActingId(null);
    if (res.ok) {
      load();
    }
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
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) load();
        }}
        aria-label="Player notifications"
        className="relative inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
      >
        <BellIcon className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-600 text-white text-[10px] font-bold flex items-center justify-center shadow-xs">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10 z-50 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-slate-50">
            <div>
              <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Notifications
              </h3>
              <p className="text-[11px] text-slate-500">
                Slot reminders, confirmations &amp; Open Games
              </p>
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-[11px] font-semibold text-brand-700 hover:underline"
                >
                  Mark all read
                </button>
              )}
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {loading && items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Loading notifications...
              </div>
            ) : items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                You are all caught up. Reminders before upcoming slots and Open Game updates appear here.
              </div>
            ) : (
              items.slice(0, 6).map((n) => {
                const badge = getNotificationMeta(n.category);
                return (
                <div
                  key={n.notificationId}
                  className={`p-3.5 text-xs space-y-2 ${n.read ? 'bg-white' : 'bg-brand-50/40'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {!n.read && <span className="w-2 h-2 rounded-full bg-brand-600 flex-shrink-0" />}
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.badgeClass}`}>
                          {badge.label}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-900">{n.title}</div>
                    </div>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap">
                      {formatRelative(n.createdAt)}
                    </span>
                  </div>

                  <p className="text-slate-600 leading-relaxed">{n.message}</p>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {n.requiresAttendanceResponse && n.attendanceResponse !== 'COMING' && (
                      <button
                        type="button"
                        disabled={actingId === n.notificationId}
                        onClick={() => handleConfirmComing(n.notificationId)}
                        className="rounded-lg bg-brand-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                      >
                        {actingId === n.notificationId ? 'Saving...' : "Confirm I'm Coming"}
                      </button>
                    )}

                    {n.attendanceResponse === 'COMING' && (
                      <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        Attendance Confirmed
                      </span>
                    )}

                    {n.actionUrl && (
                      <Link
                        href={n.actionUrl}
                        onClick={() => {
                          if (!n.read) handleMarkRead(n.notificationId);
                          setOpen(false);
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {getNotificationActionLabel(n)}
                      </Link>
                    )}
                  </div>
                </div>
                );
              })
            )}
          </div>

          <div className="border-t border-slate-100 bg-slate-50 px-4 py-2.5 text-center">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-brand-700 hover:underline"
            >
              View All Notifications →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
