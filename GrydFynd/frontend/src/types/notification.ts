export type NotificationCategory =
  | 'BOOKING_CONFIRMED'
  | 'BOOKING_REMINDER'
  | 'BOOKING_CANCELLED'
  | 'REFUND_UPDATE'
  | 'OPEN_GAME_HOSTED'
  | 'OPEN_GAME_JOIN_REQUEST'
  | 'OPEN_GAME_JOINED'
  | 'OPEN_GAME_UPDATE'
  | 'OPEN_GAME_REMINDER';

export interface NotificationItem {
  notificationId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  bookingId: string | null;
  openGameId: string | null;
  actionUrl: string | null;
  read: boolean;
  requiresAttendanceResponse: boolean;
  attendanceResponse: 'COMING' | string | null;
  respondedAt: string | null;
  createdAt: string;
}

export interface NotificationSummary {
  unreadCount: number;
  notifications: NotificationItem[];
}
