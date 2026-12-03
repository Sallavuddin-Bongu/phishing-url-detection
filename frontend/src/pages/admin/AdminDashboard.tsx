import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertOctagon, ShieldAlert, ShieldCheck, Sigma, UserCheck, Users } from 'lucide-react'
import { errorMessage } from '../../api/client'
import { adminApi } from '../../api/services'
import type { AdminDashboard as D, AdminLog, Page } from '../../api/types'
import { ChartCard, DailyBar, DistributionPie, countTable, nvTable } from '../../components/charts'
import { PageHeader, PageLoader, Pagination, PredictionBadge, StatCard, Tabs, UrlInline, fmtDate } from '../../components/ui'
import { useToast } from '../../context/ToastContext'
import Analytics from '../Analytics'
import { useAutoRefresh } from '../useAutoRefresh'

export default function AdminDashboard() {
  const [d, setD] = useState<D | null>(null)
  const [logs, setLogs] = useState<Page<AdminLog> | null>(null)
  const [logPage, setLogPage] = useState(1)
  const [tab, setTab] = useState<'overview' | 'analytics' | 'logs'>('overview')
  const toast = useToast()
  const load = useCallback(() => adminApi.dashboard().then(setD).catch((e) => toast.error(errorMessage(e))), [toast])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load)
  useEffect(() => { if (tab === 'logs') adminApi.logs(logPage).then(setLogs).catch((e) => toast.error(errorMessage(e))) }, [tab, logPage, toast])

  if (!d) return <PageLoader />
  return (
    <>
      <PageHeader title="Admin Overview" subtitle="System-wide users, scans and detections" />
      <Tabs className="mb-6" value={tab} onChange={setTab} items={[
        { key: 'overview', label: 'Overview' }, { key: 'analytics', label: 'Global analytics' }, { key: 'logs', label: 'Activity logs' },
      ]} />

      {tab === 'overview' && <>
        <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard label="Total users" value={d.total_users} icon={<Users />} hint={`${d.new_users_7d} new this week · ${d.admins} admin(s)`} />
          <StatCard label="Active users" value={d.active_users} icon={<UserCheck />} tone="slate" hint={`${d.verified_users} verified`} />
          <StatCard label="Total URL scans" value={d.totals.total} icon={<Sigma />} hint={`${d.scans_7d} in the last 7 days`} />
          <StatCard label="Phishing detections" value={d.totals.phishing} icon={<AlertOctagon />} tone="red" />
          <StatCard label="Suspicious URLs" value={d.totals.suspicious} icon={<ShieldAlert />} tone="yellow" />
          <StatCard label="Safe URLs" value={d.totals.safe} icon={<ShieldCheck />} tone="green" />
        </div>
        <div className="stagger mt-5 grid gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <ChartCard title="Daily scanning activity" subtitle="All users · last 30 days" table={countTable(d.daily as never, 'date', 'Date')}>
              <DailyBar data={d.daily} />
            </ChartCard>
          </div>
          <ChartCard title="Global detection split" table={nvTable(d.distribution)}><DistributionPie data={d.distribution} donut /></ChartCard>
        </div>
        <div className="card mt-5">
          <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold text-white">Recent phishing detections</h3>
            <Link to="/admin/scans" className="text-sm text-blue-400 hover:underline">Monitor all scans</Link></div>
          {d.recent_phishing.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">No phishing detections yet.</p> : (
            <ul className="divide-y divide-navy-700/60">
              {d.recent_phishing.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0"><UrlInline url={s.url} className="text-sm" />
                    <p className="text-xs text-slate-500">{s.user_email} · {fmtDate(s.created_at)} · risk {s.risk_score.toFixed(0)}</p></div>
                  <PredictionBadge value={s.prediction} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </>}

      {tab === 'analytics' && <Analytics scope="global" />}

      {tab === 'logs' && (
        <div className="card overflow-x-auto">
          <table className="data-table w-full min-w-[640px] text-sm">
            <thead><tr>
              <th className="py-2">Time</th><th>Admin</th><th>Action</th><th>Target</th><th>Details</th></tr></thead>
            <tbody>
              {logs?.items.map((l) => (
                <tr key={l.id} className="border-b border-navy-700/50">
                  <td className="py-2.5 whitespace-nowrap text-slate-400">{fmtDate(l.created_at)}</td><td>{l.admin_email}</td>
                  <td><span className="rounded bg-navy-800 px-2 py-0.5 font-mono text-xs">{l.action}</span></td><td>{l.target}</td><td className="text-slate-400">{l.details}</td>
                </tr>
              ))}
              {logs?.items.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-slate-500">No admin activity recorded yet.</td></tr>}
            </tbody>
          </table>
          {logs && logs.total > 0 && <Pagination page={logs.page} pageSize={logs.page_size} total={logs.total} onPage={setLogPage} />}
        </div>
      )}
    </>
  )
}
