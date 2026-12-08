'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import { getTenantMembersApi, addStaffApi, revokeStaffApi } from '@/lib/api/tenants';
import { TenantMember, TenantMembership, RoleType } from '@/types/auth';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

function OwnerDashboardContent() {
  const { user } = useAuth();
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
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

  const loadMembers = useCallback(async (tenantId: string) => {
    setIsLoadingMembers(true);
    const res = await getTenantMembersApi(tenantId);
    if (res.ok && res.data) {
      setMembers(res.data);
    } else {
      setMembers([]);
    }
    setIsLoadingMembers(false);
  }, []);

  useEffect(() => {
    if (selectedTenantId) {
      loadMembers(selectedTenantId);
    }
  }, [selectedTenantId, loadMembers]);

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
      setActionMessage({ type: 'success', text: `Added ${newStaffEmail} as ${newStaffRole}!` });
      setNewStaffEmail('');
      loadMembers(selectedTenantId);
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
      loadMembers(selectedTenantId);
    } else {
      setActionMessage({ type: 'error', text: res.error || 'Failed to revoke staff access.' });
    }
  };

  const activeTenant = memberships.find((m: TenantMembership) => m.tenantId === selectedTenantId);

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      <Header />
      <main className="flex-grow max-w-6xl w-full mx-auto px-4 py-8">
        <PageBreadcrumb
          items={[
            { label: 'Owner Portal', href: '/owner/dashboard' },
            { label: 'Dashboard' },
          ]}
        />
        {/* Top Header & Tenant Selector */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between pb-6 border-b border-gray-200 gap-4">
          <div>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-brand-100 text-brand-800">
              Turf Owner Portal
            </span>
            <h1 className="text-2xl font-bold text-gray-900 mt-1">
              {activeTenant ? activeTenant.businessName : 'Business Dashboard'}
            </h1>
            <p className="text-xs text-gray-500 mt-0.5">
              Manage your venues, staff permissions, live schedule, and refunds
            </p>
          </div>

          <div className="flex items-center gap-3">
            {memberships.length > 1 && (
              <select
                value={selectedTenantId}
                onChange={(e) => setSelectedTenantId(e.target.value)}
                className="bg-white border border-gray-300 rounded-lg text-sm px-3 py-2 font-medium text-gray-700 shadow-sm"
              >
                {memberships.map((m: TenantMembership) => (
                  <option key={m.tenantId} value={m.tenantId}>
                    {m.businessName} ({m.role})
                  </option>
                ))}
              </select>
            )}
            <Link
              href="/owner/calendar"
              className="btn-primary text-xs px-3.5 py-2 rounded-lg font-medium shadow-sm"
            >
              📅 Unified Calendar
            </Link>
            <Link
              href="/owner/refunds"
              className="btn-secondary text-xs px-3.5 py-2 rounded-lg font-medium shadow-sm"
            >
              💸 Refunds & Policy
            </Link>
            <Link
              href="/owner/venues"
              className="btn-secondary text-xs px-3.5 py-2 rounded-lg font-medium shadow-sm"
            >
              🏟️ Manage Venues & Courts
            </Link>
            <Link
              href="/owner/onboarding"
              className="btn-secondary text-xs px-3.5 py-2 rounded-lg font-medium"
            >
              + Add Another Facility
            </Link>
          </div>
        </div>

        <div className="my-6 p-4 bg-brand-50 border border-brand-200 rounded-xl flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-brand-700 text-xl font-bold">🏟️</span>
            <div>
              <h4 className="text-sm font-semibold text-brand-900">
                Venue, Court &amp; Pricing Management
              </h4>
              <p className="text-xs text-brand-700">
                Configure your sports facilities, courts or turfs, weekly operating hours, and hourly pricing rules.
              </p>
            </div>
          </div>
          <Link
            href={`/owner/venues/new?tenantId=${selectedTenantId}`}
            className="btn-primary text-xs px-3 py-1.5 rounded-lg whitespace-nowrap ml-4"
          >
            + Add Venue
          </Link>
        </div>

        {/* Action Message Alert */}
        {actionMessage && (
          <div
            className={`mb-6 p-3.5 rounded-lg text-sm border ${
              actionMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-red-50 text-red-800 border-red-200'
            }`}
          >
            {actionMessage.text}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Add Staff Form */}
          <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
            <h3 className="text-base font-semibold text-gray-900 mb-1">Add Staff / Manager</h3>
            <p className="text-xs text-gray-500 mb-4">
              Authorize ground staff to manage walk-ins and bookings for this facility.
            </p>

            <form onSubmit={handleAddStaff} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Staff Email</label>
                <input
                  type="email"
                  required
                  placeholder="staff@turf.com"
                  value={newStaffEmail}
                  onChange={(e) => setNewStaffEmail(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Assigned Role</label>
                <select
                  value={newStaffRole}
                  onChange={(e) => setNewStaffRole(e.target.value as RoleType)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                >
                  <option value="GROUND_STAFF">GROUND_STAFF (POS & Check-in)</option>
                  <option value="VENUE_MANAGER">VENUE_MANAGER (Staff & Slot Mgmt)</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={isSubmittingStaff}
                className="w-full btn-primary py-2 text-xs rounded-lg font-medium"
              >
                {isSubmittingStaff ? 'Inviting...' : 'Assign Role'}
              </button>
            </form>
          </div>

          {/* Members List */}
          <div className="lg:col-span-2 bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-gray-900">Tenant Team Members</h3>
                <p className="text-xs text-gray-500">Users authorized under {activeTenant?.businessName}</p>
              </div>
              <span className="text-xs font-medium bg-gray-100 text-gray-700 px-2.5 py-1 rounded-full">
                {members.length} Members
              </span>
            </div>

            {isLoadingMembers ? (
              <div className="py-12 text-center text-sm text-gray-400">Loading members...</div>
            ) : members.length === 0 ? (
              <div className="py-12 text-center text-sm text-gray-400">No members found.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 uppercase font-medium">
                    <tr>
                      <th className="py-2.5 px-3">Name & Email</th>
                      <th className="py-2.5 px-3">Role</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {members.map((member) => (
                      <tr key={member.id} className="hover:bg-gray-50">
                        <td className="py-3 px-3">
                          <p className="font-semibold text-gray-900">{member.fullName}</p>
                          <p className="text-gray-500 text-[11px]">{member.email}</p>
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
                            {member.role}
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
