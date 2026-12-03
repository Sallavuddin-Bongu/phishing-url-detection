import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { errorMessage } from '../api/client'
import { authApi } from '../api/services'
import { AuthCard } from '../components/guards'
import { Field, Spinner } from '../components/ui'
import { useToast } from '../context/ToastContext'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  const navigate = useNavigate()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!email) { setError('Enter your registered email.'); return }
    setBusy(true); setError('')
    try {
      const r = await authApi.forgotPassword(email)
      toast.info(r.message)
      navigate(`/verify-otp?email=${encodeURIComponent(email)}&mode=reset`)
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  return (
    <AuthCard title="Forgot your password?" subtitle="Enter your registered email and we'll send you a reset code."
      footer={<Link className="text-blue-400 hover:underline" to="/login">Back to login</Link>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email" name="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        {error && <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Send reset code</button>
      </form>
    </AuthCard>
  )
}
