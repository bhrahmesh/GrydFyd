'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { fetchTenantVenues } from '@/lib/api/venues';
import type { TenantMembership } from '@/types/auth';
import type { Venue } from '@/types/venue';
import type { CalendarEventDetail, CalendarEventItem } from '@/types/calendar';
import type { CalendarChangeNotification } from '@/types/realtime';
import { useCalendarFilters } from '@/hooks/useCalendarFilters';
import { useOwnerCalendar } from '@/hooks/useOwnerCalendar';
import { useCalendarRealtime } from '@/hooks/useCalendarRealtime';
import { useVenueGrounds } from '@/hooks/useVenueGrounds';
import { CalendarToolbar } from './CalendarToolbar';
import { CalendarFilters } from './CalendarFilters';
import { CalendarSummary } from './CalendarSummary';
import { CalendarLegend } from './CalendarLegend';
import { CalendarDayView } from './CalendarDayView';
import { CalendarWeekView } from './CalendarWeekView';
import { CalendarMonthView } from './CalendarMonthView';
import { ReservationDetailsDrawer } from './ReservationDetailsDrawer';
import { MaintenanceBlockModal } from './MaintenanceBlockModal';
import { MaintenanceEditModal } from './MaintenanceEditModal';
import { OwnerCancellationDialog } from './OwnerCancellationDialog';
import { AssistedBookingModal } from '@/components/pos/AssistedBookingModal';

export function OwnerCalendar() {
  const { user, accessToken, isAuthenticated, refreshSession } = useAuth();
  const memberships: TenantMembership[] = useMemo(
    () => user?.memberships || [],
    [user?.memberships]
  );

  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [venues, setVenues] = useState<Venue[]>([]);
  const [selectedVenueId, setSelectedVenueId] = useState<string>('');
  const [isLoadingVenues, setIsLoadingVenues] = useState<boolean>(false);

  const [selectedReservationId, setSelectedReservationId] = useState<string | null>(null);
  const [drawerSyncVersion, setDrawerSyncVersion] = useState<number>(0);
  const [editTargetExternalChanged, setEditTargetExternalChanged] = useState<boolean>(false);
  const [createMaintOpen, setCreateMaintOpen] = useState(false);
  const [createBookingOpen, setCreateBookingOpen] = useState(false);
  const [maintPrefill, setMaintPrefill] = useState<{
    groundId?: string;
    dateStr?: string;
    startHHmm?: string;
    endHHmm?: string;
  }>({});
  const [maintEditState, setMaintEditState] = useState<{
    mode: 'edit' | 'release' | null;
    detail: CalendarEventDetail | null;
  }>({ mode: null, detail: null });
  const [cancelTarget, setCancelTarget] = useState<CalendarEventDetail | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const filters = useCalendarFilters('Asia/Kolkata');

  // Auto-select first tenant
  useEffect(() => {
    if (memberships.length > 0 && !selectedTenantId) {
      setSelectedTenantId(memberships[0].tenantId);
    }
  }, [memberships, selectedTenantId]);

  // Fetch venues whenever tenant changes
  useEffect(() => {
    if (!selectedTenantId) return;
    let cancelled = false;

    async function loadVenues() {
      setIsLoadingVenues(true);
      setVenues([]);
      setSelectedVenueId('');
      filters.clearFilters();

      const res = await fetchTenantVenues(selectedTenantId);
      if (cancelled) return;
      if (res.ok && res.data) {
        setVenues(res.data);
        if (res.data.length > 0) {
          setSelectedVenueId(res.data[0].id);
        }
      }
      setIsLoadingVenues(false);
    }

    loadVenues();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTenantId]);

  const activeVenue = useMemo(
    () => venues.find((v) => v.id === selectedVenueId) || null,
    [venues, selectedVenueId]
  );
  const venueTimezone = activeVenue?.timezone || 'Asia/Kolkata';

  const activeMembership = useMemo(
    () => memberships.find((m) => m.tenantId === selectedTenantId) || null,
    [memberships, selectedTenantId]
  );
  const isPlatformAdmin = Boolean(user?.globalRoles?.includes('PLATFORM_ADMIN'));
  const canCollectOfflinePayments =
    isPlatformAdmin ||
    activeMembership?.role === 'VENUE_OWNER' ||
    activeMembership?.role === 'VENUE_MANAGER' ||
    Boolean(activeMembership?.canCollectOfflinePayments);

  const { computeRange } = filters;
  const currentRange = useMemo(() => computeRange(venueTimezone), [computeRange, venueTimezone]);

  const queryParams = useMemo(() => {
    if (!selectedVenueId) return null;
    return {
      venueId: selectedVenueId,
      from: currentRange.fromIso,
      to: currentRange.toIso,
      groundIds: filters.selectedGroundIds.length > 0 ? filters.selectedGroundIds : undefined,
      sportIds: filters.selectedSportIds.length > 0 ? filters.selectedSportIds : undefined,
      statuses: filters.selectedStatuses.length > 0 ? filters.selectedStatuses : undefined,
      sources: filters.selectedSources.length > 0 ? filters.selectedSources : undefined,
    };
  }, [
    selectedVenueId,
    currentRange,
    filters.selectedGroundIds,
    filters.selectedSportIds,
    filters.selectedStatuses,
    filters.selectedSources,
  ]);

  const realtimeScope = useMemo(() => {
    if (!selectedTenantId || !selectedVenueId) return null;
    return {
      tenantId: selectedTenantId,
      venueId: selectedVenueId,
      rangeFromIso: currentRange.fromIso,
      rangeToIso: currentRange.toIso,
      selectedGroundIds: filters.selectedGroundIds,
    };
  }, [selectedTenantId, selectedVenueId, currentRange, filters.selectedGroundIds]);

  const scheduleRefreshRef = React.useRef<() => void>(() => {});
  const refreshNowRef = React.useRef<() => void>(() => {});

  const handleRelevantNotification = useCallback(
    (notification: CalendarChangeNotification) => {
      scheduleRefreshRef.current();
      if (
        selectedReservationId &&
        (notification.fullVenueInvalidation || notification.reservationId === selectedReservationId)
      ) {
        setDrawerSyncVersion((v) => v + 1);
      }
      if (
        maintEditState.detail &&
        (notification.fullVenueInvalidation ||
          notification.reservationId === maintEditState.detail.reservationId)
      ) {
        setEditTargetExternalChanged(true);
      }
    },
    [selectedReservationId, maintEditState.detail]
  );

  const handleReconnected = useCallback(() => {
    refreshNowRef.current();
    if (selectedReservationId) {
      setDrawerSyncVersion((v) => v + 1);
    }
  }, [selectedReservationId]);

  const { syncState, retryConnection } = useCalendarRealtime({
    enabled: memberships.length > 0,
    isAuthenticated,
    accessToken,
    refreshSession,
    scope: realtimeScope,
    onRelevantChange: handleRelevantNotification,
    onReconnected: handleReconnected,
  });

  const {
    calendar,
    summary,
    isLoading,
    isRefreshing,
    error,
    isStale,
    lastRefreshedAt,
    refreshNow,
    scheduleRealtimeRefresh,
  } = useOwnerCalendar({
    tenantId: selectedTenantId,
    venueId: selectedVenueId,
    queryParams,
    isAuthenticated,
    syncState,
    pollingEnabled: true,
  });

  scheduleRefreshRef.current = scheduleRealtimeRefresh;
  refreshNowRef.current = refreshNow;

  const { venueGrounds, isLoadingGrounds } = useVenueGrounds({
    venueId: selectedVenueId,
    isAuthenticated,
    calendar,
    hasGroundOrSportFilter:
      filters.selectedGroundIds.length > 0 || filters.selectedSportIds.length > 0,
  });

  const handleMutationSuccess = useCallback(
    (msg: string) => {
      setToastMessage(msg);
      setSelectedReservationId(null);
      setEditTargetExternalChanged(false);
      refreshNow();
      setTimeout(() => setToastMessage(null), 4000);
    },
    [refreshNow]
  );

  const handleSelectEvent = (ev: CalendarEventItem) => {
    setSelectedReservationId(ev.reservationId);
  };

  const handleQuickMaintenance = (
    groundId: string,
    dateStr: string,
    startHHmm: string,
    endHHmm: string
  ) => {
    setMaintPrefill({ groundId, dateStr, startHHmm, endHHmm });
    setCreateMaintOpen(true);
  };

  if (memberships.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-10 text-center">
        <h2 className="text-lg font-bold text-gray-900">No Facility Membership Found</h2>
        <p className="text-sm text-gray-500 mt-1 mb-4">
          Onboard a sports facility tenant first to manage your unified booking calendar.
        </p>
        <Link href="/owner/onboarding" className="btn-primary text-xs px-4 py-2">
          Onboard Facility
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <CalendarToolbar
        memberships={memberships}
        selectedTenantId={selectedTenantId}
        onTenantChange={(tid) => setSelectedTenantId(tid)}
        venues={venues}
        selectedVenueId={selectedVenueId}
        onVenueChange={(vid) => {
          filters.clearFilters();
          setSelectedVenueId(vid);
        }}
        venueTimezone={venueTimezone}
        viewMode={filters.viewMode}
        onViewModeChange={filters.setViewMode}
        anchorDate={filters.anchorDate}
        onDateChange={filters.setAnchorDate}
        onPrev={filters.goPrevious}
        onNext={filters.goNext}
        onToday={() => filters.goToday(venueTimezone)}
        onRefresh={refreshNow}
        isRefreshing={isRefreshing}
        lastRefreshedAt={lastRefreshedAt}
        syncState={syncState}
        isStale={isStale}
        onRetryConnection={retryConnection}
        canMutate={calendar?.canMutate ?? false}
        onAddMaintenance={() => {
          setMaintPrefill({ dateStr: filters.anchorDate });
          setCreateMaintOpen(true);
        }}
        canCreateBooking={Boolean(selectedVenueId)}
        onCreateBooking={() => setCreateBookingOpen(true)}
      />

      {toastMessage && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {toastMessage}
        </div>
      )}

      {syncState === 'session_expired' && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-900 flex items-center justify-between">
          <span>Your session expired. Please sign in again to restore live calendar synchronization.</span>
          <Link href="/login" className="underline font-bold">
            Sign In
          </Link>
        </div>
      )}

      {isStale && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900">
          Warning: Live sync failed — displaying last known calendar snapshot. Click Refresh to retry.
        </div>
      )}

      {error && !isStale && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {error}
        </div>
      )}

      {!isLoadingVenues && venues.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-gray-300 p-10 text-center">
          <h3 className="text-base font-bold text-gray-900">No Venues Under Selected Tenant</h3>
          <p className="text-xs text-gray-500 mt-1 mb-4">
            Create a venue and add grounds to begin scheduling on the unified calendar.
          </p>
          <Link href={`/owner/venues/new?tenantId=${selectedTenantId}`} className="btn-primary text-xs px-4 py-2">
            + Create Venue
          </Link>
        </div>
      ) : (
        <>
          <CalendarSummary summary={summary} isLoading={isLoading} />

          <CalendarFilters
            grounds={venueGrounds}
            selectedGroundIds={filters.selectedGroundIds}
            onGroundIdsChange={filters.setSelectedGroundIds}
            selectedSportIds={filters.selectedSportIds}
            onSportIdsChange={filters.setSelectedSportIds}
            selectedStatuses={filters.selectedStatuses}
            onToggleStatus={filters.toggleStatus}
            selectedSources={filters.selectedSources}
            onToggleSource={filters.toggleSource}
            hasActiveFilters={filters.hasActiveFilters}
            onClearFilters={filters.clearFilters}
          />

          <CalendarLegend />

          {!isLoading && !isLoadingGrounds && selectedVenueId && venueGrounds.length === 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
              <span>
                This venue does not have any grounds yet. Add a ground first to create bookings or maintenance blocks.
              </span>
              {calendar?.canMutate && (
                <Link
                  href={`/owner/venues/${selectedVenueId}/grounds/new`}
                  className="inline-flex items-center rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                >
                  + Add Ground
                </Link>
              )}
            </div>
          )}

          {isLoading && !calendar ? (
            <div className="bg-white rounded-xl border border-gray-200 p-16 text-center text-sm text-gray-500">
              Loading venue schedule...
            </div>
          ) : calendar ? (
            <>
              {filters.viewMode === 'day' && (
                <CalendarDayView
                  anchorDate={filters.anchorDate}
                  venueTimezone={calendar.venueTimezone}
                  grounds={calendar.grounds}
                  operatingHours={calendar.operatingHours}
                  events={calendar.events}
                  canMutate={calendar.canMutate}
                  onSelectEvent={handleSelectEvent}
                  onQuickMaintenance={handleQuickMaintenance}
                />
              )}
              {filters.viewMode === 'week' && (
                <CalendarWeekView
                  anchorDate={filters.anchorDate}
                  venueTimezone={calendar.venueTimezone}
                  grounds={calendar.grounds}
                  events={calendar.events}
                  onSelectEvent={handleSelectEvent}
                  onSelectDay={(dayStr) => {
                    filters.setAnchorDate(dayStr);
                    filters.setViewMode('day');
                  }}
                />
              )}
              {filters.viewMode === 'month' && (
                <CalendarMonthView
                  anchorDate={filters.anchorDate}
                  venueTimezone={calendar.venueTimezone}
                  events={calendar.events}
                  onSelectDay={(dayStr) => {
                    filters.setAnchorDate(dayStr);
                    filters.setViewMode('day');
                  }}
                />
              )}
            </>
          ) : null}
        </>
      )}

      <ReservationDetailsDrawer
        tenantId={selectedTenantId}
        reservationId={selectedReservationId}
        syncVersion={drawerSyncVersion}
        onClose={() => setSelectedReservationId(null)}
        onCancelBooking={(detail) => setCancelTarget(detail)}
        onEditMaintenance={(detail) => {
          setEditTargetExternalChanged(false);
          setMaintEditState({ mode: 'edit', detail });
        }}
        onReleaseMaintenance={(detail) => {
          setEditTargetExternalChanged(false);
          setMaintEditState({ mode: 'release', detail });
        }}
      />

      <MaintenanceBlockModal
        open={createMaintOpen}
        grounds={venueGrounds}
        venueId={selectedVenueId}
        isLoadingGrounds={isLoadingGrounds}
        canManageGrounds={calendar?.canMutate ?? false}
        venueTimezone={venueTimezone}
        initialGroundId={maintPrefill.groundId}
        initialDateStr={maintPrefill.dateStr || filters.anchorDate}
        initialStartHHmm={maintPrefill.startHHmm}
        initialEndHHmm={maintPrefill.endHHmm}
        onClose={() => setCreateMaintOpen(false)}
        onCreated={() => handleMutationSuccess('Maintenance block created and inventory locked.')}
      />

      <MaintenanceEditModal
        mode={maintEditState.mode}
        detail={maintEditState.detail}
        externalChanged={editTargetExternalChanged}
        onClose={() => {
          setEditTargetExternalChanged(false);
          setMaintEditState({ mode: null, detail: null });
        }}
        onUpdated={() =>
          handleMutationSuccess(
            maintEditState.mode === 'release'
              ? 'Maintenance block released and slot availability restored.'
              : 'Maintenance block updated.'
          )
        }
      />

      <OwnerCancellationDialog
        tenantId={selectedTenantId}
        detail={cancelTarget}
        onClose={() => setCancelTarget(null)}
        onCancelled={() => handleMutationSuccess('Reservation cancelled and slot released.')}
      />

      <AssistedBookingModal
        open={createBookingOpen}
        tenantId={selectedTenantId}
        venueId={selectedVenueId}
        venueTimezone={venueTimezone}
        grounds={venueGrounds}
        isLoadingGrounds={isLoadingGrounds}
        canCreateOwnerCreated={calendar?.canMutate ?? false}
        canCollectOfflinePayments={canCollectOfflinePayments}
        initialDate={filters.anchorDate}
        onClose={() => setCreateBookingOpen(false)}
        onCreated={(b) => {
          setCreateBookingOpen(false);
          handleMutationSuccess(`Booking ${b.bookingReference} (${b.bookingSource}) confirmed.`);
        }}
      />
    </div>
  );
}
