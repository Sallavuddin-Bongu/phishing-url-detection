import type { ReactNode } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { Logo } from './Layout'
import { PageLoader } from './ui'
import UrlAnatomy from './UrlAnatomy'

/** Only logged-in users. (The backend enforces this too - this is just navigation.) */
export function ProtectedRoute() {
  const { user, loading } = useAuth()
  const loc = useLocation()
  if (loading) return <PageLoader />
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />
  return <Outlet />
}

/** Only admins. The backend re-checks the role on every admin API call. */
export function AdminRoute() {
  const { user } = useAuth()
  if (user?.role !== 'admin') return <Navigate to="/dashboard" replace />
  return <Outlet />
}

/** Login/register pages: redirect away if already logged in. */
export function GuestRoute() {
  const { user, loading } = useAuth()
  const loc = useLocation() as { state?: { from?: string } }
  if (loading) return <PageLoader />
  if (user) return <Navigate to={loc.state?.from ?? (user.role === 'admin' ? '/admin' : '/dashboard')} replace />
  return <Outlet />
}

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-5 py-8 sm:px-10">
        <Link to="/" className="w-fit"><Logo /></Link>
        <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center py-10 animate-fade-up">
          <h1 className="font-display text-[2.4rem] font-bold leading-tight tracking-tight text-ice">{title}</h1>
          {subtitle && <p className="mt-2 text-[15px] text-fog">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-6 text-sm text-fog">{footer}</div>}
        </div>
      </div>
      <aside className="relative hidden overflow-hidden border-l border-navy-700/70 bg-navy-900/60 lg:flex lg:flex-col lg:justify-center lg:px-14"
        aria-label="Example of a phishing link taken apart">
        <div aria-hidden className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full"
          style={{ background: 'repeating-radial-gradient(circle, rgb(var(--brand-rgb) / .12) 0 1px, transparent 1px 46px)' }} />
        <p className="relative max-w-[30ch] font-display text-3xl font-bold leading-tight tracking-tight text-ice">
          This is what we see when someone sends you a “bank update” link.
        </p>
        <div className="relative mt-10 card bg-navy-950/70">
          <UrlAnatomy url="http://sbi-kyc-update.in/login.php?redirect=account" delay={0.3}
            features={{ domain_hyphens: 2, suspicious_keyword_count: 3, has_php_or_exe: 1, has_redirect_pattern: 1 }}
            lookalike={{ is_lookalike: true, target_brand: 'sbi', official_domain: 'sbi.co.in' }} />
        </div>
        <p className="relative mt-6 text-sm text-fog">Real verdict from our model: phishing, 76/100. The real site is sbi.co.in.</p>
      </aside>
    </div>
  )
}
