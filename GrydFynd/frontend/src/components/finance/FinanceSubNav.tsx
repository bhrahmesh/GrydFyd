'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import type { TenantMembership } from '@/types/auth';
import { PageBreadcrumb } from '@/components/ui/PageBreadcrumb';

export function FinanceSubNav() {
  const pathname = usePathname();
  const { user } = useAuth();

  const isFinanceOrAdmin =
    user?.globalRoles?.includes('PLATFORM_ADMIN') ||
    user?.globalRoles?.includes('FINANCE_MANAGER') ||
    user?.memberships?.some((m: TenantMembership) => m.role === 'FINANCE_MANAGER');

  const ownerLinks = [
    { href: '/owner/finance/summary', label: 'Financial Summary' },
    { href: '/owner/finance/settlements', label: 'Settlements & Payouts' },
    { href: '/owner/finance/documents', label: 'Receipts & Statements' },
  ];

  const adminLinks = [
    { href: '/admin/finance/ledger', label: 'General Ledger' },
    { href: '/admin/finance/trial-balance', label: 'Trial Balance' },
    { href: '/admin/finance/posting-review', label: 'Posting Queue' },
    { href: '/admin/finance/reconciliation', label: 'Reconciliation Cases' },
  ];

  const links = isFinanceOrAdmin ? [...ownerLinks, ...adminLinks] : ownerLinks;

  return (
    <div className="mb-6 space-y-3 animate-fade-up">
      <PageBreadcrumb
        items={[
          { label: 'Owner Portal', href: '/owner/dashboard' },
          { label: 'Finance & Payouts' },
        ]}
        backHref="/owner/dashboard"
        backLabel="Back to Owner Dashboard"
      />
      <div className="rounded-xl border border-blue-200/80 bg-blue-50/70 px-4 py-2.5 text-xs text-blue-900 flex items-center justify-between flex-wrap gap-2">
        <span>
          <strong>Accounting &amp; Settlements:</strong> Payment accruals, platform fees, and downloadable PDF statements are tracked here.
        </span>
        {!isFinanceOrAdmin && (
          <span className="font-semibold text-blue-800">Owner Financial View</span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {links.map((l) => {
          const active = pathname === l.href;
          const isAdminLink = l.href.startsWith('/admin/');
          return (
            <Link
              key={l.href}
              href={l.href}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold border transition-all duration-150 ${
                active
                  ? isAdminLink
                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm shadow-blue-600/20'
                    : 'bg-brand-600 text-white border-brand-600 shadow-sm shadow-brand-600/20'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
              }`}
            >
              {l.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
