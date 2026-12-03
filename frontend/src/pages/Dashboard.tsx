import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertOctagon, ScanSearch, ShieldAlert, ShieldCheck, Sigma } from 'lucide-react'
import { errorMessage } from '../api/client'
import { scanApi } from '../api/services'
import type { UserDashboard } from '../api/types'
import { ChartCard, DailyBar, DistributionPie, RiskDonut, countTable, nvTable } from '../components/charts'
import { EmptyState, UrlInline, PageHeader, PageLoader, PredictionBadge, RiskText, StatCard, fmtDate } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useAutoRefresh } from './useAutoRefresh'

export default function Dashboard() {
  const { user } = useAuth()
  const [d, setD] = useState<UserDashboard | null>(null)
  const toast = useToast()
  const load = useCallback(() => scanApi.dashboard().then(setD).catch((e) => toast.error(errorMessage(e))), [toast])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load)

  if (!d) return <PageLoader />
  const t = d.totals
  return (
    <>
      <PageHeader title={`Hello, ${user?.full_name.split(' ')[0]}`} subtitle="Everything you have checked so far, and how much of it was risky."
        actions={<Link to="/scanner" className="btn-primary"><ScanSearch className="h-4 w-4" /> Scan a link</Link>} />
      <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Total URLs scanned" value={t.total} icon={<Sigma />} />
        <StatCard label="Safe URLs" value={t.safe} icon={<ShieldCheck />} tone="green" />
        <StatCard label="Suspicious URLs" value={t.suspicious} icon={<ShieldAlert />} tone="yellow" />
        <StatCard label="Phishing URLs" value={t.phishing} icon={<AlertOctagon />} tone="red" />
      </div>
      <div className="stagger mt-5 grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ChartCard title="Scanning activity" subtitle="Last 14 days" table={countTable(d.daily as never, 'date', 'Date')}>
            <DailyBar data={d.daily} />
          </ChartCard>
        </div>
        <ChartCard title="Detection statistics" subtitle="All time" table={nvTable(d.distribution)}>
          <DistributionPie data={d.distribution} donut />
        </ChartCard>
      </div>
      <div className="stagger mt-5 grid gap-5 lg:grid-cols-3">
        <div className="card lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold text-white">Recent scanning activity</h3>
            <Link to="/history" className="text-sm text-blue-400 hover:underline">View all</Link>
          </div>
          {d.recent.length === 0 ? (
            <EmptyState title="No scans yet" text="Scan your first URL to see results here."
              action={<Link to="/scanner" className="btn-primary">Scan a URL</Link>} />
          ) : (
            <ul className="divide-y divide-navy-700/60">
              {d.recent.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <Link to={`/history?open=${s.id}`} className="block text-sm hover:opacity-80"><UrlInline url={s.url} /></Link>
                    <p className="text-xs text-slate-500">{fmtDate(s.created_at)} · risk {s.risk_score.toFixed(0)} · <RiskText value={s.risk_level} /></p>
                  </div>
                  <PredictionBadge value={s.prediction} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <ChartCard title="Risk distribution" subtitle="By risk level, all time" table={nvTable(d.risk_levels, 'Risk level')}>
          <RiskDonut data={d.risk_levels} />
        </ChartCard>
      </div>
    </>
  )
}
