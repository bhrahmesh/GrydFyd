export type VenueStatus = 'ACTIVE' | 'INACTIVE' | 'DRAFT' | 'MAINTENANCE';
export type GroundStatus = 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE';
export type GroundType = 'OUTDOOR' | 'INDOOR' | 'COVERED';
export type PricingRuleType = 'REGULAR' | 'PEAK' | 'OFF_PEAK' | 'WEEKEND' | 'SPECIAL';

export interface Sport {
  id: string;
  name: string;
  code: string;
  icon: string | null;
  sortOrder: number;
}

export interface Amenity {
  id: string;
  name: string;
  code: string;
  icon: string | null;
  sortOrder: number;
}

export interface Venue {
  id: string;
  tenantId: string;
  tenantBusinessName: string;
  name: string;
  slug: string;
  description: string | null;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  state: string;
  postalCode: string;
  latitude: number | null;
  longitude: number | null;
  contactPhone: string | null;
  contactEmail: string | null;
  timezone: string;
  venueStatus: VenueStatus;
  published: boolean;
  coverImageUrl?: string | null;
  amenities: Amenity[];
  groundCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Ground {
  id: string;
  venueId: string;
  venueName: string;
  tenantId: string;
  sport: Sport;
  name: string;
  description: string | null;
  groundType: GroundType;
  surfaceType: string | null;
  capacity: number;
  groundStatus: GroundStatus;
  activePricingRuleCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface OperatingHours {
  id: string;
  venueId: string;
  groundId: string | null;
  dayOfWeek: number;
  dayName: string;
  openTime: string;
  closeTime: string;
  closed: boolean;
}

export interface PricingRule {
  id: string;
  groundId: string;
  sportId: string | null;
  sportName: string | null;
  ruleName: string;
  ruleType: PricingRuleType;
  dayOfWeek: number | null;
  dayName: string;
  startTime: string;
  endTime: string;
  pricePaise: number;
  priceRupees: number;
  priority: number;
  active: boolean;
  createdAt: string;
}
