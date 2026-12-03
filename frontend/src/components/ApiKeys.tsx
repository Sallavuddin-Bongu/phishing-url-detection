import { useCallback, useEffect, useState } from 'react'
import { Copy, Download, KeyRound, Puzzle, Trash2 } from 'lucide-react'
import { errorMessage } from '../api/client'
import { keysApi } from '../api/services'
import type { ApiKey } from '../api/types'
import { useToast } from '../context/ToastContext'
import { Modal, Spinner, fmtDate } from './ui'

// dev: the FastAPI port. Deployed: the API lives on the same address as the website.
export const API_BASE = import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://127.0.0.1:8000' : window.location.origin)

export default function ApiKeys() {
  const [keys, setKeys] = useState<ApiKey[]>([])
  const [name, setName] = useState('Chrome extension')
  const [busy, setBusy] = useState(false)
  const [newKey, setNewKey] = useState<string | null>(null)
  const toast = useToast()
  const load = useCallback(() => keysApi.list().then(setKeys).catch((e) => toast.error(errorMessage(e))), [toast])
  useEffect(() => { load() }, [load])

  const create = async () => {
    setBusy(true)
    try { const r = await keysApi.create(name || 'Chrome extension'); setNewKey(r.key); load() }
    catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  const revoke = async (k: ApiKey) => {
    try { await keysApi.revoke(k.id); toast.success('Key revoked. Devices using it are disconnected.'); load() }
    catch (e) { toast.error(errorMessage(e)) }
  }
  const copy = async (t: string) => {
    try { await navigator.clipboard.writeText(t); toast.success('Copied to clipboard.') } catch { toast.info('Select the text and copy it manually.') }
  }

  return (
    <div className="card lg:col-span-2">
      <h2 className="flex items-center gap-2 font-semibold text-white"><Puzzle className="h-5 w-5 text-blue-300" /> Browser extension & API keys</h2>
      <p className="mt-1 text-sm text-slate-400">The PhishGuard Chrome extension checks pages as you browse and warns you on phishing sites. It connects to your account with a personal API key.</p>

      <ol className="mt-4 grid gap-3 text-sm text-slate-300 md:grid-cols-4">
        <li className="rounded-xl bg-navy-900 p-3"><b className="text-blue-300">1.</b> <a className="text-blue-400 underline" href="/downloads/phishguard-extension.zip" download>Download the extension</a> and unzip it.</li>
        <li className="rounded-xl bg-navy-900 p-3"><b className="text-blue-300">2.</b> Open <span className="font-mono">chrome://extensions</span>, turn on <b>Developer mode</b>, click <b>Load unpacked</b> and pick the unzipped folder.</li>
        <li className="rounded-xl bg-navy-900 p-3"><b className="text-blue-300">3.</b> Create an API key below and copy it.</li>
        <li className="rounded-xl bg-navy-900 p-3"><b className="text-blue-300">4.</b> Click the extension icon → <b>Settings</b>, paste the key and server <span className="break-all font-mono text-xs">{API_BASE}</span>.</li>
      </ol>

      <div className="mt-5 flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1">
          <label className="label" htmlFor="key-name">Key name</label>
          <input id="key-name" className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <button className="btn-primary" onClick={create} disabled={busy}>{busy ? <Spinner /> : <KeyRound className="h-4 w-4" />} Create API key</button>
        <a className="btn-secondary" href="/downloads/phishguard-extension.zip" download><Download className="h-4 w-4" /> Extension (.zip)</a>
      </div>

      <ul className="mt-4 divide-y divide-navy-700/60">
        {keys.map((k) => (
          <li key={k.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
            <div>
              <p className="text-slate-200">{k.name} <span className="ml-2 font-mono text-xs text-slate-500">{k.prefix}…</span></p>
              <p className="text-xs text-slate-500">Created {fmtDate(k.created_at)} · last used {fmtDate(k.last_used_at)}</p>
            </div>
            <button className="btn-ghost px-2 py-1.5 hover:text-red-300" onClick={() => revoke(k)} aria-label={`Revoke ${k.name}`}><Trash2 className="h-4 w-4" /></button>
          </li>
        ))}
        {keys.length === 0 && <li className="py-3 text-sm text-slate-500">No API keys yet.</li>}
      </ul>

      <Modal open={!!newKey} title="Your new API key" onClose={() => setNewKey(null)}>
        <p className="text-sm text-yellow-300">Copy it now - for your security it will never be shown again.</p>
        <div className="mt-3 flex gap-2">
          <input readOnly className="input font-mono text-xs" value={newKey ?? ''} onFocus={(e) => e.target.select()} aria-label="API key" />
          <button className="btn-secondary" onClick={() => newKey && copy(newKey)}><Copy className="h-4 w-4" /></button>
        </div>
        <p className="mt-3 text-xs text-slate-500">Treat it like a password. If it leaks, revoke it here.</p>
        <div className="mt-4 flex justify-end"><button className="btn-primary" onClick={() => setNewKey(null)}>Done</button></div>
      </Modal>
    </div>
  )
}
