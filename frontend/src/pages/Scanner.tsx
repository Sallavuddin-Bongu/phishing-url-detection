import { useState, type FormEvent } from 'react'
import { Link2, MessageSquareWarning, ScanSearch, ShieldQuestion } from 'lucide-react'
import MessageScanner from '../components/MessageScanner'
import { errorMessage } from '../api/client'
import { scanApi } from '../api/services'
import type { Scan } from '../api/types'
import ScanResult from '../components/ScanResult'
import { PageHeader, Spinner, Tabs } from '../components/ui'
import { useToast } from '../context/ToastContext'

/** Client-side check (the backend validates again). Returns an error message or ''. */
export function validateUrlInput(raw: string): string {
  const v = raw.trim()
  if (!v) return 'Please enter a URL.'
  if (v.length > 2048) return 'URL is too long (max 2048 characters).'
  if (/\s/.test(v)) return 'URL must not contain spaces.'
  if (/^[a-z][a-z0-9+.-]*:(?!\/\/)(?!\d)/i.test(v) || (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) && !/^https?:\/\//i.test(v)))
    return 'Only http:// and https:// URLs can be scanned.'
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `http://${v}`)
    if (!u.hostname.includes('.') && !/^\[.*\]$/.test(u.hostname)) return 'Enter a full domain, e.g. https://www.example.com'
  } catch {
    return 'This does not look like a valid URL.'
  }
  return ''
}

const EXAMPLES = ['https://www.google.com', 'https://paypa1.com/signin', 'http://paypal.com.secure-login.verify-account.tk/webscr?cmd=login']

export default function Scanner() {
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Scan | null>(null)
  const [tab, setTab] = useState<'url' | 'message'>('url')
  const toast = useToast()

  const submit = async (e?: FormEvent, value = url) => {
    e?.preventDefault()
    const err = validateUrlInput(value)
    setError(err)
    if (err) return
    setBusy(true)
    try {
      const r = await scanApi.scan(value.trim())
      setResult(r)
      if (r.prediction === 'PHISHING') toast.error('Warning: this URL looks like phishing.')
      else if (r.prediction === 'SUSPICIOUS') toast.info('This URL looks suspicious - be careful.')
      else toast.success('Scan complete - no strong phishing signs found.')
    } catch (err2) {
      setError(errorMessage(err2))
    } finally { setBusy(false) }
  }

  return (
    <>
      <PageHeader title="URL Scanner" subtitle="Check a single link, or a whole email/SMS. Links are analysed by the ML model - the server never opens them." />
      <Tabs className="mb-5" value={tab} onChange={setTab} items={[
        { key: 'url', label: 'Single URL', icon: <Link2 className="h-4 w-4" /> },
        { key: 'message', label: 'Email / SMS message', icon: <MessageSquareWarning className="h-4 w-4" /> },
      ]} />
      {tab === 'message' ? <MessageScanner /> : <>
      <form onSubmit={submit} className="card" noValidate>
        <label htmlFor="url" className="label">Website URL</label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className={`relative flex-1 rounded-xl ${busy ? 'scan-beam' : ''}`}>
            <Link2 className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-fog" />
            <input id="url" className="input py-3.5 pl-12 font-mono text-[15px]" placeholder="https://www.example.com" value={url}
              onChange={(e) => { setUrl(e.target.value); setError('') }} autoComplete="off" spellCheck={false}
              aria-invalid={!!error} aria-describedby="url-err" />
          </div>
          <button className="btn-primary px-7 py-3.5" disabled={busy}>
            {busy ? <Spinner /> : <ScanSearch className="h-4 w-4" />} {busy ? 'Checking…' : 'Check URL'}
          </button>
        </div>
        {error && <p id="url-err" role="alert" className="mt-2 text-sm text-red-400">{error}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          Try:
          {EXAMPLES.map((x) => (
            <button key={x} type="button" className="max-w-[260px] truncate rounded-lg bg-navy-900 px-2 py-1 font-mono hover:text-blue-300"
              onClick={() => { setUrl(x); submit(undefined, x) }}>{x}</button>
          ))}
        </div>
      </form>

      <div className="mt-6">
        {busy && !result && <div className="card flex items-center justify-center gap-3 py-16 text-fog"><Spinner className="h-6 w-6 text-blue-400" /> Taking the link apart and scoring it…</div>}
        {result ? <ScanResult key={result.id} scan={result} /> : !busy && (
          <div className="flex flex-col items-center gap-3 rounded-[20px] border border-dashed border-navy-600 py-14 text-center">
            <ShieldQuestion className="h-10 w-10 text-navy-600" />
            <p className="max-w-[46ch] text-fog">Paste a link above. You will see each part of it marked, a risk score, and the reasons behind it.</p>
          </div>
        )}
      </div>
      </>}
    </>
  )
}
