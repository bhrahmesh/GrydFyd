'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import { createTenantApi } from '@/lib/api/tenants';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

function OnboardingContent() {
  const router = useRouter();
  const { user, refreshProfile } = useAuth();
  const [businessName, setBusinessName] = useState('');
  const [businessEmail, setBusinessEmail] = useState(user?.email || '');
  const [businessPhone, setBusinessPhone] = useState(user?.phone || '');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await createTenantApi({
        businessName,
        businessEmail,
        businessPhone,
        city,
        state,
      });

      if (res.ok) {
        await refreshProfile();
        router.push('/owner/dashboard');
      } else {
        setError(res.error || 'Failed to create business profile.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-gray-50">
      <Header />
      <main className="flex-grow max-w-2xl w-full mx-auto px-4 py-10">
        <PageBreadcrumb
          items={[
            { label: 'Home', href: '/' },
            { label: 'Register Sports Facility' },
          ]}
          backHref="/search"
          backLabel="Back to Find Venues"
        />
        <div className="text-center mb-8">
          <span className="px-3 py-1 rounded-full text-xs font-semibold bg-brand-100 text-brand-800">
            Turf Partner Onboarding
          </span>
          <h1 className="text-3xl font-bold text-gray-900 mt-3">Register Your Turf Facility</h1>
          <p className="text-sm text-gray-600 mt-2">
            Set up your business profile to add sports venues, configure pricing, and manage live bookings.
          </p>
        </div>

        <div className="bg-white p-8 rounded-xl border border-gray-200 shadow-sm">
          {error && (
            <div className="mb-6 p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="businessName" className="block text-sm font-medium text-gray-700">
                Business / Facility Legal Name *
              </label>
              <input
                id="businessName"
                type="text"
                required
                placeholder="e.g. Smash & Score Arena Pvt Ltd"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="businessEmail" className="block text-sm font-medium text-gray-700">
                  Business Contact Email
                </label>
                <input
                  id="businessEmail"
                  type="email"
                  placeholder="contact@smasharena.com"
                  value={businessEmail}
                  onChange={(e) => setBusinessEmail(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label htmlFor="businessPhone" className="block text-sm font-medium text-gray-700">
                  Business Contact Phone
                </label>
                <input
                  id="businessPhone"
                  type="tel"
                  placeholder="+91 9876543210"
                  value={businessPhone}
                  onChange={(e) => setBusinessPhone(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="city" className="block text-sm font-medium text-gray-700">
                  City *
                </label>
                <input
                  id="city"
                  type="text"
                  required
                  placeholder="Bengaluru"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>

              <div>
                <label htmlFor="state" className="block text-sm font-medium text-gray-700">
                  State *
                </label>
                <input
                  id="state"
                  type="text"
                  required
                  placeholder="Karnataka"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-gray-100 flex items-center justify-between">
              <Link
                href="/search"
                className="px-4 py-2 text-sm font-medium text-gray-600 hover:text-gray-900"
              >
                Cancel
              </Link>
              <button
                type="submit"
                disabled={isSubmitting}
                className="btn-primary px-6 py-2.5 text-sm rounded-lg"
              >
                {isSubmitting ? 'Creating Facility...' : 'Complete Onboarding'}
              </button>
            </div>
          </form>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <ProtectedRoute>
      <OnboardingContent />
    </ProtectedRoute>
  );
}
