import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Cpu, Info, Lightbulb } from 'lucide-react'
import RiskGauge from './RiskGauge'
import UrlAnatomy from './UrlAnatomy'
import type { Scan } from '../api/types'
import { PREDICTION_STYLE, PredictionBadge, RiskText, fmtDate } from './ui'
import { ContributionChart, LookalikeAlert, ReportWrongButton } from './ScanExtras'

const FEATURE_LABELS: Record<string, string> = {
  url_length: 'URL length', domain_length: 'Domain length', path_length: 'Path length', query_length: 'Query length',
  num_dots: 'Dots', num_hyphens: 'Hyphens', num_underscores: 'Underscores', num_slashes: 'Slashes', num_digits: 'Digits',
  digit_ratio: 'Digit ratio', num_special_chars: 'Special characters', num_subdomains: 'Subdomains',
  num_params: 'Query parameters', has_at_symbol: '@ symbol', has_ip_address: 'IP address host', has_port: 'Explicit port',
  suspicious_keyword_count: 'Suspicious keywords', is_shortened: 'URL shortener', has_double_slash_in_path: '// in path',
  has_redirect_pattern: 'Redirect pattern', risky_tld: 'High-risk TLD', domain_has_digits: 'Digits in domain',
  domain_hyphens: 'Hyphens in domain', domain_entropy: 'Domain randomness (entropy)', url_entropy: 'URL entropy',
  longest_token: 'Longest word', has_hex_string: 'Long hex string', path_depth: 'Path depth',
  has_php_or_exe: 'Script/executable file', brand_in_subdomain: 'Brand outside official domain', tld_length: 'TLD length',
  domain_in_top_list: 'Popular domain (top-100k)',
}
const BOOL = new Set(['has_at_symbol', 'has_ip_address', 'has_port', 'is_shortened', 'has_double_slash_in_path',
  'has_redirect_pattern', 'risky_tld', 'domain_has_digits', 'has_hex_string', 'has_php_or_exe', 'brand_in_subdomain',
  'domain_in_top_list'])

export default function ScanResult({ scan, canReport = true }: { scan: Scan; canReport?: boolean }) {
  const s = PREDICTION_STYLE[scan.prediction]
  const ex = scan.explanation
  return (
    <div className="space-y-5 animate-fade-up" data-testid="scan-result">
      <section className="card overflow-hidden p-0" aria-label="Scan verdict">
        <div className="grid gap-0 lg:grid-cols-[280px_1fr]">
          <div className="flex flex-col items-center justify-center gap-3 border-b border-navy-700 px-6 py-7 lg:border-b-0 lg:border-r"
            style={{ background: `radial-gradient(260px 200px at 50% 40%, ${s.color}22, transparent 70%)` }}>
            <RiskGauge score={scan.risk_score} color={s.ink} label={s.label} />
            <PredictionBadge value={scan.prediction} />
          </div>
          <div className="min-w-0 space-y-5 p-6">
            <UrlAnatomy url={scan.url} features={scan.features} lookalike={ex.lookalike} delay={0.2} />
            <p className="max-w-[70ch] text-[15px] leading-relaxed text-slate-200">{ex.summary}</p>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-navy-700 pt-4 sm:grid-cols-4">
              <Metric label="Risk level" value={<RiskText value={scan.risk_level} />} />
              <Metric label="Model confidence" value={`${scan.confidence.toFixed(1)}%`} />
              <Metric label="Phishing probability" value={`${((ex.phishing_probability ?? scan.risk_score / 100) * 100).toFixed(1)}%`} />
              <Metric label="Checked" value={<span className="text-sm font-medium">{fmtDate(scan.created_at)}</span>} />
            </dl>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fog">
                <span className="flex items-center gap-1"><Cpu className="h-3.5 w-3.5" /> {scan.model_name}{ex.model_version ? ` (${ex.model_version})` : ''}</span>
                {ex.source && ex.source !== 'web' && <span>Checked by the {ex.source === 'extension' ? 'browser extension' : 'message scanner'}</span>}
              </p>
              {canReport && <ReportWrongButton key={scan.id} scan={scan} />}
            </div>
          </div>
        </div>
      </section>

      <LookalikeAlert look={ex.lookalike} />
      <ContributionChart ex={ex} />

      <div className="grid gap-5 md:grid-cols-2">
        <div className="card">
          <h3 className="mb-3 flex items-center gap-2 font-semibold text-red-300"><AlertTriangle className="h-4.5 w-4.5" /> Suspicious indicators</h3>
          {ex.suspicious_indicators.length ? (
            <ul className="space-y-2 text-sm text-slate-300">
              {ex.suspicious_indicators.map((t) => <li key={t} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-red-400" />{t}</li>)}
            </ul>
          ) : <p className="text-sm text-slate-500">No specific red flags found in the URL text.</p>}
        </div>
        <div className="card">
          <h3 className="mb-3 flex items-center gap-2 font-semibold text-emerald-300"><CheckCircle2 className="h-4.5 w-4.5" /> Positive security indicators</h3>
          {ex.positive_indicators.length ? (
            <ul className="space-y-2 text-sm text-slate-300">
              {ex.positive_indicators.map((t) => <li key={t} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />{t}</li>)}
            </ul>
          ) : <p className="text-sm text-slate-500">No positive indicators found.</p>}
        </div>
      </div>

      <div className="card">
        <h3 className="mb-3 flex items-center gap-2 font-semibold text-blue-300"><Lightbulb className="h-4.5 w-4.5" /> Recommendations</h3>
        <ul className="space-y-2 text-sm text-slate-300">
          {ex.recommendations.map((t) => <li key={t} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />{t}</li>)}
        </ul>
        <p className="mt-4 flex gap-2 rounded-xl bg-navy-900 p-3 text-xs text-slate-400">
          <Info className="h-4 w-4 shrink-0" /> {ex.disclaimer} "Model confidence" is how strongly the model leans
          towards its answer; "phishing probability" is the model's estimated chance the URL is malicious. Neither is a guarantee.
        </p>
      </div>

      <details className="card group">
        <summary className="cursor-pointer select-none font-semibold text-white">URL characteristics (extracted features)</summary>
        <div className="mt-4 grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(scan.features).map(([k, v]) => (
            <div key={k} className="flex justify-between border-b border-navy-700/50 py-1.5 text-sm">
              <span className="text-slate-400">{FEATURE_LABELS[k] ?? k}</span>
              <span className="font-mono tabular-nums text-slate-200">{BOOL.has(k) ? (v ? 'Yes' : 'No') : Number.isInteger(v) ? v : v.toFixed(2)}</span>
            </div>
          ))}
        </div>
      </details>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-fog">{label}</dt>
      <dd className="mt-0.5 font-display text-xl font-semibold tabular-nums text-ice">{value}</dd>
    </div>
  )
}
