import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { errorMessage } from '../api/client'
import { AuthCard } from '../components/guards'
import { Field, PasswordField, Spinner } from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'

export default function Login() {
  const loc = useLocation() as { state?: { email?: string; from?: string } }
  const [email, setEmail] = useState(loc.state?.email ?? '')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [unverified, setUnverified] = useState(false)
  const { login } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!email || !password) { setError('Email and password are required.'); return }
    setBusy(true); setError(''); setUnverified(false)
    try {
      const user = await login(email, password, remember)
      toast.success(`Welcome back, ${user.full_name.split(' ')[0]}!`)
      navigate(loc.state?.from ?? (user.role === 'admin' ? '/admin' : '/dashboard'), { replace: true })
    } catch (err) {
      const msg = errorMessage(err)
      setError(msg)
      setUnverified(msg.toLowerCase().includes('verify your email'))
    } finally { setBusy(false) }
  }

  return (
    <AuthCard title="Welcome back" subtitle="Log in to scan and track suspicious URLs."
      footer={<>New here? <Link className="font-semibold text-blue-400 hover:underline" to="/register">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email" name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        <PasswordField label="Password" name="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        <div className="flex items-center justify-between text-sm">
          <label className="flex cursor-pointer items-center gap-2 text-slate-300">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 accent-blue-600" />
            Remember me
          </label>
          <Link to="/forgot-password" className="text-blue-400 hover:underline">Forgot password?</Link>
        </div>
        {error && (
          <div role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
            {unverified && <> <Link className="font-semibold underline" to={`/verify-otp?email=${encodeURIComponent(email)}&mode=register`}>Verify now</Link></>}
          </div>
        )}
        <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Log in</button>
      </form>
    </AuthCard>
  )
}
