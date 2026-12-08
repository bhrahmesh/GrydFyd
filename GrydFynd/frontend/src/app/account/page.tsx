'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import { updateProfileApi } from '@/lib/api/users';
import { TenantMembership } from '@/types/auth';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

const ROLE_LABELS: Record<string, string> = {
  CUSTOMER: 'Player',
  VENUE_OWNER: 'Turf Owner',
  VENUE_MANAGER: 'Venue Manager',
  GROUND_STAFF: 'Ground Staff',
  FINANCE_MANAGER: 'Finance Manager',
  PLATFORM_ADMIN: 'Platform Admin',
};

function AccountContent() {
  const { user, refreshProfile, logout } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsUpdating(true);
    setMessage(null);

    const res = await updateProfileApi({ fullName, phone });
    if (res.ok) {
      await refreshProfile();
      setMessage({ type: 'success', text: 'Profile updated successfully!' });
    } else {
      setMessage({ type: 'error', text: res.error || 'Failed to update profile.' });
    }
    setIsUpdating(false);
  };

  const isOwner =
    user?.globalRoles?.includes('VENUE_OWNER') ||
    user?.memberships?.some((m: TenantMembership) => m.role === 'VENUE_OWNER');
  const isStaff =
    user?.globalRoles?.includes('GROUND_STAFF') ||
    user?.memberships?.some((m: TenantMembership) => m.role === 'GROUND_STAFF');
  const isAdmin = user?.globalRoles?.includes('PLATFORM_ADMIN');

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      <Header />
      <main className="flex-grow max-w-4xl w-full mx-auto px-4 py-8">
        <PageBreadcrumb
          items={[
            { label: 'Home', href: '/' },
            { label: 'My Account' },
          ]}
        />
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">User Account & Profile</h1>
            <p className="text-sm text-gray-500">Manage your credentials, roles, and tenant associations.</p>
          </div>
          <button
            onClick={() => logout()}
            className="px-4 py-2 text-sm font-medium text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors border border-red-200"
          >
            Sign Out
          </button>
        </div>

        {/* Quick Navigation Panels */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          {isOwner && (
            <Link
              href="/owner/dashboard"
              className="p-5 bg-white border border-brand-200 rounded-xl shadow-sm hover:border-brand-500 hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div>
                <span className="inline-block px-2 py-0.5 text-xs font-semibold bg-brand-100 text-brand-800 rounded mb-2">
                  Owner Portal
                </span>
                <h3 className="font-semibold text-gray-900">Manage Your Venues</h3>
                <p className="text-xs text-gray-500 mt-1">Calendar, grounds, staff, and pricing settings.</p>
              </div>
              <span className="text-xs font-medium text-brand-600 mt-4 flex items-center gap-1">
                Go to Dashboard &rarr;
              </span>
            </Link>
          )}

          {!isOwner && (
            <Link
              href="/owner/onboarding"
              className="p-5 bg-white border border-gray-200 rounded-xl shadow-sm hover:border-brand-500 hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div>
                <span className="inline-block px-2 py-0.5 text-xs font-semibold bg-emerald-100 text-emerald-800 rounded mb-2">
                  Register Facility
                </span>
                <h3 className="font-semibold text-gray-900">List Your Turf Business</h3>
                <p className="text-xs text-gray-500 mt-1">Become a GrydFynd partner and manage your turf calendar.</p>
              </div>
              <span className="text-xs font-medium text-brand-600 mt-4 flex items-center gap-1">
                Start Onboarding &rarr;
              </span>
            </Link>
          )}

          {isStaff && (
            <Link
              href="/staff/dashboard"
              className="p-5 bg-white border border-amber-200 rounded-xl shadow-sm hover:border-amber-500 hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div>
                <span className="inline-block px-2 py-0.5 text-xs font-semibold bg-amber-100 text-amber-800 rounded mb-2">
                  Staff POS
                </span>
                <h3 className="font-semibold text-gray-900">Walk-in & Phone Bookings</h3>
                <p className="text-xs text-gray-500 mt-1">Fast slot booking interface for on-ground staff.</p>
              </div>
              <span className="text-xs font-medium text-amber-600 mt-4 flex items-center gap-1">
                Open Staff POS &rarr;
              </span>
            </Link>
          )}

          {isAdmin && (
            <Link
              href="/admin/dashboard"
              className="p-5 bg-white border border-purple-200 rounded-xl shadow-sm hover:border-purple-500 hover:shadow-md transition-all flex flex-col justify-between"
            >
              <div>
                <span className="inline-block px-2 py-0.5 text-xs font-semibold bg-purple-100 text-purple-800 rounded mb-2">
                  Platform Admin
                </span>
                <h3 className="font-semibold text-gray-900">Platform Control</h3>
                <p className="text-xs text-gray-500 mt-1">Tenant verification, user audits, system metrics.</p>
              </div>
              <span className="text-xs font-medium text-purple-600 mt-4 flex items-center gap-1">
                Admin Panel &rarr;
              </span>
            </Link>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Profile Form */}
          <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Edit Profile</h2>
            {message && (
              <div
                className={`mb-4 p-3 rounded-lg text-sm border ${
                  message.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-red-50 text-red-800 border-red-200'
                }`}
              >
                {message.text}
              </div>
            )}
            <form onSubmit={handleUpdate} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">Email (Read Only)</label>
                <input
                  type="email"
                  disabled
                  value={user?.email || ''}
                  className="mt-1 block w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700">Phone Number</label>
                <input
                  type="tel"
                  placeholder="+91 9876543210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <button
                type="submit"
                disabled={isUpdating}
                className="w-full btn-primary py-2 text-sm rounded-lg"
              >
                {isUpdating ? 'Saving...' : 'Save Profile'}
              </button>
            </form>
          </div>

          {/* Account Details & Multi-Tenant Info */}
          <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm flex flex-col justify-between">
            <div>
              <h2 className="text-lg font-semibold text-gray-900 mb-4">Security & Roles</h2>
              <div className="space-y-3">
                <div>
                  <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Account ID</span>
                  <p className="text-xs font-mono text-gray-600 mt-0.5 break-all">{user?.id}</p>
                </div>

                <div>
                  <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Account Roles</span>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {user?.globalRoles?.map((role) => (
                      <span
                        key={role}
                        className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-brand-50 text-brand-700 border border-brand-200"
                      >
                        {ROLE_LABELS[role] || role}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
                    Associated Facilities ({user?.memberships?.length || 0})
                  </span>
                  {user?.memberships && user.memberships.length > 0 ? (
                    <div className="mt-2 space-y-2">
                      {user.memberships.map((m: TenantMembership) => (
                        <div
                          key={m.tenantId}
                          className="p-2.5 bg-gray-50 rounded-lg border border-gray-200 flex items-center justify-between text-xs"
                        >
                          <div>
                            <p className="font-semibold text-gray-800">{m.businessName}</p>
                          </div>
                          <span className="px-2 py-0.5 bg-brand-100 text-brand-800 rounded font-medium">
                            {ROLE_LABELS[m.role] || m.role}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-gray-500 mt-1 italic">No associated turf businesses yet.</p>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-gray-100">
              <p className="text-xs text-gray-400">
                Your permissions are scoped strictly to your bookings and assigned facilities.
              </p>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function AccountPage() {
  return (
    <ProtectedRoute>
      <AccountContent />
    </ProtectedRoute>
  );
}
