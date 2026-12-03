import { useCallback, useEffect, useState } from 'react'
import { AlertOctagon, Gauge, RefreshCw, ShieldAlert, ShieldCheck, Sigma } from 'lucide-react'
import { errorMessage } from '../api/client'
import { adminApi, scanApi } from '../api/services'
import type { Analytics as A } from '../api/types'
import {
  ChartCard, DailyBar, DistributionPie, ModelComparison, RiskDonut, StackedCountBar, TrendLine, countTable, nvTable,
} from '../components/charts'
import { PageHeader, PageLoader, StatCard } from '../components/ui'
import { useToast } from '../context/ToastContext'
import { useAutoRefresh } from './useAutoRefresh'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const PRESETS = [{ label: '7 days', days: 7 }, { label: '30 days', days: 30 }, { label: '90 days', days: 90 }, { label: '1 year', days: 365 }]

/** Analytics dashboard. `scope="global"` is used by the admin panel (all users). */
export default function Analytics({ scope = 'user' }: { scope?: 'user' | 'global' }) {
  const today = new Date()
  const [from, setFrom] = useState(iso(new Date(today.getTime() - 29 * 864e5)))
  const [to, setTo] = useState(iso(today))
  const [data, setData] = useState<A | null>(null)
  const [loading, setLoading] = useState(false)
  const toast = useToast()

  const load = useCallback(() => {
    setLoading(true)
    const fn = scope === 'global' ? adminApi.analytics : scanApi.analytics
    return fn(from, to).then(setData).catch((e) => toast.error(errorMessage(e))).finally(() => setLoading(false))
  }, [from, to, scope, toast])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load)

  const preset = (days: number) => { const n = new Date(); setTo(iso(n)); setFrom(iso(new Date(n.getTime() - (days - 1) * 864e5))) }

  if (!data) return <PageLoader />
  const t = data.totals
  const m = data.model_performance.find((x) => x.model === data.selected_model)
  return (
    <>
      {scope === 'user' && <PageHeader title="Analytics" subtitle="Interactive statistics from your real scan records" />}
      {/* filters: one row above the charts */}
      <div className="card mb-5 flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="from">From</label><input id="from" type="date" className="input" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><label className="label" htmlFor="to">To</label><input id="to" type="date" className="input" value={to} min={from} max={iso(today)} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => <button key={p.days} className="btn-secondary px-3 py-2 text-xs" onClick={() => preset(p.days)}>{p.label}</button>)}
        </div>
        <button className="btn-ghost ml-auto" onClick={load} disabled={loading} aria-label="Refresh"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh</button>
      </div>

      {/* Total detection summary */}
      <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Scans in period" value={t.total} icon={<Sigma />} />
        <StatCard label="Safe" value={t.safe} icon={<ShieldCheck />} tone="green" />
        <StatCard label="Suspicious" value={t.suspicious} icon={<ShieldAlert />} tone="yellow" />
        <StatCard label="Phishing" value={t.phishing} icon={<AlertOctagon />} tone="red" />
        <StatCard label="Average risk score" value={t.avg_risk_score} icon={<Gauge />} tone="slate" />
      </div>

      <div className="stagger mt-5 grid gap-5 lg:grid-cols-2">
        <ChartCard title="Safe vs Suspicious vs Phishing" subtitle="Share of scans in period" table={nvTable(data.distribution)}>
          <DistributionPie data={data.distribution} />
        </ChartCard>
        <ChartCard title="Risk level distribution" subtitle="LOW → CRITICAL" table={nvTable(data.risk_levels, 'Risk level')}>
          <RiskDonut data={data.risk_levels} />
        </ChartCard>
        <ChartCard title="Daily URL scans" table={countTable(data.daily as never, 'date', 'Date')}>
          <DailyBar data={data.daily} />
        </ChartCard>
        <ChartCard title="Detection trends" subtitle="Daily count per class" table={countTable(data.daily as never, 'date', 'Date')}>
          <TrendLine data={data.daily} />
        </ChartCard>
        <ChartCard title="Weekly scanning statistics" table={countTable(data.weekly as never, 'week', 'Week')}>
          <StackedCountBar data={data.weekly as never} xKey="week" />
        </ChartCard>
        <ChartCard title="Monthly scanning statistics" table={countTable(data.monthly as never, 'month', 'Month')}>
          <StackedCountBar data={data.monthly as never} xKey="month" />
        </ChartCard>
      </div>

      <div className="stagger mt-5 grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ChartCard title="ML model performance comparison" subtitle="Held-out test set (domains never seen in training)"
            table={{ columns: ['Model', 'Accuracy', 'Precision', 'Recall', 'F1', 'ROC-AUC'],
              rows: data.model_performance.map((x) => [x.model, x.accuracy, x.precision, x.recall, x.f1, x.roc_auc]) }}>
            <ModelComparison data={data.model_performance} />
          </ChartCard>
        </div>
        <div className="card">
          <h3 className="font-semibold text-white">Active model</h3>
          <p className="mt-1 text-2xl font-bold text-blue-300">{data.selected_model ?? 'Not trained'}</p>
          {m && <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
            {(['accuracy', 'precision', 'recall', 'f1', 'roc_auc'] as const).map((k) => (
              <div key={k} className="rounded-lg bg-navy-900 p-2"><dt className="text-xs text-slate-500">{k.replace('_', '-')}</dt><dd className="font-bold tabular-nums text-white">{(m[k] * 100).toFixed(1)}%</dd></div>
            ))}
          </dl>}
          <h4 className="mt-4 mb-2 text-sm font-semibold text-slate-300">Most influential features</h4>
          <ul className="space-y-1.5">
            {data.feature_importances.slice(0, 6).map((f) => (
              <li key={f.feature} className="text-xs">
                <div className="flex justify-between text-slate-400"><span>{f.feature}</span><span className="tabular-nums">{(f.importance * 100).toFixed(1)}%</span></div>
                <div className="mt-0.5 h-1.5 rounded-full bg-navy-900"><div className="bar-grow h-1.5 rounded-full bg-blue-500" style={{ width: `${Math.min(100, f.importance * 100 / (data.feature_importances[0]?.importance || 1))}%` }} /></div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  )
}
