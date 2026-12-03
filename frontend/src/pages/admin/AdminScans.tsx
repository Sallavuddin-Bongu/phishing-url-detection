import { useCallback, useEffect, useState } from 'react'
import { Eye } from 'lucide-react'
import { errorMessage } from '../../api/client'
import { adminApi, type ScanFilters } from '../../api/services'
import type { Page, Scan } from '../../api/types'
import ScanFiltersBar, { defaultFilters } from '../../components/ScanFilters'
import ScanResult from '../../components/ScanResult'
import { Modal, UrlInline, PageHeader, Pagination, PredictionBadge, RiskText, fmtDate } from '../../components/ui'
import { useToast } from '../../context/ToastContext'

export default function AdminScans() {
  const [f, setF] = useState<ScanFilters>({ ...defaultFilters, user_email: '', page_size: 15 })
  const [data, setData] = useState<Page<Scan> | null>(null)
  const [detail, setDetail] = useState<Scan | null>(null)
  const toast = useToast()
  const load = useCallback(() => adminApi.scans(f).then(setData).catch((e) => toast.error(errorMessage(e))), [f, toast])
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])

  return (
    <>
      <PageHeader title="URL Monitoring" subtitle="All scans from all users - monitor phishing detections and suspicious URLs"
        actions={<>
          <button className="btn-secondary" onClick={() => setF({ ...f, prediction: 'PHISHING', page: 1 })}>Phishing only</button>
          <button className="btn-secondary" onClick={() => setF({ ...f, prediction: 'SUSPICIOUS', page: 1 })}>Suspicious only</button>
        </>} />
      <div className="card">
        <ScanFiltersBar value={f} onChange={setF} showUser />
        <div className="mt-4 overflow-x-auto">
          <table className="data-table w-full min-w-[860px] text-sm">
            <thead><tr>
              <th className="py-2">URL</th><th>User</th><th>Prediction</th><th>Confidence</th><th>Risk</th><th>Date</th><th /></tr></thead>
            <tbody>
              {data?.items.map((s) => (
                <tr key={s.id} data-verdict={s.prediction} className="cursor-pointer" onClick={() => setDetail(s)}>
                  <td className="max-w-[300px]"><UrlInline url={s.url} /></td>
                  <td className="text-slate-400">{s.user_email}</td>
                  <td><PredictionBadge value={s.prediction} /></td>
                  <td className="tabular-nums">{s.confidence.toFixed(1)}%</td>
                  <td className="tabular-nums">{s.risk_score.toFixed(0)} · <RiskText value={s.risk_level} /></td>
                  <td className="whitespace-nowrap text-slate-400">{fmtDate(s.created_at)}</td>
                  <td className="text-right"><button className="btn-ghost px-2 py-1.5" aria-label="View" onClick={() => setDetail(s)}><Eye className="h-4 w-4" /></button></td>
                </tr>
              ))}
              {data?.items.length === 0 && <tr><td colSpan={7} className="py-10 text-center text-slate-500">No scans match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
        {data && data.total > 0 && <Pagination page={data.page} pageSize={data.page_size} total={data.total} onPage={(p) => setF({ ...f, page: p })} />}
      </div>
      <Modal open={!!detail} title={`Scan by ${detail?.user_email ?? ''}`} onClose={() => setDetail(null)} wide>
        {detail && <ScanResult scan={detail} canReport={false} />}
      </Modal>
    </>
  )
}
