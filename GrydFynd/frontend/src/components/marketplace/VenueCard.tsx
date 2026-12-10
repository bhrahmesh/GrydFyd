'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { VenueSummaryDto } from '@/lib/api/discovery';
import { BuildingVenueIcon, ClockIcon, MapPinIcon } from '@/components/ui/Icons';

interface VenueCardProps {
  venue: VenueSummaryDto;
  filterContext?: {
    date?: string;
    sport?: string;
    minPricePaise?: number;
    maxPricePaise?: number;
    mode?: string;
  };
}

function formatDistance(meters: number | null): string {
  if (meters === null || meters === undefined) return '';
  if (meters < 1000) return `${Math.round(meters)} m away`;
  return `${(meters / 1000).toFixed(1)} km away`;
}

export default function VenueCard({ venue, filterContext }: VenueCardProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [venue.coverImageUrl]);

  const query = new URLSearchParams();
  if (filterContext?.date) query.set('date', filterContext.date);
  if (filterContext?.sport) query.set('sport', filterContext.sport);
  if (filterContext?.minPricePaise !== undefined) {
    query.set('minPricePaise', String(filterContext.minPricePaise));
  }
  if (filterContext?.maxPricePaise !== undefined) {
    query.set('maxPricePaise', String(filterContext.maxPricePaise));
  }
  if (filterContext?.mode) query.set('mode', filterContext.mode);
  const qs = query.toString();
  const href = qs ? `/venues/${venue.venueId}?${qs}` : `/venues/${venue.venueId}`;

  return (
    <Link href={href} className="group card-interactive block overflow-hidden">
      {/* Cover Image */}
      <div className="relative h-48 bg-slate-100 overflow-hidden">
        {venue.coverImageUrl && !imgError ? (
          <img
            src={venue.coverImageUrl}
            alt={venue.venueName}
            onError={() => setImgError(true)}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-slate-100 text-slate-400">
            <BuildingVenueIcon className="w-10 h-10" />
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-slate-950/55 to-transparent" />

        {/* Sport badges */}
        <div className="absolute bottom-2.5 left-2.5 flex flex-wrap gap-1.5">
          {venue.supportedSports.slice(0, 3).map((sport) => (
            <span
              key={sport}
              className="bg-white/95 backdrop-blur-sm text-xs font-semibold text-slate-700 px-2.5 py-0.5 rounded-full shadow-sm"
            >
              {sport}
            </span>
          ))}
          {venue.supportedSports.length > 3 && (
            <span className="bg-white/95 backdrop-blur-sm text-xs font-medium text-slate-500 px-2 py-0.5 rounded-full">
              +{venue.supportedSports.length - 3}
            </span>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-semibold text-slate-900 text-base leading-snug group-hover:text-brand-700 transition-colors line-clamp-2">
            {venue.venueName}
          </h3>
          {venue.startingPriceDisplay && (
            <div className="text-right flex-shrink-0 rounded-xl bg-brand-50 px-2.5 py-1 border border-brand-100">
              <div className="text-[10px] uppercase tracking-wider text-brand-700 font-semibold">
                {filterContext?.minPricePaise &&
                filterContext?.maxPricePaise &&
                filterContext.minPricePaise === filterContext.maxPricePaise
                  ? 'match'
                  : 'from'}
              </div>
              <div className="font-bold text-brand-700 text-sm">{venue.startingPriceDisplay}</div>
            </div>
          )}
        </div>

        <p className="text-xs text-slate-500 mt-2 flex items-center flex-wrap gap-1.5">
          <MapPinIcon className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
          <span>
            {venue.city}, {venue.state}
          </span>
          {venue.distanceMeters !== null && venue.distanceMeters !== undefined && (
            <span className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
              {formatDistance(venue.distanceMeters)}
            </span>
          )}
        </p>

        {venue.availabilityNote && (
          <div className="mt-2.5 rounded-lg bg-emerald-50 border border-emerald-200/80 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 flex items-center gap-1.5">
            <ClockIcon className="w-3.5 h-3.5 text-emerald-700 flex-shrink-0" />
            <span>{venue.availabilityNote}</span>
          </div>
        )}

        {venue.eligibleGroundCount > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">
              {venue.eligibleGroundCount} ground{venue.eligibleGroundCount !== 1 ? 's' : ''}
            </span>
            <span className="font-semibold text-brand-600 group-hover:translate-x-0.5 transition-transform">
              View &amp; Book →
            </span>
          </div>
        )}
      </div>
    </Link>
  );
}
