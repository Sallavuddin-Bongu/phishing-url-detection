import type { ChangeEvent } from 'react'
import { Search } from 'lucide-react'
import type { ScanFilters } from '../api/services'

export const defaultFilters: ScanFilters = {
  search: '', prediction: '', risk_level: '', date_from: '', date_to: '', sort: 'created_at', order: 'desc', page: 1,
}

export default function ScanFiltersBar({ value, onChange, showUser }:
  { value: ScanFilters; onChange: (f: ScanFilters) => void; showUser?: boolean }) {
  const set = (k: keyof ScanFilters) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    onChange({ ...value, [k]: e.target.value, page: 1 })
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
      <div className="relative lg:col-span-2">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input className="input pl-9" placeholder="Search URL…" value={value.search ?? ''} onChange={set('search')} aria-label="Search URL" />
      </div>
      {showUser && <input className="input" placeholder="User email…" value={value.user_email ?? ''} onChange={set('user_email')} aria-label="Filter by user email" />}
      <select className="input" value={value.prediction ?? ''} onChange={set('prediction')} aria-label="Prediction">
        <option value="">All predictions</option><option>SAFE</option><option>SUSPICIOUS</option><option>PHISHING</option>
      </select>
      <select className="input" value={value.risk_level ?? ''} onChange={set('risk_level')} aria-label="Risk level">
        <option value="">All risk levels</option><option>LOW</option><option>MEDIUM</option><option>HIGH</option><option>CRITICAL</option>
      </select>
      <select className="input" value={`${value.sort}:${value.order}`} aria-label="Sort"
        onChange={(e) => { const [sort, order] = e.target.value.split(':'); onChange({ ...value, sort, order, page: 1 }) }}>
        <option value="created_at:desc">Newest first</option>
        <option value="created_at:asc">Oldest first</option>
        <option value="risk_score:desc">Highest risk</option>
        <option value="risk_score:asc">Lowest risk</option>
        <option value="confidence:desc">Highest confidence</option>
        <option value="url:asc">URL A→Z</option>
      </select>
      <div className="flex items-center gap-2 lg:col-span-2">
        <input type="date" className="input" value={value.date_from ?? ''} onChange={set('date_from')} aria-label="From date" />
        <span className="text-slate-500">–</span>
        <input type="date" className="input" value={value.date_to ?? ''} onChange={set('date_to')} aria-label="To date" />
      </div>
    </div>
  )
}
