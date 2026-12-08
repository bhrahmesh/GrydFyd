import React from 'react';
import Link from 'next/link';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface PageBreadcrumbProps {
  items: BreadcrumbItem[];
  backHref?: string;
  backLabel?: string;
}

export function PageBreadcrumb({ items, backHref, backLabel }: PageBreadcrumbProps) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs">
      <ol className="flex flex-wrap items-center gap-1.5 text-slate-500">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={`${item.label}-${idx}`} className="flex items-center gap-1.5">
              {idx > 0 && <span className="text-slate-300">/</span>}
              {item.href && !isLast ? (
                <Link href={item.href} className="font-medium hover:text-brand-600 transition-colors">
                  {item.label}
                </Link>
              ) : (
                <span className="font-semibold text-slate-800 truncate max-w-[220px]">{item.label}</span>
              )}
            </li>
          );
        })}
      </ol>
      {backHref && backLabel && (
        <Link
          href={backHref}
          className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:text-brand-800 hover:underline"
        >
          &larr; {backLabel}
        </Link>
      )}
    </nav>
  );
}
