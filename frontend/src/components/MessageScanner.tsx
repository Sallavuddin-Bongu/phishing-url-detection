import { Fragment, useState, type FormEvent, type ReactNode } from 'react'
import { AlertOctagon, ChevronDown, MessageSquareWarning, ShieldAlert, ShieldCheck } from 'lucide-react'
import { errorMessage } from '../api/client'
import { scanApi } from '../api/services'
import type { MessageResult } from '../api/types'
import ScanResult from './ScanResult'
import { PredictionBadge, RiskText, Spinner } from './ui'
import { useToast } from '../context/ToastContext'

const SAMPLE = `Dear Customer, your SBI account will be BLOCKED today due to pending KYC.
Update your KYC immediately at http://sbi-kyc-update.in/login to avoid suspension.
Do not ignore. - SBI Team`

const VERDICT = {
  DANGEROUS: { cls: 'border-red-500/50 bg-red-950/40 text-red-200', Icon: AlertOctagon },
  SUSPICIOUS: { cls: 'border-yellow-500/50 bg-yellow-950/30 text-yellow-200', Icon: ShieldAlert },
  'LIKELY SAFE': { cls: 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200', Icon: ShieldCheck },
} as const

/** Highlight the red-flag phrases inside the original message. */
function highlight(text: string, phrases: string[]): ReactNode {
  const list = [...new Set(phrases.filter(Boolean))].sort((a, b) => b.length - a.length)
  if (!list.length) return text
  const rx = new RegExp(`(${list.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  return text.split(rx).map((part, i) =>
    i % 2 === 1 ? <mark key={i} className="rounded bg-red-500/25 px-0.5 text-red-100">{part}</mark> : <Fragment key={i}>{part}</Fragment>)
}

export default function MessageScanner() {
  const [text, setText] = useState('')
  const [analysed, setAnalysed] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [res, setRes] = useState<MessageResult | null>(null)
  const [openId, setOpenId] = useState<number | null>(null)
  const toast = useToast()

  const submit = async (e?: FormEvent, value = text) => {
    e?.preventDefault()
    if (!value.trim()) { setError('Paste an email, SMS or WhatsApp message.'); return }
    setBusy(true); setError('')
    try {
      const r = await scanApi.message(value)
      setRes(r); setAnalysed(value); setOpenId(null)
      if (r.verdict === 'DANGEROUS') toast.error('Warning: this message looks like a scam.')
      else toast.success('Message analysed.')
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  const v = res ? VERDICT[res.verdict] : null
  const phrases = res?.text_analysis.red_flags.flatMap((f) => f.phrases) ?? []
  return (
    <>
      <form onSubmit={submit} className="card" noValidate>
        <label htmlFor="msg" className="label">Paste the suspicious email, SMS or WhatsApp message</label>
        <textarea id="msg" className="input min-h-40 font-mono text-sm" maxLength={10000} value={text}
          onChange={(e) => { setText(e.target.value); setError('') }} placeholder="Paste the full message here…" />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <button type="button" className="text-xs text-slate-400 hover:text-blue-300" onClick={() => { setText(SAMPLE); submit(undefined, SAMPLE) }}>
            Try an example scam message
          </button>
          <button className="btn-primary px-6" disabled={busy}>
            {busy ? <Spinner /> : <MessageSquareWarning className="h-4 w-4" />} {busy ? 'Analysing…' : 'Analyse message'}
          </button>
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-red-400">{error}</p>}
        <p className="mt-2 text-xs text-slate-500">Links in the message are analysed as text and saved to your history. The server never opens them.</p>
      </form>

      {res && v && (
        <div className="mt-6 space-y-5 animate-fade-up" data-testid="message-result">
          <div className={`card flex items-start gap-4 border ${v.cls}`}>
            <v.Icon className="h-10 w-10 shrink-0" aria-hidden />
            <div>
              <p className="text-xl font-extrabold tracking-wide">{res.verdict} · {res.risk_score.toFixed(0)}/100</p>
              <p className="mt-1 text-sm text-slate-300">{res.summary}</p>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="card">
              <h3 className="font-semibold text-white">Message wording</h3>
              <p className="mt-1 text-sm text-slate-400">
                Verdict <b className="text-slate-200">{res.text_analysis.label}</b> · risk {res.text_analysis.risk_score.toFixed(0)}/100
                {res.text_analysis.model_probability !== null && <> · text model {(res.text_analysis.model_probability * 100).toFixed(0)}%</>}
              </p>
              <div className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-navy-900 p-3 font-mono text-xs leading-relaxed text-slate-300">
                {highlight(analysed, phrases)}
              </div>
            </div>
            <div className="card">
              <h3 className="font-semibold text-white">Scam tactics found</h3>
              {res.text_analysis.red_flags.length === 0 ? <p className="mt-2 text-sm text-slate-500">No common scam phrases detected.</p> : (
                <ul className="mt-3 space-y-3">
                  {res.text_analysis.red_flags.map((f) => (
                    <li key={f.category}>
                      <p className="text-sm font-medium text-red-300">{f.category}</p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {f.phrases.map((p) => <span key={p} className="rounded-md bg-navy-900 px-2 py-0.5 text-xs text-slate-300">“{p}”</span>)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {res.text_analysis.model_name && <p className="mt-4 text-xs text-slate-500">Text model: {res.text_analysis.model_name}</p>}
            </div>
          </div>

          <div className="card">
            <h3 className="mb-3 font-semibold text-white">Links in the message ({res.urls.length})</h3>
            {res.urls.length === 0 ? <p className="text-sm text-slate-500">No links found.</p> : (
              <ul className="divide-y divide-navy-700/60">
                {res.urls.map((s) => (
                  <li key={s.id} className="py-2">
                    <button className="flex w-full items-center justify-between gap-3 text-left" onClick={() => setOpenId(openId === s.id ? null : s.id)}
                      aria-expanded={openId === s.id}>
                      <span className="min-w-0">
                        <span className="block truncate font-mono text-sm text-slate-200">{s.url}</span>
                        <span className="text-xs text-slate-500">risk {s.risk_score.toFixed(0)} · <RiskText value={s.risk_level} />
                          {s.explanation.lookalike?.is_lookalike && <> · <span className="text-red-300">imitates {s.explanation.lookalike.target_brand ?? 'a brand'}</span></>}</span>
                      </span>
                      <span className="flex items-center gap-2"><PredictionBadge value={s.prediction} /><ChevronDown className={`h-4 w-4 transition ${openId === s.id ? 'rotate-180' : ''}`} /></span>
                    </button>
                    {openId === s.id && <div className="mt-3"><ScanResult scan={s} /></div>}
                  </li>
                ))}
              </ul>
            )}
            {res.skipped_urls.length > 0 && <p className="mt-2 text-xs text-slate-500">Skipped (not valid URLs): {res.skipped_urls.map((x) => x.url).join(', ')}</p>}
          </div>
          <p className="text-xs text-slate-500">{res.disclaimer}</p>
        </div>
      )}
    </>
  )
}
