'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { fetchGround, updateGroundStatus, fetchPricingRules, createPricingRule, deactivatePricingRule } from '@/lib/api/grounds';
import { Ground, PricingRule, GroundStatus, PricingRuleType } from '@/types/venue';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

function GroundDetailContent() {
  const params = useParams();
  const groundId = params.groundId as string;

  const [ground, setGround] = useState<Ground | null>(null);
  const [pricingRules, setPricingRules] = useState<PricingRule[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // New Pricing Rule Form State
  const [ruleName, setRuleName] = useState('');
  const [ruleType, setRuleType] = useState<PricingRuleType>('REGULAR');
  const [dayOfWeek, setDayOfWeek] = useState<string>('ALL'); // 'ALL' or '1'..'7'
  const [startTime, setStartTime] = useState('06:00');
  const [endTime, setEndTime] = useState('16:00');
  const [priceRupees, setPriceRupees] = useState('1000');
  const [priority, setPriority] = useState(0);

  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSubmittingRule, setIsSubmittingRule] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    const [groundRes, rulesRes] = await Promise.all([
      fetchGround(groundId),
      fetchPricingRules(groundId),
    ]);

    if (groundRes.ok && groundRes.data) {
      setGround(groundRes.data);
    } else if (!groundRes.ok) {
      setLoadError(groundRes.error || 'Failed to load ground details.');
    } else {
      setLoadError('Failed to load ground details.');
    }
    if (rulesRes.ok && rulesRes.data) {
      setPricingRules(rulesRes.data);
    }
    setIsLoading(false);
  }, [groundId]);

  useEffect(() => {
    if (groundId) {
      loadData();
    }
  }, [groundId, loadData]);

  const handleStatusChange = async (newStatus: GroundStatus) => {
    if (!ground) return;
    const res = await updateGroundStatus(ground.id, newStatus);
    if (res.ok && res.data) {
      setGround(res.data);
      setActionMessage({ type: 'success', text: `Ground status updated to ${newStatus}.` });
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMessage(null);

    const parsedRupees = parseFloat(priceRupees);
    if (isNaN(parsedRupees) || parsedRupees <= 0) {
      setActionMessage({ type: 'error', text: 'Please enter a valid price in rupees (greater than 0).' });
      return;
    }

    // Convert Rupees to Integer Paise safely
    const pricePaise = Math.round(parsedRupees * 100);

    setIsSubmittingRule(true);

    try {
      const res = await createPricingRule(groundId, {
        ruleName,
        ruleType,
        dayOfWeek: dayOfWeek === 'ALL' ? null : parseInt(dayOfWeek, 10),
        startTime,
        endTime,
        pricePaise,
        priority,
      });

      if (res.ok) {
        setActionMessage({
          type: 'success',
          text: `Pricing rule '${ruleName}' created (₹${parsedRupees.toFixed(2)}/hr).`,
        });
        setRuleName('');
        // Reload rules
        const rulesRes = await fetchPricingRules(groundId);
        if (rulesRes.ok) setPricingRules(rulesRes.data);
      } else {
        setActionMessage({ type: 'error', text: res.error || 'Failed to create pricing rule.' });
      }
    } catch {
      setActionMessage({ type: 'error', text: 'An unexpected error occurred.' });
    } finally {
      setIsSubmittingRule(false);
    }
  };

  const handleDeactivateRule = async (ruleId: string, name: string) => {
    if (!confirm(`Are you sure you want to disable pricing rule '${name}'?`)) return;

    setActionMessage(null);
    const res = await deactivatePricingRule(ruleId);
    if (res.ok) {
      setActionMessage({ type: 'success', text: `Disabled pricing rule '${name}'.` });
      const rulesRes = await fetchPricingRules(groundId);
      if (rulesRes.ok && rulesRes.data) setPricingRules(rulesRes.data);
    } else {
      setActionMessage({ type: 'error', text: res.error || 'Failed to disable rule.' });
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-sm text-gray-500">Loading ground details...</p>
      </div>
    );
  }

  if (loadError || !ground) {
    return (
      <div className="min-h-screen flex flex-col bg-gray-50">
        <Header />
        <main className="flex-grow max-w-2xl w-full mx-auto px-4 py-12 text-center space-y-4">
          <p className="text-sm text-red-600">{loadError || 'Ground not found.'}</p>
          <Link href="/owner/venues" className="inline-block text-xs font-medium text-brand-600 hover:underline">
            &larr; Back to Venues
          </Link>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      <Header />
      <main className="flex-grow max-w-6xl w-full mx-auto px-4 py-8">
        <PageBreadcrumb
          items={[
            { label: 'Owner Portal', href: '/owner/dashboard' },
            { label: 'Venues', href: '/owner/venues' },
            { label: ground.venueName, href: `/owner/venues/${ground.venueId}` },
            { label: ground.name },
          ]}
          backHref={`/owner/venues/${ground.venueId}`}
          backLabel={`Back to ${ground.venueName}`}
        />
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-gray-900">{ground.name}</h1>
              <span
                className={`px-2.5 py-0.5 rounded text-xs font-bold uppercase tracking-wider ${
                  ground.groundStatus === 'ACTIVE'
                    ? 'bg-emerald-100 text-emerald-800'
                    : ground.groundStatus === 'MAINTENANCE'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-gray-100 text-gray-700'
                }`}
              >
                {ground.groundStatus}
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Sport: <span className="font-semibold text-gray-800">{ground.sport.name}</span> &bull; {ground.groundType} &bull; Capacity: {ground.capacity} players
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-gray-500">Operational Status:</span>
            <select
              value={ground.groundStatus}
              onChange={(e) => handleStatusChange(e.target.value as GroundStatus)}
              className="bg-white border border-gray-300 text-xs rounded-lg px-2.5 py-1.5 font-medium text-gray-700 shadow-sm"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="MAINTENANCE">MAINTENANCE</option>
              <option value="INACTIVE">INACTIVE</option>
            </select>
          </div>
        </div>

        {actionMessage && (
          <div
            className={`mb-6 p-3.5 rounded-lg text-xs border ${
              actionMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-red-50 text-red-800 border-red-200'
            }`}
          >
            {actionMessage.text}
          </div>
        )}

        {/* Pricing Rules Section */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Add Rule Form */}
          <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
            <h2 className="text-base font-bold text-gray-900 mb-1">Add Pricing Rule</h2>
            <p className="text-xs text-gray-500 mb-4">
              Configure regular, peak, or weekend rates for this ground.
            </p>

            <form onSubmit={handleCreateRule} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                  Rule Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Weekday Peak Evening"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-xs focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                    Rule Tier
                  </label>
                  <select
                    value={ruleType}
                    onChange={(e) => setRuleType(e.target.value as PricingRuleType)}
                    className="w-full rounded-lg border border-gray-300 px-2 py-2 text-xs focus:border-brand-500 focus:outline-none"
                  >
                    <option value="REGULAR">REGULAR</option>
                    <option value="PEAK">PEAK</option>
                    <option value="OFF_PEAK">OFF_PEAK</option>
                    <option value="WEEKEND">WEEKEND</option>
                    <option value="SPECIAL">SPECIAL</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                    Applies To
                  </label>
                  <select
                    value={dayOfWeek}
                    onChange={(e) => setDayOfWeek(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-2 py-2 text-xs focus:border-brand-500 focus:outline-none"
                  >
                    <option value="ALL">All Days</option>
                    <option value="1">Monday</option>
                    <option value="2">Tuesday</option>
                    <option value="3">Wednesday</option>
                    <option value="4">Thursday</option>
                    <option value="5">Friday</option>
                    <option value="6">Saturday</option>
                    <option value="7">Sunday</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                    Start Time
                  </label>
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs focus:border-brand-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                    End Time
                  </label>
                  <input
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                    Hourly Price (₹) *
                  </label>
                  <div className="relative">
                    <span className="absolute left-2.5 top-2 text-xs text-gray-400">₹</span>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      required
                      placeholder="1200"
                      value={priceRupees}
                      onChange={(e) => setPriceRupees(e.target.value)}
                      className="w-full rounded-lg border border-gray-300 pl-6 pr-2 py-1.5 text-xs font-semibold text-gray-900 focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 uppercase mb-1">
                    Priority
                  </label>
                  <input
                    type="number"
                    value={priority}
                    onChange={(e) => setPriority(parseInt(e.target.value, 10))}
                    className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-xs text-gray-700 focus:border-brand-500 focus:outline-none"
                  />
                  <span className="text-[10px] text-gray-400">Higher overrides lower</span>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmittingRule}
                className="w-full btn-primary py-2 text-xs rounded-lg font-medium shadow-sm mt-2"
              >
                {isSubmittingRule ? 'Saving Rule...' : 'Add Pricing Rule'}
              </button>
            </form>
          </div>

          {/* Pricing Rules Table */}
          <div className="lg:col-span-2 bg-white p-6 rounded-xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-bold text-gray-900">Active Pricing Rules</h2>
                <p className="text-xs text-gray-500">Stored in integer paise and evaluated by priority</p>
              </div>
              <span className="text-xs font-medium bg-gray-100 text-gray-700 px-2.5 py-1 rounded-full">
                {pricingRules.filter((r) => r.active).length} Rules
              </span>
            </div>

            {pricingRules.length === 0 ? (
              <div className="py-12 text-center text-sm text-gray-400">
                No pricing rules configured for this ground.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 uppercase font-medium">
                    <tr>
                      <th className="py-2.5 px-3">Rule Name & Tier</th>
                      <th className="py-2.5 px-3">Applicable Days</th>
                      <th className="py-2.5 px-3">Time Window</th>
                      <th className="py-2.5 px-3">Price / Hour</th>
                      <th className="py-2.5 px-3">Priority</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {pricingRules.map((r) => (
                      <tr key={r.id} className={`hover:bg-gray-50 ${!r.active ? 'opacity-50' : ''}`}>
                        <td className="py-3 px-3">
                          <p className="font-semibold text-gray-900">{r.ruleName}</p>
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              r.ruleType === 'PEAK'
                                ? 'bg-amber-100 text-amber-800'
                                : r.ruleType === 'WEEKEND'
                                ? 'bg-purple-100 text-purple-800'
                                : 'bg-gray-100 text-gray-700'
                            }`}
                          >
                            {r.ruleType}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-gray-700 font-medium">{r.dayName}</td>
                        <td className="py-3 px-3 text-gray-600 font-mono">
                          {r.startTime.substring(0, 5)} - {r.endTime.substring(0, 5)}
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-bold text-gray-900 text-sm">
                            ₹{(r.pricePaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </span>
                          <span className="block text-[10px] text-gray-400 font-mono">
                            {r.pricePaise} paise
                          </span>
                        </td>
                        <td className="py-3 px-3 text-gray-600">{r.priority}</td>
                        <td className="py-3 px-3 text-right">
                          {r.active ? (
                            <button
                              onClick={() => handleDeactivateRule(r.id, r.ruleName)}
                              className="text-red-600 hover:text-red-800 font-medium hover:underline text-[11px]"
                            >
                              Disable
                            </button>
                          ) : (
                            <span className="text-gray-400 italic">Inactive</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function GroundDetailPage() {
  return (
    <ProtectedRoute allowedRoles={['VENUE_OWNER', 'VENUE_MANAGER']}>
      <GroundDetailContent />
    </ProtectedRoute>
  );
}
