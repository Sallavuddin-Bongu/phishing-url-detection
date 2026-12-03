import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { errorMessage } from '../api/client'
import { authApi } from '../api/services'
import { AuthCard } from '../components/guards'
import { PasswordField, Spinner, passwordHint, passwordProblem } from '../components/ui'
import { useToast } from '../context/ToastContext'

export default function ResetPassword() {
  const token = sessionStorage.getItem('pg_reset_token')
  const [pw, setPw] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const toast = useToast()
  const navigate = useNavigate()

  if (!token && !done) return <Navigate to="/forgot-password" replace />
  const pwErr = passwordProblem(pw)
  const matchErr = confirm && pw !== confirm ? 'Passwords do not match' : undefined

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!pw || pwErr || matchErr) { setError(pwErr || matchErr || 'Enter a new password.'); return }
    setBusy(true); setError('')
    try {
      const r = await authApi.resetPassword(token!, pw, confirm)
      sessionStorage.removeItem('pg_reset_token')
      setDone(true)
      toast.success(r.message)
      setTimeout(() => navigate('/login'), 1500)
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  if (done) return (
    <AuthCard title="Password updated" subtitle="Your password was reset. A confirmation email has been sent.">
      <Link to="/login" className="btn-primary w-full">Go to login</Link>
    </AuthCard>
  )

  return (
    <AuthCard title="Create a new password" subtitle="Choose a strong password you haven't used before.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <PasswordField label="New password" name="password" value={pw} onChange={(e) => setPw(e.target.value)}
          autoComplete="new-password" error={pwErr} hint={passwordHint} />
        <PasswordField label="Confirm new password" name="confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password" error={matchErr} />
        {error && <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Reset password</button>
      </form>
    </AuthCard>
  )
}
