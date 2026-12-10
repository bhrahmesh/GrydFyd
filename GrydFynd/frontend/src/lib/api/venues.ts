import { apiFetch, ApiResponse } from './client';
import { Venue, OperatingHours, VenueStatus } from '@/types/venue';

export async function fetchTenantVenues(tenantId: string): Promise<ApiResponse<Venue[]>> {
  return apiFetch<Venue[]>(`/api/v1/tenants/${tenantId}/venues`);
}

export async function fetchVenue(venueId: string): Promise<ApiResponse<Venue>> {
  return apiFetch<Venue>(`/api/v1/venues/${venueId}`);
}

export async function createVenue(
  tenantId: string,
  payload: {
    name: string;
    description?: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    postalCode: string;
    contactPhone?: string;
    contactEmail?: string;
    amenityIds?: string[];
  }
): Promise<ApiResponse<Venue>> {
  return apiFetch<Venue>(`/api/v1/tenants/${tenantId}/venues`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateVenue(
  venueId: string,
  payload: {
    name?: string;
    description?: string;
    addressLine1?: string;
    addressLine2?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    contactPhone?: string;
    contactEmail?: string;
    amenityIds?: string[];
  }
): Promise<ApiResponse<Venue>> {
  return apiFetch<Venue>(`/api/v1/venues/${venueId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function updateVenueStatus(
  venueId: string,
  status: VenueStatus
): Promise<ApiResponse<Venue>> {
  return apiFetch<Venue>(`/api/v1/venues/${venueId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function publishVenue(
  venueId: string,
  published: boolean
): Promise<ApiResponse<Venue>> {
  return apiFetch<Venue>(`/api/v1/venues/${venueId}/publish`, {
    method: 'PATCH',
    body: JSON.stringify({ published }),
  });
}

export async function fetchOperatingHours(venueId: string): Promise<ApiResponse<OperatingHours[]>> {
  return apiFetch<OperatingHours[]>(`/api/v1/venues/${venueId}/operating-hours`);
}

export async function setOperatingHours(
  venueId: string,
  schedule: Array<{
    dayOfWeek: number;
    openTime: string;
    closeTime: string;
    closed: boolean;
  }>
): Promise<ApiResponse<OperatingHours[]>> {
  return apiFetch<OperatingHours[]>(`/api/v1/venues/${venueId}/operating-hours`, {
    method: 'POST',
    body: JSON.stringify({ schedule }),
  });
}
