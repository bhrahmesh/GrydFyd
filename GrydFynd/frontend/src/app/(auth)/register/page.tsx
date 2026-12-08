'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { createTenantApi } from '@/lib/api/tenants';

type SignupAccountRole = 'player' | 'owner';

function RegisterFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { register, refreshProfile } = useAuth();

  const [accountRole, setAccountRole] = useState<SignupAccountRole>('player');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Turf Owner facility fields collected directly during owner signup
  const [businessName, setBusinessName] = useState('');
  const [businessPhone, setBusinessPhone] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const roleParam = searchParams.get('role');
    if (roleParam === 'owner' || roleParam === 'partner') {
      setAccountRole('owner');
    }
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (accountRole === 'owner') {
      if (!businessName.trim() || !city.trim() || !stateName.trim()) {
        setError('Please enter your Turf / Business Name, City, and State.');
        return;
      }
    }

    setIsSubmitting(true);

    try {
      const result = await register(fullName, email, password);
      if (!result.success) {
        setError(result.error || 'Registration failed.');
        return;
      }

      if (accountRole === 'owner') {
        const tenantRes = await createTenantApi({
          businessName: businessName.trim(),
          businessEmail: email.trim(),
          businessPhone: businessPhone.trim() || undefined,
          city: city.trim(),
          state: stateName.trim(),
        });

        await refreshProfile();
        if (typeof window !== 'undefined') {
          sessionStorage.setItem('gf_workspace', 'partner');
          sessionStorage.removeItem('returnUrl');
        }

        if (tenantRes.ok) {
          router.push('/owner/dashboard');
        } else {
          router.push('/owner/onboarding');
        }
        return;
      }

      if (typeof window !== 'undefined') {
        sessionStorage.setItem('gf_workspace', 'player');
        const returnUrl = sessionStorage.getItem('returnUrl');
        sessionStorage.removeItem('returnUrl');
        if (returnUrl && returnUrl.startsWith('/') && !returnUrl.startsWith('//')) {
          router.push(returnUrl);
          return;
        }
      }
      router.push('/search');
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 sm:px-6 lg:px-8">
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
          {accountRole === 'owner' ? 'Create Your Turf Owner Account' : 'Create Your Player Account'}
        </h2>
        <p className="mt-2 text-center text-sm text-slate-600">
          Already have an account?{' '}
          <Link href="/login" className="font-semibold text-brand-600 hover:text-brand-500">
            Sign in
          </Link>
        </p>
      </div>

      <div className="mt-7 sm:mx-auto sm:w-full sm:max-w-md px-4 sm:px-0">
        <div className="bg-white py-7 px-5 shadow-sm border border-slate-200 rounded-2xl sm:px-9">
          {/* Role Selection at Signup */}
          <div className="mb-6">
            <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              I am joining as a
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAccountRole('player');
                }}
                className={`rounded-xl border p-3 text-left transition-all ${
                  accountRole === 'player'
                    ? 'border-brand-500 bg-brand-50/70 ring-1 ring-brand-500'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-bold text-slate-900">Player</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Book turfs &amp; courts</div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAccountRole('owner');
                }}
                className={`rounded-xl border p-3 text-left transition-all ${
                  accountRole === 'owner'
                    ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-500'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-bold text-slate-900">Turf Owner</div>
                <div className="text-[11px] text-slate-500 mt-0.5">Manage venues &amp; slots</div>
              </button>
            </div>
          </div>

          {error && (
            <div className="mb-4 rounded-lg bg-red-50 p-3 border border-red-200">
              <p className="text-sm text-red-700">{error}</p>
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label htmlFor="fullName" className="block text-sm font-medium text-slate-700">
                Full Name
              </label>
              <input
                id="fullName"
                name="fullName"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 block w-full appearance-none rounded-lg border border-slate-300 px-3 py-2 placeholder-slate-400 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 sm:text-sm"
                placeholder={accountRole === 'owner' ? 'Arjun Sharma' : 'Virat Kohli'}
              />
            </div>

            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700">
                Email address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 block w-full appearance-none rounded-lg border border-slate-300 px-3 py-2 placeholder-slate-400 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 sm:text-sm"
                placeholder={accountRole === 'owner' ? 'owner@myarena.in' : 'player@example.com'}
              />
            </div>

            {accountRole === 'owner' && (
              <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-4 space-y-3">
                <span className="block text-xs font-bold uppercase tracking-wider text-blue-800">
                  Turf Business Details
                </span>
                <div>
                  <label htmlFor="businessName" className="block text-xs font-semibold text-slate-700">
                    Turf / Facility Business Name *
                  </label>
                  <input
                    id="businessName"
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g. Victory Turf & Sports Arena"
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="ownerCity" className="block text-xs font-semibold text-slate-700">
                      City *
                    </label>
                    <input
                      id="ownerCity"
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Chennai"
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="ownerState" className="block text-xs font-semibold text-slate-700">
                      State *
                    </label>
                    <input
                      id="ownerState"
                      type="text"
                      required
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                      placeholder="Tamil Nadu"
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="businessPhone" className="block text-xs font-semibold text-slate-700">
                    Contact Phone
                  </label>
                  <input
                    id="businessPhone"
                    type="tel"
                    value={businessPhone}
                    onChange={(e) => setBusinessPhone(e.target.value)}
                    placeholder="+91 9876543210"
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                Password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 block w-full appearance-none rounded-lg border border-slate-300 px-3 py-2 placeholder-slate-400 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 sm:text-sm"
                placeholder="••••••••"
              />
              <p className="mt-1 text-xs text-slate-500">Must be at least 8 characters.</p>
            </div>

            <div>
              <label htmlFor="confirmPassword" className="block text-sm font-medium text-slate-700">
                Confirm Password
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 block w-full appearance-none rounded-lg border border-slate-300 px-3 py-2 placeholder-slate-400 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 sm:text-sm"
                placeholder="••••••••"
              />
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full flex justify-center py-2.5 px-4 border border-transparent rounded-lg shadow-sm text-sm font-semibold text-white focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:opacity-50 transition-colors ${
                  accountRole === 'owner'
                    ? 'bg-blue-600 hover:bg-blue-700 focus:ring-blue-500'
                    : 'bg-brand-600 hover:bg-brand-700 focus:ring-brand-500'
                }`}
              >
                {isSubmitting
                  ? accountRole === 'owner'
                    ? 'Setting up Owner Portal...'
                    : 'Creating account...'
                  : accountRole === 'owner'
                    ? 'Create Turf Owner Account'
                    : 'Create Player Account'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
          Loading registration...
        </div>
      }
    >
      <RegisterFormContent />
    </Suspense>
  );
}
