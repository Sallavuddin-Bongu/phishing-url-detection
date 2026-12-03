import { useEffect, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import {
  AlertOctagon, ChevronLeft, ChevronRight, Eye, EyeOff, Loader2, ShieldAlert, ShieldCheck, X,
} from 'lucide-react'
import type { Prediction, RiskLevel } from '../api/types'

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return <Loader2 className={`animate-spin ${className}`} aria-hidden />
}

/** Skeleton shown while a page's data loads (shimmering placeholders shaped like the page). */
export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-5">
      <div className="skeleton h-10 w-64" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-28" />)}</div>
      <div className="grid gap-5 lg:grid-cols-3"><div className="skeleton h-72 lg:col-span-2" /><div className="skeleton h-72" /></div>
    </div>
  )
}

const CC = new Set(['co', 'com', 'ac', 'gov', 'org', 'net', 'edu'])
/** A URL on one line with the part that matters - the real domain - emphasised. */
export function UrlInline({ url, className = '' }: { url: string; className?: string }) {
  const m = url.match(/^([a-z][a-z0-9+.-]*:\/\/)?([^/?#]*)(.*)$/i)
  const [, scheme = '', host = url, rest = ''] = m ?? []
  const labels = host.split('.')
  const isIp = /^[\d.:[\]]+$/.test(host)
  const n = isIp ? labels.length : labels.length > 2 && labels.at(-1)!.length === 2 && CC.has(labels.at(-2)!) ? 3 : 2
  const sub = labels.slice(0, -n).join('.')
  return (
    <span className={`block truncate font-mono ${className}`} title={url}>
      <span className="text-fog/70">{scheme}{sub && sub + '.'}</span>
      <span className="font-semibold text-ice">{labels.slice(-n).join('.')}</span>
      <span className="text-fog">{rest}</span>
    </span>
  )
}

/** Segmented tabs with a pill that slides to the selected tab. */
export function Tabs<T extends string>({ items, value, onChange, className = '' }:
  { items: { key: T; label: ReactNode; icon?: ReactNode }[]; value: T; onChange: (k: T) => void; className?: string }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  const [pill, setPill] = useState({ left: 0, width: 0 })
  useLayoutEffect(() => {
    const el = refs.current[value]
    if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth })
  }, [value, items.length])
  return (
    <div role="tablist" className={`relative flex w-fit max-w-full gap-1 overflow-x-auto rounded-2xl border border-navy-700 bg-navy-900/80 p-1 ${className}`}>
      <span aria-hidden className="absolute bottom-1 top-1 rounded-xl bg-blue-500 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
        style={{ left: pill.left, width: pill.width, boxShadow: 'inset 0 1px 0 rgb(255 255 255 / .18)' }} />
      {items.map((it) => (
        <button key={it.key} role="tab" aria-selected={value === it.key} ref={(el) => { refs.current[it.key] = el }} onClick={() => onChange(it.key)}
          className={`relative z-10 flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-medium transition-colors duration-200 ${value === it.key ? 'text-white' : 'text-fog hover:text-ice'}`}>
          {it.icon}{it.label}
        </button>
      ))}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h1 className="font-display text-3xl font-bold tracking-tight text-ice sm:text-[2.5rem] sm:leading-[1.1]">{title}</h1>
        {subtitle && <p className="mt-2 text-[15px] text-fog">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

/** Animates a number from 0 to `value` once (respects reduced motion). */
export function useCountUp(value: number, ms = 900) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setN(value); return }
    let raf = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms)
      setN(value * (1 - Math.pow(1 - p, 3)))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return n
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> { label: string; error?: string; hint?: string }

export function Field({ label, error, hint, id, ...rest }: FieldProps) {
  const fid = id ?? rest.name
  return (
    <div>
      <label htmlFor={fid} className="label">{label}</label>
      <input id={fid} className="input" aria-invalid={!!error} {...rest} />
      {error ? <p className="mt-1 text-xs text-red-400">{error}</p> : hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

export function PasswordField(props: FieldProps) {
  const [show, setShow] = useState(false)
  const { label, error, hint, id, ...rest } = props
  const fid = id ?? rest.name
  return (
    <div>
      <label htmlFor={fid} className="label">{label}</label>
      <div className="relative">
        <input id={fid} type={show ? 'text' : 'password'} className="input pr-11" aria-invalid={!!error} {...rest} />
        <button type="button" onClick={() => setShow((s) => !s)}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-400 hover:text-slate-200"
          aria-label={show ? 'Hide password' : 'Show password'}>
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {error ? <p className="mt-1 text-xs text-red-400">{error}</p> : hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

export const PREDICTION_STYLE: Record<Prediction, { cls: string; color: string; ink: string; Icon: typeof ShieldCheck; label: string }> = {
  SAFE: { cls: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40', color: '#059669', ink: '#34d399', Icon: ShieldCheck, label: 'Safe' },
  SUSPICIOUS: { cls: 'bg-yellow-500/15 text-yellow-300 ring-yellow-500/40', color: '#ca8a04', ink: '#facc15', Icon: ShieldAlert, label: 'Suspicious' },
  PHISHING: { cls: 'bg-red-500/15 text-red-300 ring-red-500/40', color: '#dc2626', ink: '#f87171', Icon: AlertOctagon, label: 'Phishing' },
}

export function PredictionBadge({ value }: { value: Prediction }) {
  const s = PREDICTION_STYLE[value]
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${s.cls}`}>
      <s.Icon className="h-3.5 w-3.5" aria-hidden /> {value}
    </span>
  )
}

const RISK_CLS: Record<RiskLevel, string> = {
  LOW: 'text-emerald-300', MEDIUM: 'text-yellow-300', HIGH: 'text-orange-300', CRITICAL: 'text-red-300',
}
export function RiskText({ value }: { value: RiskLevel }) {
  return <span className={`text-xs font-semibold ${RISK_CLS[value]}`}>{value}</span>
}

export function StatCard({ label, value, icon, tone = 'blue', hint }:
  { label: string; value: ReactNode; icon: ReactNode; tone?: 'blue' | 'green' | 'yellow' | 'red' | 'slate'; hint?: string }) {
  const tones = { blue: 'text-blue-400', green: 'text-emerald-400', yellow: 'text-yellow-400', red: 'text-red-400', slate: 'text-fog' }
  const num = typeof value === 'number' ? value : null
  const animated = useCountUp(num ?? 0)
  const shown = num === null ? value : Number.isInteger(num) ? Math.round(animated).toLocaleString() : animated.toFixed(1)
  return (
    <div className="card relative overflow-hidden">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-fog">{label}</p>
        <span className={`[&>svg]:h-[18px] [&>svg]:w-[18px] ${tones[tone]}`} aria-hidden>{icon}</span>
      </div>
      <p className="mt-3 font-display text-[2.5rem] font-bold leading-none tabular-nums tracking-tight text-ice">{shown}</p>
      {hint && <p className="mt-2 text-xs text-fog">{hint}</p>}
    </div>
  )
}

export function EmptyState({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      <ShieldCheck className="h-10 w-10 text-navy-600" aria-hidden />
      <p className="font-semibold text-slate-300">{title}</p>
      {text && <p className="max-w-sm text-sm text-slate-500">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return (
    <div className="flex items-center justify-between gap-3 pt-4 text-sm text-slate-400">
      <span>{total === 0 ? '0 results' : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} of ${total}`}</span>
      <div className="flex items-center gap-1">
        <button className="btn-ghost px-2 py-1.5" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="px-2 tabular-nums">{page} / {pages}</span>
        <button className="btn-ghost px-2 py-1.5" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

export function Modal({ open, title, onClose, children, wide }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className={`animate-pop max-h-[90vh] w-full overflow-y-auto rounded-[22px] border border-navy-600 bg-navy-900 p-6 shadow-2xl shadow-black/50 ${wide ? 'max-w-3xl' : 'max-w-md'}`}>
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="font-display text-xl font-bold text-ice">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-white" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z').toLocaleString() : '—'

export const passwordHint = 'Min. 8 characters with uppercase, lowercase, number and symbol.'

export function passwordProblem(p: string): string | undefined {
  if (!p) return undefined
  if (p.length < 8) return 'At least 8 characters'
  if (!/[A-Z]/.test(p)) return 'Add an uppercase letter'
  if (!/[a-z]/.test(p)) return 'Add a lowercase letter'
  if (!/\d/.test(p)) return 'Add a number'
  if (!/[^A-Za-z0-9]/.test(p)) return 'Add a symbol'
  return undefined
}
