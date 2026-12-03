import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Scan, User } from '../api/types'

vi.mock('../api/services', () => ({
  authApi: { me: vi.fn(), login: vi.fn(), logout: vi.fn(), register: vi.fn(), verifyOtp: vi.fn(), resendOtp: vi.fn(), forgotPassword: vi.fn() },
  scanApi: { scan: vi.fn(), message: vi.fn(), history: vi.fn(), dashboard: vi.fn(), analytics: vi.fn(), detail: vi.fn(), remove: vi.fn(), clear: vi.fn() },
  feedbackApi: { submit: vi.fn(), mine: vi.fn() },
  keysApi: { list: vi.fn(), create: vi.fn(), revoke: vi.fn() },
  profileApi: {}, adminApi: {}, modelApi: {},
}))

import { authApi, feedbackApi, scanApi } from '../api/services'
import { AppRoutes } from '../App'
import { AuthProvider } from '../context/AuthContext'
import { ToastProvider } from '../context/ToastContext'
import { validateUrlInput } from '../pages/Scanner'

const user: User = {
  id: 1, full_name: 'Asha Rao', email: 'asha@example.com', phone: null, role: 'user', is_active: true, is_verified: true,
  pending_email: null, notify_security_alerts: true, notify_phishing_alerts: false, created_at: '2026-12-01T10:00:00', last_login_at: null,
}
const scan: Scan = {
  id: 7, url: 'http://paypal.com.secure-login.verify-account.tk/webscr', prediction: 'PHISHING', confidence: 93.1, risk_score: 93.1,
  risk_level: 'CRITICAL', model_name: 'Random Forest', features: { url_length: 50, has_ip_address: 0 }, created_at: '2026-12-03T05:00:00',
  explanation: { suspicious_indicators: ['Suspicious keywords identified: login, secure.'], positive_indicators: [], summary: 'The model estimates a 93% phishing probability.',
    recommendations: ['Do not open this link.'], disclaimer: 'Not a guarantee.', phishing_probability: 0.931 },
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider><AuthProvider><AppRoutes /></AuthProvider></ToastProvider>
    </MemoryRouter>,
  )
}
const loggedIn = () => { sessionStorage.setItem('pg_access', 'a'); sessionStorage.setItem('pg_refresh', 'r'); vi.mocked(authApi.me).mockResolvedValue(user) }

beforeEach(() => vi.clearAllMocks())

describe('URL validation (client side)', () => {
  it('accepts normal URLs and bare domains', () => {
    expect(validateUrlInput('https://www.google.com')).toBe('')
    expect(validateUrlInput('example.com/path?q=1')).toBe('')
  })
  it('rejects bad input', () => {
    expect(validateUrlInput('')).toMatch(/enter a URL/)
    expect(validateUrlInput('javascript:alert(1)')).toMatch(/http/)
    expect(validateUrlInput('ftp://x.com')).toMatch(/http/)
    expect(validateUrlInput('exa mple.com')).toMatch(/spaces/)
    expect(validateUrlInput('localhost')).toMatch(/domain/)
  })
})

describe('routing & auth', () => {
  it('redirects anonymous users from protected pages to login', async () => {
    renderAt('/dashboard')
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument()
  })

  it('logs in and lands on the dashboard', async () => {
    vi.mocked(authApi.login).mockResolvedValue({ access_token: 'a', refresh_token: 'r', token_type: 'bearer', user })
    vi.mocked(authApi.me).mockResolvedValue(user)
    vi.mocked(scanApi.dashboard).mockResolvedValue({ totals: { total: 3, safe: 1, suspicious: 1, phishing: 1 }, recent: [scan], daily: [], distribution: [], risk_levels: [] })
    renderAt('/login')
    const u = userEvent.setup()
    await u.type(await screen.findByLabelText('Email'), 'asha@example.com')
    await u.type(screen.getByLabelText('Password'), 'Str0ng!Pass')
    await u.click(screen.getByLabelText(/remember me/i))
    await u.click(screen.getByRole('button', { name: /log in/i }))
    expect(authApi.login).toHaveBeenCalledWith('asha@example.com', 'Str0ng!Pass', true)
    expect(await screen.findByText(/Hello, Asha/)).toBeInTheDocument()
    expect(localStorage.getItem('pg_refresh')).toBe('r') // remember me -> persistent storage
    expect(await screen.findByTitle(scan.url)).toBeInTheDocument() // URL shown with its real domain emphasised
  })

  it('shows the server error on bad credentials', async () => {
    vi.mocked(authApi.login).mockRejectedValue(Object.assign(new Error('x'), { isAxiosError: true, response: { status: 401, data: { detail: 'Invalid email or password.' } } }))
    renderAt('/login')
    const u = userEvent.setup()
    await u.type(await screen.findByLabelText('Email'), 'a@b.co')
    await u.type(screen.getByLabelText('Password'), 'nope')
    await u.click(screen.getByRole('button', { name: /log in/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password.')
  })

  it('register validates password match before calling the API', async () => {
    renderAt('/register')
    const u = userEvent.setup()
    await u.type(await screen.findByLabelText('Full name'), 'Asha Rao')
    await u.type(screen.getByLabelText('Email'), 'asha@example.com')
    await u.type(screen.getByLabelText('Password'), 'Str0ng!Pass')
    await u.type(screen.getByLabelText('Confirm password'), 'Different!1')
    await u.click(screen.getByRole('button', { name: /create account/i }))
    expect(authApi.register).not.toHaveBeenCalled()
    expect(screen.getAllByText(/do not match/i).length).toBeGreaterThan(0)
  })

  it('non-admin users cannot open admin pages', async () => {
    loggedIn()
    vi.mocked(scanApi.dashboard).mockResolvedValue({ totals: { total: 0, safe: 0, suspicious: 0, phishing: 0 }, recent: [], daily: [], distribution: [], risk_levels: [] })
    renderAt('/admin/users')
    expect(await screen.findByText(/Hello, Asha/)).toBeInTheDocument()
    expect(screen.queryByText('User Management')).not.toBeInTheDocument()
  })

  it('unknown routes show the 404 page', () => {
    renderAt('/does-not-exist')
    expect(screen.getByText('404')).toBeInTheDocument()
  })
})

describe('URL scanner', () => {
  it('sends the URL to the backend and renders the model result', async () => {
    loggedIn()
    vi.mocked(scanApi.scan).mockResolvedValue(scan)
    renderAt('/scanner')
    const u = userEvent.setup()
    await u.type(await screen.findByLabelText('Website URL'), scan.url)
    await u.click(screen.getByRole('button', { name: /check url/i }))
    await waitFor(() => expect(scanApi.scan).toHaveBeenCalledWith(scan.url))
    const result = await screen.findByTestId('scan-result')
    expect(result).toHaveTextContent('CRITICAL')
    expect(result).toHaveTextContent('93.1%')
    expect(result).toHaveTextContent('Suspicious keywords identified')
  })

  it('blocks invalid URLs without calling the API', async () => {
    loggedIn()
    renderAt('/scanner')
    const u = userEvent.setup()
    await u.type(await screen.findByLabelText('Website URL'), 'javascript:alert(1)')
    await u.click(screen.getByRole('button', { name: /check url/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/http/)
    expect(scanApi.scan).not.toHaveBeenCalled()
  })
})

describe('v2 features', () => {
  const lookScan: Scan = {
    ...scan, id: 9, url: 'https://paypa1.com/signin',
    explanation: {
      ...scan.explanation, model_probability: 0.93,
      lookalike: { is_lookalike: true, target_brand: 'paypal', official_domain: 'paypal.com', technique: 'character substitution', matched_part: 'paypa1' },
      contributions: { method: 'SHAP TreeExplainer', unit: 'probability', base_value: 0.5,
        items: [{ feature: 'domain_in_top_list', label: 'Popular domain (top-100k)', value: 0, contribution: 0.14 },
                { feature: 'tld_length', label: 'TLD length', value: 3, contribution: -0.03 }] },
    },
  }

  it('shows the look-alike alert and SHAP explanation, and reports a wrong result with the right label', async () => {
    loggedIn()
    vi.mocked(scanApi.scan).mockResolvedValue(lookScan)
    vi.mocked(feedbackApi.submit).mockResolvedValue({} as never)
    renderAt('/scanner')
    const u = userEvent.setup()
    await u.type(await screen.findByLabelText('Website URL'), lookScan.url)
    await u.click(screen.getByRole('button', { name: /check url/i }))
    expect(await screen.findByText('Look-alike domain detected')).toBeInTheDocument()
    expect(screen.getByText('paypal.com')).toBeInTheDocument()
    expect(screen.getByText('Why the model decided this')).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: /report wrong result/i }))
    await u.type(screen.getByLabelText(/comment/i), 'my bank')
    await u.click(screen.getByRole('button', { name: /send report/i }))
    expect(feedbackApi.submit).toHaveBeenCalledWith(9, 'SAFE', 'my bank') // model said PHISHING -> user says SAFE
    expect(await screen.findByRole('button', { name: /reported/i })).toBeDisabled()
  })

  it('analyses a pasted message and highlights scam phrases', async () => {
    loggedIn()
    vi.mocked(scanApi.message).mockResolvedValue({
      verdict: 'DANGEROUS', risk_score: 96, summary: 'The wording looks scam (83/100). 1 link(s) found, 1 flagged.',
      text_analysis: { label: 'SCAM', risk_score: 83, model_probability: 0.74, rule_score: 1, model_name: 'TF-IDF',
        red_flags: [{ category: 'Urgency / pressure', phrases: ['immediately'] }] },
      urls: [lookScan], skipped_urls: [], disclaimer: 'Automated estimate.',
    })
    renderAt('/scanner')
    const u = userEvent.setup()
    await u.click(await screen.findByRole('tab', { name: /email/i }))
    await u.type(screen.getByLabelText(/paste the suspicious/i), 'Pay immediately at paypa1.com')
    await u.click(screen.getByRole('button', { name: /analyse message/i }))
    expect(scanApi.message).toHaveBeenCalledWith('Pay immediately at paypa1.com')
    const res = await screen.findByTestId('message-result')
    expect(res).toHaveTextContent('DANGEROUS · 96/100')
    expect(res).toHaveTextContent('Urgency / pressure')
    expect(res.querySelector('mark')?.textContent).toBe('immediately')
    expect(res).toHaveTextContent('imitates paypal')
  })
})
