import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { errorMessage } from '../api/client'
import { authApi } from '../api/services'
import { AuthCard } from '../components/guards'
import { Field, PasswordField, Spinner, passwordHint, passwordProblem } from '../components/ui'
import { useToast } from '../context/ToastContext'

export default function Register() {
  const [f, setF] = useState({ full_name: '', email: '', phone: '', password: '', confirm_password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  const navigate = useNavigate()
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const pwErr = passwordProblem(f.password)
  const matchErr = f.confirm_password && f.password !== f.confirm_password ? 'Passwords do not match' : undefined

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (pwErr || matchErr || !f.password) { setError(pwErr || matchErr || 'Password is required'); return }
    setBusy(true)
    try {
      const r = await authApi.register({ ...f, phone: f.phone || undefined })
      toast.success(r.message)
      navigate(`/verify-otp?email=${encodeURIComponent(f.email)}&mode=register`)
    } catch (err) {
      setError(errorMessage(err))
    } finally { setBusy(false) }
  }

  return (
    <AuthCard title="Create your account" subtitle="Start scanning suspicious links in seconds."
      footer={<>Already have an account? <Link className="font-semibold text-blue-400 hover:underline" to="/login">Log in</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Full name" name="full_name" value={f.full_name} onChange={set('full_name')} required autoComplete="name" />
        <Field label="Email" name="email" type="email" value={f.email} onChange={set('email')} required autoComplete="email" />
        <Field label="Phone number (optional)" name="phone" type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" />
        <PasswordField label="Password" name="password" value={f.password} onChange={set('password')} required
          autoComplete="new-password" error={pwErr} hint={passwordHint} />
        <PasswordField label="Confirm password" name="confirm_password" value={f.confirm_password}
          onChange={set('confirm_password')} required autoComplete="new-password" error={matchErr} />
        {error && <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Create account</button>
      </form>
    </AuthCard>
  )
}
