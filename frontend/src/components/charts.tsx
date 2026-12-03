import { useState, type ReactNode } from 'react'
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { Table2, BarChart3 } from 'lucide-react'
import type { DailyPoint, ModelPerf, NameValue } from '../api/types'

// Palette validated (dataviz validator) against the dark chart surface #0f1a2e.
export const STATUS = { SAFE: '#059669', SUSPICIOUS: '#ca8a04', PHISHING: '#dc2626' } as const
// Risk level is ordinal magnitude -> one hue (red), dim -> bright on a dark surface.
export const RISK = { LOW: '#7f1d1d', MEDIUM: '#b91c1c', HIGH: '#ef4444', CRITICAL: '#fca5a5' } as const
const MODELS = ['#3b82f6', '#0d9488', '#ea580c']
const SURFACE = '#0c1528'
const AXIS = { stroke: '#26395f', tick: { fill: '#8a9bb8', fontSize: 12 }, tickLine: false }
const tooltipStyle = {
  contentStyle: { background: 'var(--color-navy-900)', border: '1px solid var(--color-navy-600)', borderRadius: 12, color: '#e2e8f0', fontSize: 13 },
  itemStyle: { color: '#e2e8f0' }, labelStyle: { color: '#94a3b8', marginBottom: 4 },
  cursor: { fill: 'rgba(148,163,184,0.08)' },
}
const legend = {
  wrapperStyle: { fontSize: 12, paddingTop: 8 }, iconType: 'circle' as const, iconSize: 9,
  // legend text uses the text colour; only the dot carries the series colour
  formatter: (v: string) => <span style={{ color: '#cbd5e1' }}>{v}</span>,
}
const RAD = Math.PI / 180
// Direct label outside each slice, in text colour (identity is never colour-alone)
const sliceLabel = (p: { cx?: number; cy?: number; midAngle?: number; outerRadius?: number; name?: string; percent?: number }) => {
  const { cx = 0, cy = 0, midAngle = 0, outerRadius = 0, name, percent = 0 } = p
  if (percent < 0.04) return null
  const r = outerRadius + 16
  const x = cx + r * Math.cos(-midAngle * RAD), y = cy + r * Math.sin(-midAngle * RAD)
  return <text x={x} y={y} fill="#e2e8f0" fontSize={12} textAnchor={x > cx ? 'start' : 'end'} dominantBaseline="central">{`${name} ${Math.round(percent * 100)}%`}</text>
}

interface TableData { columns: string[]; rows: (string | number)[][] }

export function ChartCard({ title, subtitle, children, table, height = 280 }:
  { title: string; subtitle?: string; children: ReactNode; table?: TableData; height?: number }) {
  const [asTable, setAsTable] = useState(false)
  return (
    <section className="card" aria-label={title}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-white">{title}</h3>
          {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
        </div>
        {table && (
          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setAsTable((v) => !v)}
            aria-label={asTable ? 'Show chart' : 'Show data table'}>
            {asTable ? <BarChart3 className="h-4 w-4" /> : <Table2 className="h-4 w-4" />}
            {asTable ? 'Chart' : 'Table'}
          </button>
        )}
      </div>
      {asTable && table ? (
        <div className="overflow-auto" style={{ maxHeight: height }}>
          <table className="data-table w-full text-sm">
            <thead><tr>{table.columns.map((c) => <th key={c} className="sticky top-0 bg-navy-850 px-2 py-1.5 text-left text-xs font-semibold text-slate-400">{c}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => (
              <tr key={i} className="border-t border-navy-700/60">{r.map((v, j) => <td key={j} className="px-2 py-1.5 tabular-nums text-slate-300">{v}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div style={{ height }}>{children}</div>
      )}
    </section>
  )
}

const NoData = () => <div className="flex h-full items-center justify-center text-sm text-slate-500">No scans in this period yet.</div>

export function DistributionPie({ data, donut = false }: { data: NameValue[]; donut?: boolean }) {
  const total = data.reduce((s, d) => s + d.value, 0)
  if (!total) return <NoData />
  return (
    <ResponsiveContainer>
      <PieChart>
        <Pie data={data.filter((d) => d.value > 0)} dataKey="value" nameKey="name" innerRadius={donut ? '55%' : 0}
          stroke={SURFACE} strokeWidth={2} paddingAngle={donut ? 2 : 0}
          label={sliceLabel as never} labelLine={false} isAnimationActive={false} outerRadius="70%">
          {data.filter((d) => d.value > 0).map((d) => <Cell key={d.name} fill={STATUS[d.name as keyof typeof STATUS] ?? '#64748b'} />)}
        </Pie>
        <Tooltip {...tooltipStyle} />
        <Legend {...legend} />
      </PieChart>
    </ResponsiveContainer>
  )
}

export function RiskDonut({ data }: { data: NameValue[] }) {
  const total = data.reduce((s, d) => s + d.value, 0)
  if (!total) return <NoData />
  return (
    <ResponsiveContainer>
      <PieChart>
        <Pie data={data.filter((d) => d.value > 0)} dataKey="value" nameKey="name" innerRadius="52%" outerRadius="70%"
          stroke={SURFACE} strokeWidth={2} paddingAngle={2} label={sliceLabel as never} labelLine={false} isAnimationActive={false}>
          {data.filter((d) => d.value > 0).map((d) => <Cell key={d.name} fill={RISK[d.name as keyof typeof RISK]} />)}
        </Pie>
        <text x="50%" y="46%" textAnchor="middle" fill="#f1f5f9" fontSize={22} fontWeight={700}>{total}</text>
        <text x="50%" y="56%" textAnchor="middle" fill="#94a3b8" fontSize={12}>scans</text>
        <Tooltip {...tooltipStyle} />
        <Legend {...legend} />
      </PieChart>
    </ResponsiveContainer>
  )
}

const shortDate = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/** Stacked bars of SAFE / SUSPICIOUS / PHISHING per period (day, week or month). */
export function StackedCountBar({ data, xKey, formatX }: { data: (Record<string, string | number>)[]; xKey: string; formatX?: (v: string) => string }) {
  if (!data.some((d) => Number(d.total) > 0)) return <NoData />
  return (
    <ResponsiveContainer>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#1a2a4a" />
        <XAxis dataKey={xKey} {...AXIS} tickFormatter={formatX} minTickGap={16} />
        <YAxis {...AXIS} allowDecimals={false} axisLine={false} />
        <Tooltip {...tooltipStyle} labelFormatter={(l) => (formatX ? formatX(String(l)) : String(l))} />
        <Legend {...legend} />
        <Bar dataKey="safe" name="Safe" stackId="a" fill={STATUS.SAFE} stroke={SURFACE} strokeWidth={1} maxBarSize={36} />
        <Bar dataKey="suspicious" name="Suspicious" stackId="a" fill={STATUS.SUSPICIOUS} stroke={SURFACE} strokeWidth={1} maxBarSize={36} />
        <Bar dataKey="phishing" name="Phishing" stackId="a" fill={STATUS.PHISHING} stroke={SURFACE} strokeWidth={1} radius={[4, 4, 0, 0]} maxBarSize={36} />
      </BarChart>
    </ResponsiveContainer>
  )
}

export const DailyBar = ({ data }: { data: DailyPoint[] }) =>
  <StackedCountBar data={data as unknown as Record<string, string | number>[]} xKey="date" formatX={shortDate} />

export function TrendLine({ data }: { data: DailyPoint[] }) {
  if (!data.some((d) => d.total > 0)) return <NoData />
  return (
    <ResponsiveContainer>
      <LineChart data={data} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="#1a2a4a" />
        <XAxis dataKey="date" {...AXIS} tickFormatter={shortDate} minTickGap={16} />
        <YAxis {...AXIS} allowDecimals={false} axisLine={false} />
        <Tooltip {...tooltipStyle} cursor={{ stroke: '#26395f' }} labelFormatter={(l) => shortDate(String(l))} />
        <Legend {...legend} />
        <Line type="monotone" dataKey="safe" name="Safe" stroke={STATUS.SAFE} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }} />
        <Line type="monotone" dataKey="suspicious" name="Suspicious" stroke={STATUS.SUSPICIOUS} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }} />
        <Line type="monotone" dataKey="phishing" name="Phishing" stroke={STATUS.PHISHING} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }} />
      </LineChart>
    </ResponsiveContainer>
  )
}

export function ModelComparison({ data }: { data: ModelPerf[] }) {
  if (!data.length) return <NoData />
  const metrics = ['accuracy', 'precision', 'recall', 'f1', 'roc_auc'] as const
  const labels = { accuracy: 'Accuracy', precision: 'Precision', recall: 'Recall', f1: 'F1-score', roc_auc: 'ROC-AUC' }
  const rows = metrics.map((m) => ({ metric: labels[m], ...Object.fromEntries(data.map((d) => [d.model, +(d[m] * 100).toFixed(1)])) }))
  return (
    <ResponsiveContainer>
      <BarChart data={rows} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barGap={2}>
        <CartesianGrid vertical={false} stroke="#1a2a4a" />
        <XAxis dataKey="metric" {...AXIS} />
        <YAxis {...AXIS} domain={[0, 100]} axisLine={false} unit="%" />
        <Tooltip {...tooltipStyle} formatter={(v) => `${v}%`} />
        <Legend {...legend} />
        {data.map((d, i) => (
          <Bar key={d.model} dataKey={d.model} fill={MODELS[i % MODELS.length]} radius={[4, 4, 0, 0]} maxBarSize={22} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

export const countTable = (data: Record<string, string | number>[], key: string, label: string): TableData => ({
  columns: [label, 'Total', 'Safe', 'Suspicious', 'Phishing'],
  rows: data.map((d) => [String(d[key]), d.total, d.safe, d.suspicious, d.phishing]),
})
export const nvTable = (data: NameValue[], label = 'Category'): TableData => ({
  columns: [label, 'Scans'], rows: data.map((d) => [d.name, d.value]),
})
