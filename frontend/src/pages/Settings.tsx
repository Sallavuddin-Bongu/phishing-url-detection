import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { errorMessage } from '../api/client'
import { profileApi } from '../api/services'
import ApiKeys from '../components/ApiKeys'
import ThemePicker from '../components/ThemePicker'
import { PageHeader, PasswordField, Spinner, passwordHint, passwordProblem } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'

function Toggle({ label, text, checked, onChange }: { label: string; text: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl bg-navy-900 p-4">
      <span><span className="block font-medium text-slate-200">{label}</span><span className="text-sm text-slate-500">{text}</span></span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="relative mt-1 h-6 w-11 shrink-0 rounded-full bg-navy-600 transition peer-checked:bg-blue-600 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400
        after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" aria-hidden />
    </label>
  )
}

export default function Settings() {
  const { user, setUser, logout } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const [cur, setCur] = useState('')
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  if (!user) return null

  const toggle = async (sec: boolean, phish: boolean) => {
    try { setUser(await profileApi.notifications(sec, phish)); toast.success('Notification preferences saved.') }
    catch (e) { toast.error(errorMessage(e)) }
  }
  const pwErr = passwordProblem(pw)
  const matchErr = confirm && pw !== confirm ? 'Passwords do not match' : undefined
  const changePw = async (e: FormEvent) => {
    e.preventDefault()
    if (!cur || !pw || pwErr || matchErr) { toast.error(pwErr || matchErr || 'Fill in all password fields.'); return }
    setBusy(true)
    try {
      const r = await profileApi.changePassword(cur, pw, confirm)
      toast.success(r.message)
      await logout(); navigate('/login')
    } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }

  return (
    <>
      <PageHeader title="Settings" subtitle="Security and notification preferences" />
      <div className="stagger grid gap-5 lg:grid-cols-2">
        <div className="card space-y-3">
          <h2 className="font-semibold text-white">Email notifications</h2>
          <Toggle label="Security alerts" text="Password changes, email changes and other account security events."
            checked={user.notify_security_alerts} onChange={(v) => toggle(v, user.notify_phishing_alerts)} />
          <Toggle label="Phishing detection alerts" text="Email me when a URL I scan is classified as PHISHING."
            checked={user.notify_phishing_alerts} onChange={(v) => toggle(user.notify_security_alerts, v)} />
          <p className="text-xs text-slate-500">Registration codes, password-reset codes and password-change confirmations are always sent.</p>
        </div>
        <form className="card space-y-4" onSubmit={changePw} noValidate>
          <h2 className="font-semibold text-white">Change password</h2>
          <PasswordField label="Current password" name="current" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" />
          <PasswordField label="New password" name="new" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" error={pwErr} hint={passwordHint} />
          <PasswordField label="Confirm new password" name="confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" error={matchErr} />
          <p className="text-xs text-slate-500">You will be signed out of all devices after changing your password.</p>
          <button className="btn-primary" disabled={busy}>{busy && <Spinner />} Update password</button>
        </form>
        <div className="card lg:col-span-2">
          <h2 className="font-semibold text-white">Appearance</h2>
          <p className="mt-1 mb-4 text-sm text-slate-400">Pick a colour theme. It is saved on this device and changes instantly.</p>
          <ThemePicker />
        </div>
        <ApiKeys />
        <div className="card lg:col-span-2 flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold text-white">Sign out</h2><p className="text-sm text-slate-400">End your session on this device.</p></div>
          <button className="btn-danger" onClick={async () => { await logout(); toast.success('Logged out.'); navigate('/login') }}><LogOut className="h-4 w-4" /> Logout</button>
        </div>
      </div>
    </>
  )
}
