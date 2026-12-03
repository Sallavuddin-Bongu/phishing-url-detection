import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Fingerprint, Flag, Sparkles } from 'lucide-react'
import { errorMessage } from '../api/client'
import { feedbackApi } from '../api/services'
import type { Explanation, Lookalike, Scan } from '../api/types'
import { useToast } from '../context/ToastContext'
import { Modal, Spinner } from './ui'

/** Red banner when the domain imitates a known brand. */
export function LookalikeAlert({ look }: { look?: Lookalike }) {
  if (!look?.is_lookalike) return null
  return (
    <div className="card flex gap-4 border-red-500/50 bg-red-950/40" role="alert">
      <Fingerprint className="h-8 w-8 shrink-0 text-red-300" aria-hidden />
      <div className="text-sm">
        <h3 className="font-semibold text-red-200">Look-alike domain detected</h3>
        {look.target_brand ? (
          <p className="mt-1 text-slate-300">
            This domain imitates <b className="text-white">{look.target_brand}</b>. The official site is{' '}
            <b className="font-mono text-emerald-300">{look.official_domain}</b>.
          </p>
        ) : <p className="mt-1 text-slate-300">The domain uses non-Latin characters that can disguise its real identity.</p>}
        <p className="mt-1 text-slate-400">Technique: {look.technique}{look.matched_part ? <> · matched “<span className="font-mono">{look.matched_part}</span>”</> : null}
          {look.unicode_host ? <> · displays as <span className="font-mono">{look.unicode_host}</span></> : null}</p>
      </div>
    </div>
  )
}

const TO_PHISH = '#dc2626'
const TO_SAFE = '#059669'

/** SHAP: how much each feature pushed THIS prediction towards phishing (+) or safe (−). */
export function ContributionChart({ ex }: { ex: Explanation }) {
  const c = ex.contributions
  if (!c || !c.items?.length) return null
  const isProb = c.unit !== 'log-odds'
  const rows = c.items.slice(0, 10).map((i) => ({
    name: `${i.label} = ${Number.isInteger(i.value) ? i.value : i.value.toFixed(2)}`,
    value: isProb ? +(i.contribution * 100).toFixed(1) : +i.contribution.toFixed(2),
  }))
  const unit = isProb ? ' pts' : ''
  return (
    <div className="card">
      <h3 className="flex items-center gap-2 font-semibold text-white"><Sparkles className="h-4.5 w-4.5 text-blue-300" /> Why the model decided this</h3>
      <p className="mb-3 mt-1 text-xs text-slate-500">
        {c.method}. Bars show how many percentage points each characteristic of <i>this</i> URL moved the phishing
        probability, starting from the model&apos;s average of {isProb ? `${((c.base_value ?? 0.5) * 100).toFixed(0)}%` : 'its intercept'}.
        <span className="ml-2 inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: TO_PHISH }} /> towards phishing</span>
        <span className="ml-2 inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: TO_SAFE }} /> towards safe</span>
      </p>
      <div style={{ height: Math.max(180, rows.length * 30 + 30) }}>
        <ResponsiveContainer>
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 24, left: 8, bottom: 0 }}>
            <CartesianGrid horizontal={false} stroke="#1a2a4a" />
            <XAxis type="number" stroke="#475569" tick={{ fill: '#8a9bb8', fontSize: 11 }} tickLine={false} unit={unit} />
            <YAxis type="category" dataKey="name" width={230} stroke="#475569" tick={{ fill: '#cbd5e1', fontSize: 11 }} tickLine={false} />
            <ReferenceLine x={0} stroke="#64748b" />
            <Tooltip cursor={{ fill: 'rgba(148,163,184,0.08)' }}
              contentStyle={{ background: 'var(--color-navy-900)', border: '1px solid var(--color-navy-600)', borderRadius: 12, color: '#e2e8f0', fontSize: 12 }}
              formatter={(v) => [`${Number(v) > 0 ? '+' : ''}${v}${unit}`, Number(v) > 0 ? 'towards phishing' : 'towards safe']} />
            <Bar dataKey="value" radius={4} maxBarSize={18} isAnimationActive={false}>
              {rows.map((r) => <Cell key={r.name} fill={r.value > 0 ? TO_PHISH : TO_SAFE} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {ex.rule_adjustment && <p className="mt-2 text-xs text-yellow-300">⚑ {ex.rule_adjustment}</p>}
    </div>
  )
}

/** "This result is wrong" -> goes to the admin review queue, then into retraining. */
export function ReportWrongButton({ scan }: { scan: Scan }) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState<'SAFE' | 'PHISHING'>(scan.prediction === 'SAFE' ? 'PHISHING' : 'SAFE')
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const toast = useToast()
  const options: ('SAFE' | 'PHISHING')[] = scan.prediction === 'SUSPICIOUS' ? ['SAFE', 'PHISHING'] : [scan.prediction === 'SAFE' ? 'PHISHING' : 'SAFE']

  const submit = async () => {
    setBusy(true)
    try {
      await feedbackApi.submit(scan.id, label, comment)
      toast.success('Thanks! An administrator will review your report.')
      setDone(true); setOpen(false)
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <>
      <button className="btn-secondary text-xs" disabled={done} onClick={() => setOpen(true)}>
        <Flag className="h-3.5 w-3.5" /> {done ? 'Reported' : 'Report wrong result'}
      </button>
      <Modal open={open} title="Report a wrong result" onClose={() => setOpen(false)}>
        <p className="text-sm text-slate-400">The model said <b className="text-slate-200">{scan.prediction}</b>. What is correct?</p>
        <div className="mt-3 flex gap-2">
          {options.map((o) => (
            <button key={o} onClick={() => setLabel(o)} aria-pressed={label === o}
              className={`btn flex-1 border ${label === o ? 'border-blue-500 bg-blue-600/20 text-blue-200' : 'border-navy-600 text-slate-300'}`}>
              It is {o === 'SAFE' ? 'safe' : 'phishing'}
            </button>
          ))}
        </div>
        <label className="label mt-4" htmlFor="fb-comment">Comment (optional)</label>
        <textarea id="fb-comment" className="input min-h-20" maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)}
          placeholder="e.g. This is my college's official website" />
        <p className="mt-2 text-xs text-slate-500">Accepted reports are used to retrain and improve the model.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn-primary" disabled={busy} onClick={submit}>{busy && <Spinner />} Send report</button>
        </div>
      </Modal>
    </>
  )
}
