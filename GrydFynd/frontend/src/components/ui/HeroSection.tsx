import Link from 'next/link';

/**
 * GrydFynd Hero Section
 */
export default function HeroSection() {
  return (
    <section className="relative bg-white overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-24 sm:py-32">
        <div className="text-center max-w-3xl mx-auto">
          {/* Badge */}
          <div className="inline-flex items-center gap-2 bg-brand-50 text-brand-700 text-xs font-semibold px-3 py-1.5 rounded-full mb-6 border border-brand-200">
            <span className="w-1.5 h-1.5 bg-brand-500 rounded-full" />
            Instant Turf &amp; Court Booking across India
          </div>

          {/* Headline */}
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-gray-900 mb-6 leading-tight">
            Book Sports Facilities{' '}
            <span className="text-brand-600">Instantly</span>
          </h1>

          {/* Subheadline */}
          <p className="text-lg sm:text-xl text-gray-600 mb-10 leading-relaxed">
            GrydFynd connects players with turf owners across India.
            Discover venues, check real-time availability, and book your slot
            — with zero double bookings, guaranteed.
          </p>

          {/* CTAs */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link href="/search" className="btn-primary w-full sm:w-auto text-center">
              Explore Venues
            </Link>
            <Link href="/owner/onboarding" className="btn-secondary w-full sm:w-auto text-center">
              I&apos;m a Venue Owner →
            </Link>
          </div>

          {/* Social proof */}
          <p className="mt-10 text-sm text-gray-400">
            🏟️ Multi-sport · 🔒 No double bookings · 📱 Mobile-ready · 💳 Instant payments
          </p>
        </div>
      </div>

      {/* Background decoration */}
      <div
        className="absolute inset-0 -z-10 opacity-5"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 50%, #22c55e 0%, transparent 50%), radial-gradient(circle at 80% 50%, #16a34a 0%, transparent 50%)',
        }}
      />
    </section>
  );
}
