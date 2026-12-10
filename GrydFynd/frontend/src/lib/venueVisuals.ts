const DEFAULT_VENUE_IMAGE = '/images/arena-multisport.jpg';

const SPORT_IMAGE_MAP: Record<string, string> = {
  FOOTBALL: '/images/arena-football.jpg',
  CRICKET: '/images/arena-cricket.jpg',
  BADMINTON: '/images/arena-badminton.jpg',
  TABLE_TENNIS: '/images/arena-badminton.jpg',
  'TABLE TENNIS': '/images/arena-badminton.jpg',
  SQUASH: '/images/arena-badminton.jpg',
  BASKETBALL: '/images/arena-basketball.jpg',
  TENNIS: '/images/arena-tennis.jpg',
  PICKLEBALL: '/images/arena-pickleball.jpg',
  SWIMMING: '/images/arena-aquatics.jpg',
  VOLLEYBALL: DEFAULT_VENUE_IMAGE,
};

/**
 * Resolves a sports venue's cover visual, preferring its persisted coverImageUrl and
 * falling back cleanly to sport-specific or keyword-matched arena photography.
 */
export function resolveVenueCoverImage(
  coverImageUrl?: string | null,
  sports?: string[] | null,
  venueName?: string | null,
  description?: string | null
): string {
  if (coverImageUrl && coverImageUrl.trim().length > 0) {
    return coverImageUrl;
  }

  if (sports && sports.length > 0) {
    const mapped = new Set(
      sports
        .map((s) => SPORT_IMAGE_MAP[s.trim().toUpperCase()] || DEFAULT_VENUE_IMAGE)
    );
    if (mapped.size === 1) {
      return Array.from(mapped)[0];
    }
    if (mapped.size > 1) {
      return DEFAULT_VENUE_IMAGE;
    }
  }

  const hay = `${venueName || ''} ${description || ''}`.toLowerCase();
  if (hay.includes('aquatic') || hay.includes('swim') || hay.includes('pool')) {
    return '/images/arena-aquatics.jpg';
  }
  if (hay.includes('badminton') || hay.includes('racquet') || hay.includes('smash') || hay.includes('squash')) {
    return '/images/arena-badminton.jpg';
  }
  if (hay.includes('pickle')) {
    return '/images/arena-pickleball.jpg';
  }
  if (hay.includes('tennis') || hay.includes('clay')) {
    return '/images/arena-tennis.jpg';
  }
  if (hay.includes('hoop') || hay.includes('basket')) {
    return '/images/arena-basketball.jpg';
  }
  if (hay.includes('football') || hay.includes('soccer') || hay.includes('futsal')) {
    return '/images/arena-football.jpg';
  }
  if (hay.includes('cricket') || hay.includes('pavilion') || hay.includes('wankhede')) {
    return '/images/arena-cricket.jpg';
  }

  return DEFAULT_VENUE_IMAGE;
}
