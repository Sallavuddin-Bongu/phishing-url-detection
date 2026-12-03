import { useState, type FormEvent } from 'react'
import { BadgeCheck, CalendarDays, Clock, Mail, Phone, Shield } from 'lucide-react'
import { errorMessage } from '../api/client'
import { profileApi } from '../api/services'
import { Field, Modal, PageHeader, PasswordField, Spinner, fmtDate } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'

export default function Profile() {
  const { user, setUser } = useAuth()
  const toast = useToast()
  const [name, setName] = useState(user?.full_name ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [saving, setSaving] = useState(false)
  const [emailOpen, setEmailOpen] = useState(false)
  const [newEmail, setNewEmail] = useState('')
  const [pw, setPw] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState<'request' | 'verify'>('request')
  const [busy, setBusy] = useState(false)
  if (!user) return null

  const save = async (e: FormEvent) => {
    e.preventDefault(); setSaving(true)
    try { setUser(await profileApi.update(name, phone)); toast.success('Profile updated.') }
    catch (err) { toast.error(errorMessage(err)) } finally { setSaving(false) }
  }
  const requestEmail = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true)
    try { const r = await profileApi.requestEmailChange(newEmail, pw); toast.info(r.message); setStep('verify'); setPw('') }
    catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }
  const verifyEmail = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true)
    try {
      setUser(await profileApi.confirmEmailChange(code))
      toast.success('Email address updated.'); setEmailOpen(false); setStep('request'); setCode(''); setNewEmail('')
    } catch (err) { toast.error(errorMessage(err)) } finally { setBusy(false) }
  }

  const info = [
    { icon: Mail, label: 'Email', value: user.email },
    { icon: Phone, label: 'Phone', value: user.phone || 'Not provided' },
    { icon: Shield, label: 'Role', value: user.role === 'admin' ? 'Administrator' : 'User' },
    { icon: BadgeCheck, label: 'Status', value: `${user.is_verified ? 'Verified' : 'Unverified'} · ${user.is_active ? 'Active' : 'Inactive'}` },
    { icon: CalendarDays, label: 'Member since', value: fmtDate(user.created_at) },
    { icon: Clock, label: 'Last login', value: fmtDate(user.last_login_at) },
  ]

  return (
    <>
      <PageHeader title="Profile" subtitle="Your account information" />
      <div className="stagger grid gap-5 lg:grid-cols-3">
        <div className="card lg:col-span-1">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br from-blue-400 to-blue-700 font-display text-4xl font-bold text-white ring-4 ring-navy-950" style={{ boxShadow: '0 0 0 5px rgb(var(--brand-rgb) / .25), 0 18px 40px -14px rgb(var(--brand-rgb) / .7)' }}>{user.full_name[0]?.toUpperCase()}</div>
            <p className="mt-4 font-display text-2xl font-bold text-ice">{user.full_name}</p>
            <p className="text-sm text-slate-400">{user.email}</p>
          </div>
          <dl className="mt-6 space-y-3">
            {info.map(({ icon: I, label, value }) => (
              <div key={label} className="flex items-start gap-3 text-sm">
                <I className="mt-0.5 h-4 w-4 text-slate-500" />
                <div><dt className="text-xs text-slate-500">{label}</dt><dd className="text-slate-200">{value}</dd></div>
              </div>
            ))}
          </dl>
        </div>
        <div className="space-y-5 lg:col-span-2">
          <form className="card space-y-4" onSubmit={save}>
            <h2 className="font-semibold text-white">Edit details</h2>
            <Field label="Full name" name="full_name" value={name} onChange={(e) => setName(e.target.value)} required />
            <Field label="Phone number (optional)" name="phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <button className="btn-primary" disabled={saving}>{saving && <Spinner />} Save changes</button>
          </form>
          <div className="card">
            <h2 className="font-semibold text-white">Email address</h2>
            <p className="mt-1 text-sm text-slate-400">Changing your email requires your password and a code sent to the new address.</p>
            <button className="btn-secondary mt-4" onClick={() => setEmailOpen(true)}>Change email</button>
          </div>
        </div>
      </div>

      <Modal open={emailOpen} title="Change email" onClose={() => { setEmailOpen(false); setStep('request') }}>
        {step === 'request' ? (
          <form className="space-y-4" onSubmit={requestEmail}>
            <Field label="New email" name="new_email" type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
            <PasswordField label="Current password" name="current_password" value={pw} onChange={(e) => setPw(e.target.value)} required />
            <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Send verification code</button>
          </form>
        ) : (
          <form className="space-y-4" onSubmit={verifyEmail}>
            <p className="text-sm text-slate-400">Enter the 6-digit code sent to <b className="text-slate-200">{newEmail}</b>.</p>
            <Field label="Verification code" name="code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required />
            <button className="btn-primary w-full" disabled={busy || code.length !== 6}>{busy && <Spinner />} Confirm new email</button>
          </form>
        )}
      </Modal>
    </>
  )
}
