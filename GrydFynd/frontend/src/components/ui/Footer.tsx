import Link from 'next/link';

/**
 * GrydFynd Footer
 */
export default function Footer() {
  return (
    <footer className="bg-white border-t border-slate-200/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-start">
          {/* Brand */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 bg-gradient-to-br from-brand-500 to-brand-700 rounded-lg flex items-center justify-center shadow-sm shadow-brand-600/20">
                <span className="text-white font-bold text-xs">G</span>
              </div>
              <span className="font-bold text-lg text-slate-900">
                Gryd<span className="text-brand-600">Fynd</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
              Multi-tenant sports facility booking, real-time calendar management, and staff POS across India.
            </p>
          </div>

          {/* Explore Links */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Players</div>
            <div className="flex flex-col gap-2 text-sm text-slate-600">
              <Link href="/search" className="hover:text-brand-600 transition-colors w-fit">Find Venues</Link>
              <Link href="/bookings" className="hover:text-brand-600 transition-colors w-fit">My Bookings</Link>
              <Link href="/#how-it-works" className="hover:text-brand-600 transition-colors w-fit">How It Works</Link>
            </div>
          </div>

          {/* Partner & Support Links */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Facility Partners</div>
            <div className="flex flex-col gap-2 text-sm text-slate-600">
              <Link href="/owner/onboarding" className="hover:text-blue-600 transition-colors w-fit">For Turf Owners</Link>
              <Link href="/owner/calendar" className="hover:text-blue-600 transition-colors w-fit">Owner Calendar</Link>
              <a href="mailto:support@grydfynd.in" className="hover:text-brand-600 transition-colors w-fit">
                Contact Support
              </a>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-xs text-slate-400">
            &copy; {new Date().getFullYear()} GrydFynd. Made in India.
          </p>
          <span className="text-xs text-slate-400">
            Zero double bookings &middot; Real-time slot availability
          </span>
        </div>
      </div>
    </footer>
  );
}
