'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import { getTenantMembersApi, addStaffApi, revokeStaffApi } from '@/lib/api/tenants';
import { fetchTenantVenues } from '@/lib/api/venues';
import { TenantMember, TenantMembership, RoleType } from '@/types/auth';
import type { Venue } from '@/types/venue';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

const ROLE_LABELS: Record<string, string> = {
  VENUE_OWNER: 'Turf Owner',
  VENUE_MANAGER: 'Venue Manager',
  GROUND_STAFF: 'Ground Staff',
  FINANCE_MANAGER: 'Finance Manager',
  PLATFORM_ADMIN: 'Platform Admin',
};

function OwnerDashboardContent() {
  const { user } = useAuth();
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [venues, setVenues] = useState<Venue[]>([]);
  const [isLoadingVenues, setIsLoadingVenues] = useState(false);
  const [members, setMembers] = useState<TenantMember[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<RoleType>('GROUND_STAFF');
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isSubmittingStaff, setIsSubmittingStaff] = useState(false);

  const memberships: TenantMembership[] = useMemo(
    () => user?.memberships || [],
    [user?.memberships]
  );

  useEffect(() => {
    if (memberships.length > 0 && !selectedTenantId) {
      setSelectedTenantId(memberships[0].tenantId);
    }
  }, [memberships, selectedTenantId]);

  const loadDashboardData = useCallback(async (tenantId: string) => {
    setIsLoadingVenues(true);
    setIsLoadingMembers(true);
    const [venuesRes, membersRes] = await Promise.all([
      fetchTenantVenues(tenantId),
      getTenantMembersApi(tenantId),
    ]);
    if (venuesRes.ok && venuesRes.data) {
      setVenues(venuesRes.data);
    } else {
      setVenues([]);
    }
    if (membersRes.ok && membersRes.data) {
      setMembers(membersRes.data);
    } else {
      setMembers([]);
    }
    setIsLoadingVenues(false);
    setIsLoadingMembers(false);
  }, []);

  useEffect(() => {
    if (selectedTenantId) {
      loadDashboardData(selectedTenantId);
    }
  }, [selectedTenantId, loadDashboardData]);

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenantId || !newStaffEmail) return;

    setIsSubmittingStaff(true);
    setActionMessage(null);

    const res = await addStaffApi(selectedTenantId, {
      email: newStaffEmail,
      role: newStaffRole,
    });

    if (res.ok) {
      setActionMessage({
        type: 'success',
        text: `Added ${newStaffEmail} as ${ROLE_LABELS[newStaffRole] || newStaffRole}.`,
      });
      setNewStaffEmail('');
      loadDashboardData(selectedTenantId);
    } else {
      setActionMessage({ type: 'error', text: res.error || 'Failed to add staff member.' });
    }
    setIsSubmittingStaff(false);
  };

  const handleRevokeStaff = async (userId: string, email: string) => {
    if (!confirm(`Are you sure you want to revoke access for ${email}?`)) return;

    setActionMessage(null);
    const res = await revokeStaffApi(selectedTenantId, userId);
    if (res.ok) {
      setActionMessage({ type: 'success', text: `Revoked access for ${email}.` });
      loadDashboardData(selectedTenantId);
    } else {
      setActionMessage({ type: 'error', text: res.error || 'Failed to revoke staff access.' });
    }
  };

  const activeTenant = memberships.find((m: TenantMembership) => m.tenantId === selectedTenantId);
  const totalGrounds = venues.reduce((sum, v) => sum + (v.groundCount || 0), 0);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Header />
      <main className="flex-grow max-w-6xl w-full mx-auto px-4 py-8 space-y-6">
        <PageBreadcrumb
          items={[
            { label: 'Owner Portal', href: '/owner/dashboard' },
            { label: 'Dashboard' },
          ]}
        />

        {/* Business Header & Primary Actions */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between pb-5 border-b border-slate-200 gap-4">
          <div>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-brand-100 text-brand-800">
              Turf Owner Portal
            </span>
            <h1 className="text-2xl font-bold text-slate-900 mt-1.5">
              {activeTenant ? activeTenant.businessName : 'Owner Dashboard'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage your venues, courts, live bookings, refunds, and facility staff
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {memberships.length > 1 && (
              <select
                value={selectedTenantId}
                onChange={(e) => setSelectedTenantId(e.target.value)}
                className="bg-white border border-slate-300 rounded-lg text-xs px-3 py-2 font-medium text-slate-700 shadow-sm"
              >
                {memberships.map((m: TenantMembership) => (
                  <option key={m.tenantId} value={m.tenantId}>
                    {m.businessName}
                  </option>
                ))}
              </select>
            )}
            <Link
              href={`/owner/venues/new?tenantId=${selectedTenantId}`}
              className="btn-primary text-xs px-3.5 py-2 rounded-lg font-semibold shadow-sm"
            >
              + Add Venue
            </Link>
            <Link
              href="/owner/calendar"
              className="btn-secondary text-xs px-3.5 py-2 rounded-lg font-medium shadow-sm"
            >
              Live Calendar
            </Link>
            <Link
              href="/staff/pos"
              className="btn-secondary text-xs px-3.5 py-2 rounded-lg font-medium shadow-sm"
            >
              Walk-in POS
            </Link>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Link
            href="/owner/venues"
            className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm hover:border-brand-300 transition-colors"
          >
            <span className="text-xs font-semibold uppercase text-slate-400">Your Venues</span>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{venues.length}</p>
            <span className="text-xs font-medium text-brand-700 mt-1 inline-block">
              Manage venues &amp; hours &rarr;
            </span>
          </Link>

          <Link
            href="/owner/venues"
            className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm hover:border-brand-300 transition-colors"
          >
            <span className="text-xs font-semibold uppercase text-slate-400">Grounds / Courts</span>
            <p className="text-2xl font-extrabold text-slate-900 mt-1">{totalGrounds}</p>
            <span className="text-xs font-medium text-slate-500 mt-1 inline-block">
              Configured bookable pitches &amp; courts
            </span>
          </Link>

          <Link
            href="/owner/finance/summary"
            className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm hover:border-blue-300 transition-colors"
          >
            <span className="text-xs font-semibold uppercase text-slate-400">Revenue &amp; Payouts</span>
            <p className="text-2xl font-extrabold text-blue-700 mt-1">Finance</p>
            <span className="text-xs font-medium text-blue-600 mt-1 inline-block">
              View summary &amp; settlements &rarr;
            </span>
          </Link>
        </div>

        {/* Your Venues Section */}
        <section className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Your Sports Venues</h2>
              <p className="text-xs text-slate-500">
                Add grounds, set operating hours, and publish venues so players can book online.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Link
                href="/owner/venues"
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                View All Venues
              </Link>
              <Link
                href={`/owner/venues/new?tenantId=${selectedTenantId}`}
                className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
              >
                + Add Venue
              </Link>
            </div>
          </div>

          {isLoadingVenues ? (
            <div className="py-10 text-center text-sm text-slate-400">Loading your venues...</div>
          ) : venues.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
              <h3 className="text-sm font-bold text-slate-900">No Venues Added Yet</h3>
              <p className="text-xs text-slate-500 mt-1 mb-4">
                Create your first turf venue, then add courts and hourly pricing to go live.
              </p>
              <Link
                href={`/owner/venues/new?tenantId=${selectedTenantId}`}
                className="btn-primary inline-block text-xs px-4 py-2 rounded-lg"
              >
                + Add Your First Venue
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {venues.map((v) => (
                <div
                  key={v.id}
                  className="rounded-xl border border-slate-200 p-4 flex flex-col justify-between hover:border-brand-300 transition-colors"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-bold text-sm text-slate-900">{v.name}</h3>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          v.venueStatus === 'ACTIVE'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {v.venueStatus}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {v.city}, {v.state} &middot; {v.groundCount} {v.groundCount === 1 ? 'ground' : 'grounds'}
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <Link
                      href={`/owner/venues/${v.id}/grounds/new`}
                      className="font-semibold text-slate-600 hover:text-slate-900"
                    >
                      + Add Ground
                    </Link>
                    <Link
                      href={`/owner/venues/${v.id}`}
                      className="font-semibold text-brand-700 hover:underline"
                    >
                      Manage Venue &rarr;
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {actionMessage && (
          <div
            className={`p-3.5 rounded-lg text-sm border ${
              actionMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-red-50 text-red-800 border-red-200'
            }`}
          >
            {actionMessage.text}
          </div>
        )}

        {/* Team & Staff Management */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
            <h3 className="text-base font-semibold text-slate-900 mb-1">Add Staff / Manager</h3>
            <p className="text-xs text-slate-500 mb-4">
              Authorize team members to manage walk-in bookings and venue operations.
            </p>

            <form onSubmit={handleAddStaff} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Staff Email</label>
                <input
                  type="email"
                  required
                  placeholder="staff@turf.com"
                  value={newStaffEmail}
                  onChange={(e) => setNewStaffEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Assigned Role</label>
                <select
                  value={newStaffRole}
                  onChange={(e) => setNewStaffRole(e.target.value as RoleType)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                >
                  <option value="GROUND_STAFF">Ground Staff (POS &amp; Check-in)</option>
                  <option value="VENUE_MANAGER">Venue Manager (Staff &amp; Schedule)</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={isSubmittingStaff}
                className="w-full btn-primary py-2 text-xs rounded-lg font-medium"
              >
                {isSubmittingStaff ? 'Adding...' : 'Add Team Member'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-2 bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Facility Team Members</h3>
                <p className="text-xs text-slate-500">Staff and managers for {activeTenant?.businessName}</p>
              </div>
              <span className="text-xs font-medium bg-slate-100 text-slate-700 px-2.5 py-1 rounded-full">
                {members.length} {members.length === 1 ? 'Member' : 'Members'}
              </span>
            </div>

            {isLoadingMembers ? (
              <div className="py-12 text-center text-sm text-slate-400">Loading team...</div>
            ) : members.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">No members found.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-medium">
                    <tr>
                      <th className="py-2.5 px-3">Name &amp; Email</th>
                      <th className="py-2.5 px-3">Role</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {members.map((member) => (
                      <tr key={member.id} className="hover:bg-slate-50">
                        <td className="py-3 px-3">
                          <p className="font-semibold text-slate-900">{member.fullName}</p>
                          <p className="text-slate-500 text-[11px]">{member.email}</p>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 rounded font-medium ${
                              member.role === 'VENUE_OWNER'
                                ? 'bg-purple-100 text-purple-800'
                                : member.role === 'VENUE_MANAGER'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {ROLE_LABELS[member.role] || member.role}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span className="text-emerald-600 font-semibold">{member.membershipStatus}</span>
                        </td>
                        <td className="py-3 px-3 text-right">
                          {member.role !== 'VENUE_OWNER' && (
                            <button
                              onClick={() => handleRevokeStaff(member.userId, member.email)}
                              className="text-red-600 hover:text-red-800 font-medium hover:underline text-[11px]"
                            >
                              Revoke
                            </button>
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

export default function OwnerDashboardPage() {
  return (
    <ProtectedRoute allowedRoles={['VENUE_OWNER', 'VENUE_MANAGER']}>
      <OwnerDashboardContent />
    </ProtectedRoute>
  );
}
