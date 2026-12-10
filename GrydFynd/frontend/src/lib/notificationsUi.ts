import type { NotificationCategory, NotificationItem } from '@/types/notification';

export interface NotificationCategoryMeta {
  label: string;
  group: 'REMINDERS' | 'BOOKINGS' | 'OPEN_GAMES' | 'JOIN_REQUESTS';
  badgeClass: string;
}

const CATEGORY_META: Record<NotificationCategory, NotificationCategoryMeta> = {
  BOOKING_REMINDER: {
    label: 'Booking Slot Reminder',
    group: 'REMINDERS',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  OPEN_GAME_REMINDER: {
    label: 'Match Attendance Reminder',
    group: 'REMINDERS',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  BOOKING_CONFIRMED: {
    label: 'Personal Turf Booking',
    group: 'BOOKINGS',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  BOOKING_CANCELLED: {
    label: 'Booking Cancelled',
    group: 'BOOKINGS',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
  REFUND_UPDATE: {
    label: 'Refund Update',
    group: 'BOOKINGS',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
  OPEN_GAME_HOSTED: {
    label: 'Open Game Hosted',
    group: 'OPEN_GAMES',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  OPEN_GAME_JOINED: {
    label: 'Open Game Spot',
    group: 'OPEN_GAMES',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  OPEN_GAME_JOIN_REQUEST: {
    label: 'Incoming Host Request',
    group: 'JOIN_REQUESTS',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
  },
  OPEN_GAME_UPDATE: {
    label: 'Open Game Update',
    group: 'OPEN_GAMES',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

export function getNotificationMeta(category: NotificationCategory): NotificationCategoryMeta {
  return CATEGORY_META[category] ?? CATEGORY_META.OPEN_GAME_UPDATE;
}

export function getNotificationActionLabel(item: NotificationItem): string {
  if (item.category === 'OPEN_GAME_JOIN_REQUEST') return 'Review Join Request';
  if (item.category === 'OPEN_GAME_HOSTED') return 'Manage Hosted Match';
  if (item.openGameId) return 'Open Match Lobby';
  if (item.requiresAttendanceResponse) return 'Manage / Cancel Slot';
  return 'View Turf Booking';
}
