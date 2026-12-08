'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import type { TenantMembership, UserSummary } from '@/types/auth';

type LoginPortalMode = 'player' | 'partner';

function resolveDestination(user: UserSummary | undefined, portalMode: LoginPortalMode | null): string {
  const roles = new Set<string>([
    ...(user?.globalRoles || []),
    ...(user?.memberships?.map((m: TenantMembership) => m.role) || []),
  ]);

  const hasOwner = roles.has('VENUE_OWNER') || roles.has('VENUE_MANAGER');
  const hasStaff = roles.has('GROUND_STAFF');
  const hasFinance = roles.has('FINANCE_MANAGER');
  const hasAdmin = roles.has('PLATFORM_ADMIN');

  if (portalMode === 'player') {
    return '/search';
  }

  if (portalMode === 'partner') {
    if (hasAdmin) return '/admin/dashboard';
    if (hasOwner) return '/owner/dashboard';
    if (hasStaff) return '/staff/dashboard';
    if (hasFinance) return '/owner/finance/summary';
    return '/owner/onboarding';
  }

  // Auto-detect based on account roles
  if (hasAdmin) return '/admin/dashboard';
  if (hasOwner) return '/owner/dashboard';
  if (hasStaff) return '/staff/dashboard';
  if (hasFinance) return '/owner/finance/summary';
  return '/search';
}

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [selectedPortal, setSelectedPortal] = useState<LoginPortalMode | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const result = await login(email, password);
      if (result.success) {
        const roles = new Set<string>([
          ...(result.user?.globalRoles || []),
          ...(result.user?.memberships?.map((m: TenantMembership) => m.role) || []),
        ]);
        const hasPartnerRole =
          roles.has('VENUE_OWNER') ||
          roles.has('VENUE_MANAGER') ||
          roles.has('GROUND_STAFF') ||
          roles.has('FINANCE_MANAGER') ||
          roles.has('PLATFORM_ADMIN');

        if (selectedPortal === 'partner' && !hasPartnerRole) {
          if (typeof window !== 'undefined') {
            sessionStorage.setItem('gf_workspace', 'partner');
          }
          router.push('/owner/onboarding');
          return;
        }

        let target = resolveDestination(result.user, selectedPortal);
        if (typeof window !== 'undefined') {
          if (selectedPortal === 'player') {
            sessionStorage.setItem('gf_workspace', 'player');
          } else if (selectedPortal === 'partner' || target.startsWith('/owner') || target.startsWith('/staff') || target.startsWith('/admin')) {
            sessionStorage.setItem('gf_workspace', 'partner');
          } else {
            sessionStorage.setItem('gf_workspace', 'player');
          }

          const returnUrl = sessionStorage.getItem('returnUrl');
          sessionStorage.removeItem('returnUrl');
          if (returnUrl && returnUrl.startsWith('/') && !returnUrl.startsWith('//')) {
            target = returnUrl;
          }
        }
        router.push(target);
      } else {
        setError(result.error || 'Invalid email or password.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md px-4">
        <Link href="/" className="flex items-center justify-center gap-2 mb-2">
          <div className="w-9 h-9 bg-brand-600 rounded-lg flex items-center justify-center shadow-sm">
            <span className="text-white font-bold text-base">G</span>
          </div>
          <span className="text-2xl font-bold text-slate-900">
            Gryd<span className="text-brand-600">Fynd</span>
          </span>
        </Link>
        <h2 className="mt-4 text-center text-2xl font-bold tracking-tight text-slate-900">
          Sign in to GrydFynd
        </h2>
        <p className="mt-2 text-center text-sm text-slate-600">
          New here?{' '}
          <Link href="/register" className="font-semibold text-brand-600 hover:text-brand-500">
            Create a Player or Turf Owner account
          </Link>
        </p>
      </div>

      <div className="mt-7 sm:mx-auto sm:w-full sm:max-w-md px-4 sm:px-0">
        <div className="bg-white py-7 px-5 shadow-sm border border-slate-200 rounded-2xl sm:px-9">
          {/* Role Workspace Selector */}
          <div className="mb-6">
            <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Choose how you want to sign in
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedPortal('player')}
                className={`rounded-xl border p-3 text-left transition-all ${
                  selectedPortal === 'player'
                    ? 'border-brand-500 bg-brand-50/70 ring-1 ring-brand-500'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-bold text-slate-900">Player</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Book venues &amp; slots</div>
              </button>
              <button
                type="button"
                onClick={() => setSelectedPortal('partner')}
                className={`rounded-xl border p-3 text-left transition-all ${
                  selectedPortal === 'partner'
                    ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-bold text-slate-900">Turf Owner / Staff</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Manage venues &amp; POS</div>
              </button>
            </div>
          </div>

          {error && (
            <div className="mb-4 rounded-lg bg-red-50 p-3 border border-red-200">
              <p className="text-sm text-red-700">{error}</p>
            </div>
          )}

          <form className="space-y-5" onSubmit={handleSubmit}>
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700">
                Email address
              </label>
              <div className="mt-1">
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="block w-full appearance-none rounded-lg border border-slate-300 px-3 py-2 placeholder-slate-400 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 sm:text-sm"
                  placeholder="you@example.com"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                Password
              </label>
              <div className="mt-1">
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="block w-full appearance-none rounded-lg border border-slate-300 px-3 py-2 placeholder-slate-400 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 sm:text-sm"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-lg shadow-sm text-sm font-semibold text-white bg-brand-600 hover:bg-brand-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-500 disabled:opacity-50 transition-colors"
              >
                {isSubmitting ? 'Signing in...' : 'Sign in'}
              </button>
            </div>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-100 text-center">
            <Link href="/search" className="text-xs font-medium text-slate-500 hover:text-brand-600">
              &larr; Continue browsing venues without signing in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
