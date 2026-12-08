'use client';

import React from 'react';
import Link from 'next/link';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { useAuth } from '@/hooks/useAuth';
import Header from '@/components/ui/Header';
import Footer from '@/components/ui/Footer';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

function AdminDashboardContent() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Header />
      <main className="flex-grow max-w-5xl w-full mx-auto px-4 py-8">
        <PageBreadcrumb
          items={[
            { label: 'Admin Portal', href: '/admin/dashboard' },
            { label: 'Overview' },
          ]}
        />

        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-800">
              Platform Administration
            </span>
            <h1 className="text-2xl font-bold text-slate-900 mt-1">GrydFynd Platform Governance</h1>
            <p className="text-xs text-slate-500">
              Signed in as {user?.fullName} ({user?.email})
            </p>
          </div>
          <Link
            href="/account"
            className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
          >
            Account Settings
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <Link
            href="/admin/finance/trial-balance"
            className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm hover:border-blue-400 transition-colors"
          >
            <span className="text-xs font-semibold text-blue-600 uppercase">Accounting</span>
            <p className="text-base font-bold text-slate-900 mt-1">Trial Balance</p>
            <span className="text-xs text-slate-500 mt-1 block">Verify debit/credit balance integrity</span>
          </Link>

          <Link
            href="/admin/finance/ledger"
            className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm hover:border-blue-400 transition-colors"
          >
            <span className="text-xs font-semibold text-blue-600 uppercase">Journal</span>
            <p className="text-base font-bold text-slate-900 mt-1">General Ledger</p>
            <span className="text-xs text-slate-500 mt-1 block">Inspect financial transactions &amp; accounts</span>
          </Link>

          <Link
            href="/admin/finance/reconciliation"
            className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm hover:border-blue-400 transition-colors"
          >
            <span className="text-xs font-semibold text-blue-600 uppercase">Payments</span>
            <p className="text-base font-bold text-slate-900 mt-1">Reconciliation</p>
            <span className="text-xs text-slate-500 mt-1 block">Resolve payment &amp; refund cases</span>
          </Link>

          <Link
            href="/admin/finance/posting-review"
            className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm hover:border-blue-400 transition-colors"
          >
            <span className="text-xs font-semibold text-blue-600 uppercase">Audit Queue</span>
            <p className="text-base font-bold text-slate-900 mt-1">Posting Queue</p>
            <span className="text-xs text-slate-500 mt-1 block">Review pending ledger postings</span>
          </Link>
        </div>

        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900 mb-2">Role Isolation &amp; Access Controls</h2>
          <p className="text-sm text-slate-600">
            Access across facilities, staff terminals, finance operations, and platform controls is strictly isolated by role.
            Only authorized platform administrators can view cross-facility financial ledgers and reconciliation workflows.
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function AdminDashboardPage() {
  return (
    <ProtectedRoute allowedRoles={['PLATFORM_ADMIN']}>
      <AdminDashboardContent />
    </ProtectedRoute>
  );
}
