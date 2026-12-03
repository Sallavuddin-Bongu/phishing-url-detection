import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Lock, MessageSquareWarning, Puzzle, ScanSearch } from 'lucide-react'
import { Logo } from '../components/Layout'
import UrlAnatomy from '../components/UrlAnatomy'
import { useAuth } from '../context/AuthContext'
import ThemePicker from '../components/ThemePicker'
import type { Lookalike, Prediction } from '../api/types'

/* Real output of the trained model for these three links (captured from the backend). */
const DEMOS: { url: string; prediction: Prediction; risk: number; features: Record<string, number>; lookalike: Lookalike; reason: string }[] = [
  { url: 'https://paypa1.com/signin', prediction: 'PHISHING', risk: 93,
    features: { domain_has_digits: 1, suspicious_keyword_count: 1 },
    lookalike: { is_lookalike: true, target_brand: 'paypal', official_domain: 'paypal.com' },
    reason: 'Swaps the letter l for the digit 1 to imitate paypal.com.' },
  { url: 'http://sbi-kyc-update.in/login.php?redirect=account', prediction: 'PHISHING', risk: 76,
    features: { domain_hyphens: 2, suspicious_keyword_count: 3, has_php_or_exe: 1, has_redirect_pattern: 1 },
    lookalike: { is_lookalike: true, target_brand: 'sbi', official_domain: 'sbi.co.in' },
    reason: 'Uses the SBI name on a domain SBI does not own. The real site is sbi.co.in.' },
  { url: 'https://en.wikipedia.org/wiki/Phishing', prediction: 'SAFE', risk: 2,
    features: { num_subdomains: 1, domain_in_top_list: 1 },
    lookalike: { is_lookalike: false },
    reason: 'A well-known domain with a plain, readable path.' },
]
const VERDICT_INK: Record<Prediction, string> = { SAFE: 'text-emerald-300', SUSPICIOUS: 'text-yellow-300', PHISHING: 'text-red-300' }
const VERDICT_DOT: Record<Prediction, string> = { SAFE: 'bg-emerald-400', SUSPICIOUS: 'bg-yellow-400', PHISHING: 'bg-red-400' }

/** The hero: a link is typed into an address bar, scanned, then taken apart. */
function HeroDemo() {
  const [idx, setIdx] = useState(0)
  const [typed, setTyped] = useState(0)
  const [phase, setPhase] = useState<'typing' | 'scanning' | 'done'>('typing')
  const demo = DEMOS[idx]

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setTyped(demo.url.length); setPhase('done'); return }
    setTyped(0); setPhase('typing')
    let i = 0
    const type = setInterval(() => {
      i += 1; setTyped(i)
      if (i >= demo.url.length) {
        clearInterval(type)
        setPhase('scanning')
        setTimeout(() => setPhase('done'), 1100)
      }
    }, 38)
    return () => clearInterval(type)
  }, [idx, demo.url.length])

  return (
    <div className="relative">
      <div className="card p-0" style={{ boxShadow: 'inset 0 1px 0 rgb(255 255 255 / .05), 0 40px 80px -40px rgb(var(--brand-rgb) / .45)' }}>
        {/* address bar */}
        <div className="flex items-center gap-3 border-b border-navy-700 px-4 py-3">
          <span className="flex gap-1.5" aria-hidden><i className="h-2.5 w-2.5 rounded-full bg-navy-600" /><i className="h-2.5 w-2.5 rounded-full bg-navy-600" /><i className="h-2.5 w-2.5 rounded-full bg-navy-600" /></span>
          <div className={`flex-1 truncate rounded-lg bg-navy-950 px-3 py-2 font-mono text-[13px] text-slate-300 ${phase === 'scanning' ? 'scan-beam' : ''}`}>
            {demo.url.slice(0, typed)}
            {phase === 'typing' && <span className="ml-px inline-block h-4 w-[2px] translate-y-0.5 bg-blue-400" style={{ animation: 'caret 1s steps(1) infinite' }} />}
          </div>
        </div>
        <div className="min-h-[250px] px-5 py-6 sm:px-7">
          {phase !== 'done' ? (
            <p className="flex items-center gap-3 pt-16 text-sm text-fog" aria-live="polite">
              <span className="relative flex h-3 w-3"><span className="absolute inset-0 rounded-full bg-blue-500" style={{ animation: phase === 'scanning' ? 'pulse-ring 1s ease-out infinite' : undefined }} /><span className="relative h-3 w-3 rounded-full bg-blue-500" /></span>
              {phase === 'typing' ? 'Waiting for a link…' : 'Taking the link apart…'}
            </p>
          ) : (
            <div key={idx}>
              <UrlAnatomy url={demo.url} features={demo.features} lookalike={demo.lookalike} />
              <div className="mt-6 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-navy-700 pt-4 animate-fade-up" style={{ animationDelay: '.8s' }}>
                <span className={`flex items-center gap-2 font-display text-2xl font-bold ${VERDICT_INK[demo.prediction]}`}>
                  <span className={`h-2.5 w-2.5 rounded-full ${VERDICT_DOT[demo.prediction]}`} />{demo.prediction === 'SAFE' ? 'Safe' : 'Phishing'}
                </span>
                <span className="font-display text-lg text-ice tabular-nums">{demo.risk}/100 risk</span>
                <p className="w-full text-sm text-slate-300">{demo.reason}</p>
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm" role="tablist" aria-label="Example links">
        <span className="text-fog">Try another:</span>
        {DEMOS.map((d, i) => (
          <button key={d.url} role="tab" aria-selected={i === idx} onClick={() => setIdx(i)}
            className={`rounded-full border px-3 py-1 font-mono text-xs transition ${i === idx ? 'border-blue-500 bg-blue-500/15 text-blue-200' : 'border-navy-600 text-fog hover:text-ice'}`}>
            {new URL(d.url).hostname}
          </button>
        ))}
      </div>
    </div>
  )
}

const CATCHES = [
  { lure: 'paypa1.com', trick: 'A digit swapped in for a letter', mark: [5, 6] },
  { lure: 'xn--pypal-4ve.com', trick: 'Looks like “pаypal.com” but the “а” is Cyrillic', mark: [0, 16] },
  { lure: '192.168.4.20/bank/login.php', trick: 'A raw IP address instead of a name', mark: [0, 12] },
  { lure: 'hdfcbank-kyc-update.in', trick: 'A real brand glued to scam words', mark: [8, 19] },
  { lure: 'bit.ly/3xYz12', trick: 'A shortener that hides where you will land', mark: [0, 6] },
  { lure: 'lrctc.co.in', trick: 'One letter off from irctc.co.in', mark: [0, 1] },
]

const STEPS = [
  { title: 'Paste a link or a whole message', text: 'From an SMS, WhatsApp, email or the address bar. The extension can do it for you while you browse.' },
  { title: 'We take it apart, without opening it', text: '32 characteristics are read from the text of the link. The site is never visited, so nothing can run.' },
  { title: 'A trained model scores it', text: 'A Random Forest trained on 440,000 labelled links, plus a check for fake brand names.' },
  { title: 'You see exactly why', text: 'Each part of the link is marked, with a chart of what pushed the score up or down.' },
]

export default function Landing() {
  const { user } = useAuth()
  return (
    <div className="min-h-screen overflow-x-hidden">
      <header className="mx-auto flex max-w-[1200px] items-center justify-between px-5 py-5 sm:px-8">
        <Logo />
        <nav className="flex items-center gap-1 sm:gap-2">
          <a href="#catches" className="btn-ghost hidden sm:inline-flex">What it catches</a>
          <a href="#how" className="btn-ghost hidden sm:inline-flex">How it works</a>
          {user ? <Link to="/dashboard" className="btn-primary">Open dashboard</Link> : (
            <>
              <Link to="/login" className="btn-ghost whitespace-nowrap px-3">Log in</Link>
              <Link to="/register" className="btn-primary whitespace-nowrap px-3 sm:px-4"><span className="sm:hidden">Sign up</span><span className="hidden sm:inline">Create account</span></Link>
            </>
          )}
        </nav>
      </header>

      <section className="mx-auto grid max-w-[1200px] items-center gap-12 px-5 pb-24 pt-10 sm:px-8 lg:grid-cols-[1fr_1.05fr] lg:pt-16">
        <div className="animate-fade-up">
          <h1 className="font-display text-[3.2rem] font-extrabold leading-[0.98] tracking-[-0.03em] text-ice sm:text-[4.6rem]">
            <span className="text-brand-gradient">Read the link<br />before it reads you.</span>
          </h1>
          <p className="mt-6 max-w-[46ch] text-lg leading-relaxed text-fog">
            PhishGuard takes any link apart, checks every piece with a trained model, and tells you in plain words
            whether to trust it and why.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={user ? '/scanner' : '/register'} className="btn-primary px-6 py-3 text-base"><ScanSearch className="h-5 w-5" /> Check a link</Link>
            <a href="#how" className="btn-secondary px-6 py-3 text-base">See how it works</a>
          </div>
          <p className="mt-6 flex items-center gap-2 text-sm text-fog"><Lock className="h-4 w-4" /> Links are never opened by our server.</p>
        </div>
        <div className="animate-fade-up" style={{ animationDelay: '.15s' }}><div className="animate-float"><HeroDemo /></div></div>
      </section>

      <section id="catches" className="border-y border-navy-700/70 bg-navy-900/40">
        <div className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8">
          <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
            <div>
              <h2 className="font-display text-4xl font-bold tracking-tight text-ice">Tricks it is trained to spot</h2>
              <p className="mt-4 max-w-[40ch] text-fog">Real patterns from phishing campaigns, including the ones aimed at Indian bank, UPI and railway customers.</p>
            </div>
            <ul className="divide-y divide-navy-700/80 border-y border-navy-700/80">
              {CATCHES.map((c) => (
                <li key={c.lure} className="grid gap-1 py-4 sm:grid-cols-[1fr_1.1fr] sm:items-center sm:gap-6">
                  <span className="font-mono text-[15px] text-slate-300">
                    {c.lure.slice(0, c.mark[0])}<mark className="rounded bg-red-500/20 px-0.5 text-red-200">{c.lure.slice(c.mark[0], c.mark[1])}</mark>{c.lure.slice(c.mark[1])}
                  </span>
                  <span className="text-sm text-fog">{c.trick}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section id="how" className="mx-auto max-w-[1200px] px-5 py-20 sm:px-8">
        <h2 className="font-display text-4xl font-bold tracking-tight text-ice">What happens when you check a link</h2>
        <ol className="mt-10 grid gap-8 md:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative border-t-2 border-navy-700 pt-5">
              <span className="absolute -top-[2px] left-0 h-[2px] w-12 bg-blue-500" aria-hidden />
              <span className="font-display text-sm font-semibold text-blue-400">Step {i + 1}</span>
              <h3 className="mt-2 font-display text-xl font-semibold text-ice">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-fog">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-[1200px] px-5 pb-24 sm:px-8">
        <div className="grid gap-5 md:grid-cols-3">
          <div className="card md:col-span-2">
            <MessageSquareWarning className="h-6 w-6 text-blue-400" />
            <h3 className="mt-4 font-display text-2xl font-bold text-ice">Got a strange SMS?</h3>
            <p className="mt-2 max-w-[52ch] text-fog">Paste the whole message. Pressure tactics like “account blocked” or “update KYC now” are highlighted, and every link inside is checked.</p>
            <p className="mt-5 rounded-xl bg-navy-950 p-4 font-mono text-sm leading-relaxed text-slate-300">
              <mark className="rounded bg-red-500/20 px-0.5 text-red-100">Dear Customer</mark>, your SBI account <mark className="rounded bg-red-500/20 px-0.5 text-red-100">will be blocked</mark> today.{' '}
              <mark className="rounded bg-red-500/20 px-0.5 text-red-100">Update your KYC</mark> at sbi-kyc-update.in
            </p>
          </div>
          <div className="card">
            <Puzzle className="h-6 w-6 text-blue-400" />
            <h3 className="mt-4 font-display text-2xl font-bold text-ice">Protection while you browse</h3>
            <p className="mt-2 text-fog">The Chrome extension checks pages as they open and puts a warning across any page that looks like phishing.</p>
          </div>
        </div>
        <div className="mt-16 flex flex-col items-start justify-between gap-6 border-t border-navy-700 pt-10 sm:flex-row sm:items-center">
          <p className="font-display text-3xl font-bold tracking-tight text-ice">Check your first link in under a minute.</p>
          <Link to={user ? '/scanner' : '/register'} className="btn-primary px-6 py-3 text-base">{user ? 'Scan a link' : 'Create a free account'}</Link>
        </div>
      </section>

      <footer className="border-t border-navy-700/70 py-8">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 text-sm text-fog sm:px-8">
          <Logo compact />
          <p>Results are estimates from a machine-learning model and never a guarantee that a site is safe.</p>
          <ThemePicker compact />
        </div>
      </footer>
    </div>
  )
}
