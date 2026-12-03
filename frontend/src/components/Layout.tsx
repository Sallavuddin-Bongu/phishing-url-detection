import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Activity, BarChart3, BrainCircuit, FishOff, History, LayoutDashboard, LogOut, Menu, ScanSearch, Settings, Shield, User, Users, X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'

const userNav = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/scanner', label: 'Scan a link', icon: ScanSearch },
  { to: '/history', label: 'History', icon: History },
  { to: '/analytics', label: 'Analytics', icon: BarChart3 },
  { to: '/profile', label: 'Profile', icon: User },
  { to: '/settings', label: 'Settings', icon: Settings },
]
const adminNav = [
  { to: '/admin', label: 'Overview', icon: Shield },
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/scans', label: 'URL monitoring', icon: Activity },
  { to: '/admin/model', label: 'Model & feedback', icon: BrainCircuit },
]

/** Logo: a fish crossed out - "no phishing". */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="relative flex h-9 w-9 items-center justify-center rounded-[11px] text-white"
        style={{ backgroundImage: 'linear-gradient(135deg, var(--color-blue-500), var(--brand-2))', boxShadow: 'inset 0 1px 0 rgb(255 255 255 / .25), 0 6px 18px -6px rgb(var(--brand-rgb) / .8)' }}>
        <FishOff className="h-5 w-5" strokeWidth={2.2} />
      </span>
      {!compact && <span className="font-display text-[19px] font-bold tracking-tight text-ice">PhishGuard</span>}
    </span>
  )
}

export default function Layout() {
  const { user, logout } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const loc = useLocation()
  const [open, setOpen] = useState(false)

  const doLogout = async () => {
    await logout()
    toast.success('You have been logged out.')
    navigate('/login', { replace: true, state: {} }) // explicit logout: don't return to the old page
  }
  const link = ({ isActive }: { isActive: boolean }) =>
    `group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] font-medium transition-colors duration-200 ${
      isActive ? 'bg-navy-800 text-ice' : 'text-fog hover:bg-navy-800/60 hover:text-ice'}`
  const marker = (active: boolean) => (
    <span aria-hidden className={`absolute -left-4 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-blue-500 transition-all duration-300 ${active ? 'opacity-100' : 'h-0 opacity-0'}`} />
  )

  const sidebar = (
    <nav className="flex h-full flex-col px-4 py-5" aria-label="Main">
      <div className="mb-8 px-2"><Logo /></div>
      <div className="space-y-0.5">
        {userNav.map(({ to, label, icon: I }) => (
          <NavLink key={to} to={to} className={link} onClick={() => setOpen(false)}>
            {({ isActive }) => <>{marker(isActive)}<I className={`h-[18px] w-[18px] ${isActive ? 'text-blue-400' : ''}`} />{label}</>}
          </NavLink>
        ))}
      </div>
      {user?.role === 'admin' && (
        <div className="mt-7">
          <p className="mb-1.5 px-3 text-xs font-medium text-fog/70">Admin</p>
          <div className="space-y-0.5">
            {adminNav.map(({ to, label, icon: I }) => (
              <NavLink key={to} to={to} end={to === '/admin'} className={link} onClick={() => setOpen(false)}>
                {({ isActive }) => <>{marker(isActive)}<I className={`h-[18px] w-[18px] ${isActive ? 'text-blue-400' : ''}`} />{label}</>}
              </NavLink>
            ))}
          </div>
        </div>
      )}
      <div className="mt-auto rounded-2xl border border-navy-700 bg-navy-900/70 p-3">
        <NavLink to="/profile" className="flex items-center gap-3" onClick={() => setOpen(false)}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-blue-700 font-display font-bold text-white">
            {user?.full_name?.[0]?.toUpperCase()}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-ice">{user?.full_name}</span>
            <span className="block truncate text-xs text-fog">{user?.email}</span>
          </span>
        </NavLink>
        <button onClick={doLogout} className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm text-fog transition hover:bg-red-500/10 hover:text-red-300">
          <LogOut className="h-4 w-4" /> Log out
        </button>
      </div>
    </nav>
  )

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 hidden w-[264px] border-r border-navy-700/70 bg-navy-950/80 backdrop-blur-xl lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm animate-fade-in lg:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-[264px] border-r border-navy-700 bg-navy-950 animate-fade-in" onClick={(e) => e.stopPropagation()}>{sidebar}</aside>
        </div>
      )}
      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-navy-700/60 bg-navy-950/70 px-4 backdrop-blur-xl lg:hidden">
          <button className="text-ice" onClick={() => setOpen(true)} aria-label="Open menu">{open ? <X /> : <Menu />}</button>
          <Logo />
          <span className="w-6" />
        </header>
        {/* key on the path: each page fades in when you navigate */}
        <main key={loc.pathname} className="mx-auto max-w-[1240px] px-4 py-6 sm:px-8 sm:py-9 animate-fade-in"><Outlet /></main>
      </div>
    </div>
  )
}
