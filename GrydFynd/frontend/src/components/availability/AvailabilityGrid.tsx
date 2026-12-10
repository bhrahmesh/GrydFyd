'use client';

import React, { useState } from 'react';
import type { GroundAvailabilityResponse } from '@/types/availability';
import { SlotCard } from './SlotCard';

interface AvailabilityGridProps {
  availability: GroundAvailabilityResponse;
  groundId?: string;
  venueId?: string;
  minPricePaise?: number;
  maxPricePaise?: number;
  openGameMode?: boolean;
  onClearPriceFilter?: () => void;
  onSlotConflict?: (message: string) => void;
  onSelectNextDay?: () => void;
}

export function AvailabilityGrid({
  availability,
  groundId,
  venueId,
  minPricePaise,
  maxPricePaise,
  openGameMode = false,
  onClearPriceFilter,
  onSlotConflict,
  onSelectNextDay,
}: AvailabilityGridProps) {
  const { slots, timezone, availableSlots, totalSlots } = availability;
  const hasPriceFilter = minPricePaise !== undefined || maxPricePaise !== undefined;
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [applyPriceFilter, setApplyPriceFilter] = useState(hasPriceFilter);

  if (slots.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center text-slate-500">
        <p className="text-sm font-medium">This ground is closed on this day.</p>
        {onSelectNextDay && (
          <button
            type="button"
            onClick={onSelectNextDay}
            className="mt-3 btn-secondary text-xs px-4 py-2"
          >
            Check Tomorrow&apos;s Slots →
          </button>
        )}
      </div>
    );
  }

  const matchesPrice = (pricePaise: number | null) => {
    if (pricePaise == null) return false;
    if (minPricePaise !== undefined && pricePaise < minPricePaise) return false;
    if (maxPricePaise !== undefined && pricePaise > maxPricePaise) return false;
    return true;
  };

  let visibleSlots = slots;
  if (onlyAvailable) {
    visibleSlots = visibleSlots.filter((s) => s.status === 'AVAILABLE');
  }
  if (hasPriceFilter && applyPriceFilter) {
    visibleSlots = visibleSlots.filter((s) => matchesPrice(s.pricePaise));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          <span className="font-semibold text-brand-700">{availableSlots}</span> of {totalSlots} slots available
          <span className="text-xs text-slate-400 ml-2">({timezone})</span>
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {hasPriceFilter && (
            <button
              type="button"
              onClick={() => {
                if (applyPriceFilter && onClearPriceFilter) {
                  setApplyPriceFilter(false);
                  onClearPriceFilter();
                } else {
                  setApplyPriceFilter((prev) => !prev);
                }
              }}
              className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all ${
                applyPriceFilter
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {applyPriceFilter ? 'Showing Matching Price Slots ×' : 'Filter by Price'}
            </button>
          )}

          <div className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setOnlyAvailable(false)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                !onlyAvailable ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Slots ({slots.length})
            </button>
            <button
              type="button"
              onClick={() => setOnlyAvailable(true)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all ${
                onlyAvailable ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Available ({availableSlots})
            </button>
          </div>
        </div>
      </div>

      {visibleSlots.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center space-y-2">
          <p className="text-sm text-slate-600 font-medium">
            No slots match your current filter on this ground and date.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {hasPriceFilter && applyPriceFilter && (
              <button
                type="button"
                onClick={() => setApplyPriceFilter(false)}
                className="btn-secondary text-xs px-4 py-2"
              >
                Show All Price Tiers
              </button>
            )}
            {onSelectNextDay && (
              <button
                type="button"
                onClick={onSelectNextDay}
                className="btn-primary text-xs px-4 py-2"
              >
                View Tomorrow&apos;s Slots →
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {visibleSlots.map((slot) => (
            <SlotCard
              key={slot.startTime}
              slot={slot}
              timezone={timezone}
              groundId={groundId}
              venueId={venueId}
              openGameMode={openGameMode}
              onSlotConflict={onSlotConflict}
            />
          ))}
        </div>
      )}
    </div>
  );
}
