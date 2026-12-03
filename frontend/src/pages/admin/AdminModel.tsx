import { useCallback, useEffect, useRef, useState } from 'react'
import { BrainCircuit, Check, CheckCircle2, Play, RotateCcw, X } from 'lucide-react'
import { errorMessage } from '../../api/client'
import { modelApi } from '../../api/services'
import type { Feedback, ModelVersion, Page, TrainingStatus } from '../../api/types'
import { Modal, PageHeader, PageLoader, Pagination, Spinner, Tabs, UrlInline, fmtDate } from '../../components/ui'
import { useToast } from '../../context/ToastContext'

const pct = (v: number | undefined) => (v === undefined || v === null ? '—' : `${(v * 100).toFixed(1)}%`)

export default function AdminModel() {
  const toast = useToast()
  const [status, setStatus] = useState<'pending' | 'accepted' | 'rejected' | ''>('pending')
  const [page, setPage] = useState(1)
  const [fb, setFb] = useState<(Page<Feedback> & { counts: Record<string, number> }) | null>(null)
  const [models, setModels] = useState<{ versions: ModelVersion[]; training: TrainingStatus; dataset_available: boolean; accepted_feedback_unused: number } | null>(null)
  const [sample, setSample] = useState(100000)
  const [confirm, setConfirm] = useState<ModelVersion | null>(null)
  const logRef = useRef<HTMLPreElement>(null)

  const loadFb = useCallback(() => modelApi.feedback(status, page).then(setFb).catch((e) => toast.error(errorMessage(e))), [status, page, toast])
  const loadModels = useCallback(() => modelApi.models().then(setModels).catch((e) => toast.error(errorMessage(e))), [toast])
  useEffect(() => { loadFb() }, [loadFb])
  useEffect(() => { loadModels() }, [loadModels])

  // poll while a training job runs
  const running = models?.training.running
  useEffect(() => {
    if (!running) return
    const id = setInterval(async () => {
      try {
        const st = await modelApi.status()
        setModels((m) => (m ? { ...m, training: st } : m))
        if (!st.running) {
          loadModels()
          if (st.error) toast.error(`Training failed: ${st.error}`)
          else toast.success(`Training finished: ${st.version} is ready. Review it and click Activate.`)
        }
      } catch { /* keep polling */ }
    }, 2000)
    return () => clearInterval(id)
  }, [running, loadModels, toast])
  useEffect(() => { logRef.current?.scrollTo(0, logRef.current.scrollHeight) }, [models?.training.log.length])

  const review = async (f: Feedback, s: 'accepted' | 'rejected') => {
    try { await modelApi.review(f.id, s); toast.success(`Report ${s}.`); loadFb(); loadModels() } catch (e) { toast.error(errorMessage(e)) }
  }
  const retrain = async () => {
    try { const r = await modelApi.retrain(sample); toast.info(r.message); loadModels() } catch (e) { toast.error(errorMessage(e)) }
  }
  const activate = async (v: ModelVersion) => {
    try { const r = await modelApi.activate(v.id); toast.success(r.message); setConfirm(null); loadModels() } catch (e) { toast.error(errorMessage(e)) }
  }

  if (!models) return <PageLoader />
  const active = models.versions.find((v) => v.is_active)
  const tr = models.training
  return (
    <>
      <PageHeader title="Model & Feedback" subtitle="Review user reports, retrain the model with accepted corrections, and manage model versions" />

      {/* ---- feedback queue ---- */}
      <div className="card">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-white">User reports of wrong results</h2>
          <Tabs value={status || 'all'} onChange={(k) => { setStatus(k === 'all' ? '' : k); setPage(1) }}
            items={(['pending', 'accepted', 'rejected', 'all'] as const).map((k) => ({ key: k, label: <span className="capitalize">{k}{k !== 'all' && fb ? ` (${fb.counts[k] ?? 0})` : ''}</span> }))} />
        </div>
        <div className="overflow-x-auto">
          <table className="data-table w-full min-w-[820px] text-sm">
            <thead><tr>
              <th className="py-2">URL</th><th>Model said</th><th>User says</th><th>Comment</th><th>User</th><th>Status</th><th className="text-right">Review</th></tr></thead>
            <tbody>
              {fb?.items.map((f) => (
                <tr key={f.id} className="border-b border-navy-700/50">
                  <td className="max-w-[260px]"><UrlInline url={f.url} /></td>
                  <td>{f.predicted}</td>
                  <td className={f.correct_label === 'PHISHING' ? 'text-red-300' : 'text-emerald-300'}>{f.correct_label}</td>
                  <td className="max-w-[200px] truncate text-slate-400" title={f.comment}>{f.comment || '—'}</td>
                  <td className="text-slate-400">{f.user_email}</td>
                  <td className="capitalize">{f.status}{f.used_in_version && <span className="text-xs text-slate-500"> · {f.used_in_version}</span>}</td>
                  <td className="whitespace-nowrap text-right">
                    <button className="btn-ghost px-2 py-1.5 hover:text-emerald-300" disabled={f.status === 'accepted'} onClick={() => review(f, 'accepted')} aria-label="Accept"><Check className="h-4 w-4" /></button>
                    <button className="btn-ghost px-2 py-1.5 hover:text-red-300" disabled={f.status === 'rejected'} onClick={() => review(f, 'rejected')} aria-label="Reject"><X className="h-4 w-4" /></button>
                  </td>
                </tr>
              ))}
              {fb?.items.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-slate-500">No reports here.</td></tr>}
            </tbody>
          </table>
        </div>
        {fb && fb.total > 0 && <Pagination page={fb.page} pageSize={fb.page_size} total={fb.total} onPage={setPage} />}
      </div>

      {/* ---- retraining ---- */}
      <div className="stagger mt-5 grid gap-5 lg:grid-cols-3">
        <div className="card">
          <h2 className="flex items-center gap-2 font-semibold text-white"><BrainCircuit className="h-5 w-5 text-blue-300" /> Retrain the model</h2>
          <p className="mt-1 text-sm text-slate-400">Trains Random Forest, Decision Tree and Logistic Regression on the dataset plus
            <b className="text-slate-200"> {models.accepted_feedback_unused} new accepted report(s)</b>, and saves the best as a new version. The current model keeps running until you activate the new one.</p>
          <label className="label mt-4" htmlFor="sample">Rows to use</label>
          <select id="sample" className="input" value={sample} onChange={(e) => setSample(Number(e.target.value))} disabled={tr.running}>
            <option value={50000}>50,000 rows (fast, ~20 s)</option>
            <option value={100000}>100,000 rows (~40 s)</option>
            <option value={0}>All rows (~2-4 min, best quality)</option>
          </select>
          {!models.dataset_available && <p className="mt-2 text-xs text-yellow-300">Dataset not found on the server. Run <span className="font-mono">python dataset/download_dataset.py</span> first.</p>}
          <button className="btn-primary mt-4 w-full" onClick={retrain} disabled={tr.running || !models.dataset_available}>
            {tr.running ? <Spinner /> : <Play className="h-4 w-4" />} {tr.running ? 'Training…' : 'Start retraining'}
          </button>
        </div>
        <div className="card lg:col-span-2">
          <h3 className="font-semibold text-white">Training log {tr.started_by && <span className="text-xs font-normal text-slate-500">· started by {tr.started_by} at {fmtDate(tr.started_at)}</span>}</h3>
          <pre ref={logRef} className="mt-3 h-56 overflow-auto rounded-xl bg-navy-950 p-3 font-mono text-xs leading-relaxed text-slate-300" aria-live="polite">
            {tr.log.length ? tr.log.join('\n') : 'No training run yet in this server session.'}
          </pre>
          {tr.error && <p className="mt-2 text-sm text-red-300">Error: {tr.error}</p>}
        </div>
      </div>

      {/* ---- versions ---- */}
      <div className="card mt-5">
        <h2 className="mb-3 font-semibold text-white">Model versions</h2>
        <div className="overflow-x-auto">
          <table className="data-table w-full min-w-[860px] text-sm">
            <thead><tr>
              <th className="py-2">Version</th><th>Algorithm</th><th>Accuracy</th><th>Precision</th><th>Recall</th><th>F1</th><th>ROC-AUC</th><th>Rows / reports</th><th>Created</th><th /></tr></thead>
            <tbody>
              {models.versions.map((v) => (
                <tr key={v.id} className={`border-b border-navy-700/50 ${v.is_active ? 'bg-blue-600/10' : ''}`}>
                  <td className="py-2.5 font-semibold text-white">{v.version}{v.is_active && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs text-emerald-300"><CheckCircle2 className="h-3 w-3" /> active</span>}</td>
                  <td>{v.model_name}</td>
                  {(['accuracy', 'precision', 'recall', 'f1', 'roc_auc'] as const).map((k) => {
                    const d = active && !v.is_active ? v.metrics[k] - active.metrics[k] : 0
                    return <td key={k} className="tabular-nums">{pct(v.metrics[k])}{d !== 0 && Math.abs(d) >= 0.0005 && <span className={`ml-1 text-xs ${d > 0 ? 'text-emerald-300' : 'text-red-300'}`}>{d > 0 ? '▲' : '▼'}{(Math.abs(d) * 100).toFixed(1)}</span>}</td>
                  })}
                  <td className="tabular-nums text-slate-400">{v.rows_used.toLocaleString()} / {v.feedback_used}</td>
                  <td className="whitespace-nowrap text-slate-400">{fmtDate(v.created_at)}</td>
                  <td className="text-right">{!v.is_active && <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => setConfirm(v)}>{active && v.id < active.id ? <><RotateCcw className="h-3.5 w-3.5" /> Roll back</> : 'Activate'}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">▲▼ = difference from the active model on its own held-out test set. Note: a version trained on fewer rows is tested on a different sample, so compare with care.</p>
      </div>

      <Modal open={!!confirm} title={`Activate ${confirm?.version}?`} onClose={() => setConfirm(null)}>
        <p className="text-sm text-slate-300">All new scans will use <b>{confirm?.version} ({confirm?.model_name})</b> immediately. You can roll back at any time.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-secondary" onClick={() => setConfirm(null)}>Cancel</button>
          <button className="btn-primary" onClick={() => confirm && activate(confirm)}>Activate</button>
        </div>
      </Modal>
    </>
  )
}
