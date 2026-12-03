import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Eye, Trash2 } from 'lucide-react'
import { errorMessage } from '../api/client'
import { feedbackApi, scanApi, type ScanFilters } from '../api/services'
import type { Feedback, Page, Scan } from '../api/types'
import ScanFiltersBar, { defaultFilters } from '../components/ScanFilters'
import ScanResult from '../components/ScanResult'
import { EmptyState, Modal, UrlInline, PageHeader, Pagination, PredictionBadge, RiskText, Spinner, fmtDate } from '../components/ui'
import { useToast } from '../context/ToastContext'

export default function History() {
  const [filters, setFilters] = useState<ScanFilters>({ ...defaultFilters, page_size: 10 })
  const [data, setData] = useState<Page<Scan> | null>(null)
  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState<Scan | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [reports, setReports] = useState<Feedback[]>([])
  const [params, setParams] = useSearchParams()
  const toast = useToast()

  const load = useCallback(() => {
    setLoading(true)
    return scanApi.history(filters).then(setData).catch((e) => toast.error(errorMessage(e))).finally(() => setLoading(false))
  }, [filters, toast])

  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])
  useEffect(() => { feedbackApi.mine().then(setReports).catch(() => undefined) }, [detail])

  useEffect(() => { // deep link from dashboard: /history?open=ID
    const id = Number(params.get('open'))
    if (id) {
      scanApi.detail(id).then(setDetail).catch(() => toast.error('Scan not found.'))
      setParams({}, { replace: true })
    }
  }, [params, setParams, toast])

  const remove = async (s: Scan) => {
    try { await scanApi.remove(s.id); toast.success('Scan deleted.'); setDetail(null); load() }
    catch (e) { toast.error(errorMessage(e)) }
  }
  const clearAll = async () => {
    try { const r = await scanApi.clear(); toast.success(r.message); setConfirmClear(false); load() }
    catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <>
      <PageHeader title="Scan History" subtitle="Every URL you have checked. Only you can see these records."
        actions={<button className="btn-danger" disabled={!data?.total} onClick={() => setConfirmClear(true)}><Trash2 className="h-4 w-4" /> Clear history</button>} />
      <div className="card">
        <ScanFiltersBar value={filters} onChange={setFilters} />
        <div className="mt-4 overflow-x-auto">
          {loading && !data ? <div className="flex justify-center py-10"><Spinner className="h-6 w-6" /></div> :
            data && data.items.length === 0 ? (
              <EmptyState title="No scans found" text="Try different filters, or scan a new URL."
                action={<Link className="btn-primary" to="/scanner">Scan a URL</Link>} />
            ) : (
              <table className="data-table w-full min-w-[720px] text-sm">
                <thead>
                  <tr>
                    <th className="py-2 pr-3">URL</th><th className="px-3">Prediction</th><th className="px-3">Confidence</th>
                    <th className="px-3">Risk</th><th className="px-3">Date</th><th className="pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className={loading ? 'opacity-60' : ''}>
                  {data?.items.map((s) => (
                    <tr key={s.id} data-verdict={s.prediction} className="cursor-pointer" onClick={() => setDetail(s)}>
                      <td className="max-w-[340px]"><UrlInline url={s.url} /></td>
                      <td className="px-3"><PredictionBadge value={s.prediction} /></td>
                      <td className="px-3 tabular-nums">{s.confidence.toFixed(1)}%</td>
                      <td className="px-3 tabular-nums">{s.risk_score.toFixed(0)} · <RiskText value={s.risk_level} /></td>
                      <td className="px-3 whitespace-nowrap text-slate-400">{fmtDate(s.created_at)}</td>
                      <td className="text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <button className="btn-ghost px-2 py-1.5" onClick={() => setDetail(s)} aria-label="View details"><Eye className="h-4 w-4" /></button>
                        <button className="btn-ghost px-2 py-1.5 hover:text-red-300" onClick={() => remove(s)} aria-label="Delete scan"><Trash2 className="h-4 w-4" /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        </div>
        {data && data.total > 0 && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={(p) => setFilters({ ...filters, page: p })} />}
      </div>

      {reports.length > 0 && (
        <details className="card mt-5">
          <summary className="cursor-pointer font-semibold text-white">My reports of wrong results ({reports.length})</summary>
          <ul className="mt-3 divide-y divide-navy-700/60 text-sm">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 truncate font-mono text-slate-300">{r.url}</span>
                <span className="text-xs text-slate-400">model: {r.predicted} → you: {r.correct_label} ·{' '}
                  <b className={r.status === 'accepted' ? 'text-emerald-300' : r.status === 'rejected' ? 'text-slate-400' : 'text-yellow-300'}>{r.status}</b>
                  {r.used_in_version && <> · used in model {r.used_in_version}</>}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Modal open={!!detail} title="Scan details" onClose={() => setDetail(null)} wide>
        {detail && <>
          <ScanResult scan={detail} />
          <div className="mt-4 flex justify-end"><button className="btn-danger" onClick={() => remove(detail)}><Trash2 className="h-4 w-4" /> Delete this scan</button></div>
        </>}
      </Modal>
      <Modal open={confirmClear} title="Clear all history?" onClose={() => setConfirmClear(false)}>
        <p className="text-sm text-slate-300">This permanently deletes all {data?.total} of your scan records. This cannot be undone.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-secondary" onClick={() => setConfirmClear(false)}>Cancel</button>
          <button className="btn-danger" onClick={clearAll}>Delete everything</button>
        </div>
      </Modal>
    </>
  )
}
