import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { MailCheck } from 'lucide-react'
import { errorMessage } from '../api/client'
import { authApi } from '../api/services'
import { AuthCard } from '../components/guards'
import { Spinner } from '../components/ui'
import { useToast } from '../context/ToastContext'

/** Used for both registration (mode=register) and password reset (mode=reset). */
export default function VerifyOtp() {
  const [params] = useSearchParams()
  const email = params.get('email') ?? ''
  const mode = params.get('mode') === 'reset' ? 'reset' : 'register'
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [cooldown, setCooldown] = useState(60)
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const toast = useToast()
  const navigate = useNavigate()

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  if (!email) return <Navigate to={mode === 'reset' ? '/forgot-password' : '/register'} replace />

  const setDigit = (i: number, v: string) => {
    const clean = v.replace(/\D/g, '')
    if (clean.length > 1) { // pasted full code
      const arr = clean.slice(0, 6).split('')
      setDigits([...arr, ...Array(6 - arr.length).fill('')])
      refs.current[Math.min(arr.length, 5)]?.focus()
      return
    }
    const next = [...digits]; next[i] = clean; setDigits(next)
    if (clean && i < 5) refs.current[i + 1]?.focus()
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const code = digits.join('')
    if (code.length !== 6) { setError('Enter all 6 digits.'); return }
    setBusy(true); setError('')
    try {
      if (mode === 'register') {
        const r = await authApi.verifyOtp(email, code)
        toast.success(r.message)
        navigate('/login', { state: { email } })
      } else {
        const r = await authApi.verifyResetOtp(email, code)
        sessionStorage.setItem('pg_reset_token', r.reset_token)
        toast.success(r.message)
        navigate('/reset-password')
      }
    } catch (err) {
      setError(errorMessage(err))
      setDigits(Array(6).fill('')); refs.current[0]?.focus()
    } finally { setBusy(false) }
  }

  const resend = async () => {
    try {
      const r = mode === 'reset' ? await authApi.forgotPassword(email) : await authApi.resendOtp(email, 'register')
      toast.info(r.message); setCooldown(60)
    } catch (err) { toast.error(errorMessage(err)) }
  }

  return (
    <AuthCard title={mode === 'reset' ? 'Enter reset code' : 'Verify your email'}
      subtitle={`We sent a 6-digit code to ${email}. It expires in 10 minutes.`}
      footer={<Link className="text-blue-400 hover:underline" to={mode === 'reset' ? '/forgot-password' : '/register'}>Use a different email</Link>}>
      <form onSubmit={submit} className="space-y-5">
        <MailCheck className="mx-auto h-10 w-10 text-blue-400" aria-hidden />
        <div className="flex justify-center gap-2" role="group" aria-label="6-digit code">
          {digits.map((d, i) => (
            <input key={i} ref={(el) => { refs.current[i] = el }} value={d} inputMode="numeric" autoComplete="one-time-code"
              aria-label={`Digit ${i + 1}`} maxLength={6} autoFocus={i === 0}
              onChange={(e) => setDigit(i, e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Backspace' && !d && i > 0) refs.current[i - 1]?.focus() }}
              className="input h-12 w-11 text-center text-lg font-bold sm:w-12" />
          ))}
        </div>
        {error && <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-center text-sm text-red-300">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />} Verify code</button>
        <p className="text-center text-sm text-slate-400">
          Didn&apos;t get it?{' '}
          <button type="button" onClick={resend} disabled={cooldown > 0}
            className="font-semibold text-blue-400 hover:underline disabled:text-slate-500 disabled:no-underline">
            {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
          </button>
        </p>
      </form>
    </AuthCard>
  )
}
