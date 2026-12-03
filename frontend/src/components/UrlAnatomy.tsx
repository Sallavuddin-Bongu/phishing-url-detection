import type { CSSProperties } from 'react'
import type { Lookalike } from '../api/types'

/**
 * "Link anatomy": the URL split into its parts, each underlined in the colour of its risk,
 * with a short note under it. The signature element of the PhishGuard UI.
 */
type Tone = 'danger' | 'caution' | 'safe' | 'neutral'
interface Part { text: string; role: string; tone: Tone; note?: string }

const TONE: Record<Tone, { line: string; text: string; note: string }> = {
  danger: { line: 'bg-red-500', text: 'text-red-200', note: 'text-red-300' },
  caution: { line: 'bg-yellow-500', text: 'text-yellow-100', note: 'text-yellow-300' },
  safe: { line: 'bg-emerald-500', text: 'text-emerald-100', note: 'text-emerald-300' },
  neutral: { line: 'bg-navy-600', text: 'text-slate-300', note: 'text-fog' },
}
const CC_SLD = new Set(['co', 'com', 'ac', 'gov', 'org', 'net', 'edu', 'ne', 'or'])

export function splitUrl(url: string, f: Record<string, number> = {}, look?: Lookalike): Part[] {
  const m = url.match(/^([a-z][a-z0-9+.-]*:\/\/)?([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i)
  if (!m) return [{ text: url, role: 'URL', tone: 'neutral' }]
  const [, scheme = '', authority = '', path = '', query = '', frag = ''] = m
  const parts: Part[] = []
  if (scheme) {
    const https = scheme.toLowerCase().startsWith('https')
    parts.push({ text: scheme, role: 'protocol', tone: https ? 'neutral' : 'caution', note: https ? 'encrypted, not proof of safety' : 'not encrypted' })
  }
  let hostPort = authority
  const at = authority.lastIndexOf('@')
  if (at >= 0) {
    parts.push({ text: authority.slice(0, at + 1), role: 'hidden text', tone: 'danger', note: 'browser ignores everything before @' })
    hostPort = authority.slice(at + 1)
  }
  const [host, port] = hostPort.split(/:(?=\d+$)/)
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')
  if (isIp) {
    parts.push({ text: host, role: 'host', tone: 'danger', note: 'IP address instead of a name' })
  } else if (!host.includes('.')) {
    parts.push({ text: host, role: 'host', tone: 'neutral', note: 'this computer or local network' })
  } else {
    const labels = host.split('.')
    const n = labels.length > 2 && labels.at(-1)!.length === 2 && CC_SLD.has(labels.at(-2)!) ? 3 : 2
    const sub = labels.slice(0, -n).join('.')
    const name = labels.slice(-n, -n + 1)[0] ?? ''
    const tld = '.' + labels.slice(-n + 1).join('.')
    if (sub) {
      const deep = (f.num_subdomains ?? 0) >= 3
      const brand = !!f.brand_in_subdomain
      parts.push({ text: sub + '.', role: 'subdomain', tone: brand || deep ? 'danger' : 'neutral',
        note: brand ? 'brand name used as decoration' : deep ? 'unusually many levels' : undefined })
    }
    const lookNote = look?.is_lookalike ? (look.target_brand ? `imitates ${look.target_brand}` : 'look-alike characters') : undefined
    parts.push({ text: name, role: 'real domain', tone: lookNote ? 'danger' : f.domain_in_top_list ? 'safe' : (f.domain_hyphens ?? 0) >= 2 || f.domain_has_digits ? 'caution' : 'neutral',
      note: lookNote ?? (f.domain_in_top_list ? 'well-known site' : (f.domain_hyphens ?? 0) >= 2 ? 'many hyphens' : f.domain_has_digits ? 'digits in name' : 'who really owns the link') })
    parts.push({ text: tld, role: 'ending', tone: f.risky_tld ? 'caution' : 'neutral', note: f.risky_tld ? 'often abused ending' : undefined })
  }
  if (port) parts.push({ text: ':' + port, role: 'port', tone: 'caution', note: 'unusual port' })
  if (path && path !== '/') {
    const kw = (f.suspicious_keyword_count ?? 0) > 0
    parts.push({ text: path, role: 'path', tone: f.has_php_or_exe || kw ? 'caution' : 'neutral',
      note: f.has_php_or_exe ? 'runs a script or file' : kw ? 'login/verify style words' : undefined })
  } else if (path) parts.push({ text: path, role: 'path', tone: 'neutral' })
  if (query) parts.push({ text: query, role: 'query', tone: f.has_redirect_pattern ? 'danger' : 'neutral', note: f.has_redirect_pattern ? 'may redirect elsewhere' : undefined })
  if (frag) parts.push({ text: frag, role: 'fragment', tone: 'neutral' })
  return parts
}

export default function UrlAnatomy({ url, features, lookalike, animate = true, size = 'md', delay = 0 }:
  { url: string; features?: Record<string, number>; lookalike?: Lookalike; animate?: boolean; size?: 'md' | 'lg'; delay?: number }) {
  const parts = splitUrl(url, features, lookalike)
  const textSize = size === 'lg' ? 'text-xl sm:text-3xl' : 'text-base sm:text-lg'
  return (
    <div className="font-mono" aria-label={`Link anatomy of ${url}`}>
      <div className={`flex flex-wrap items-start gap-x-1.5 gap-y-3 ${textSize} leading-tight`}>
        {parts.map((p, i) => {
          const t = TONE[p.tone]
          const d = delay + i * 0.14
          const style = (extra = 0): CSSProperties | undefined => animate ? { animationDelay: `${d + extra}s` } : undefined
          return (
            <span key={i} className={`flex min-w-0 flex-col ${animate ? 'animate-pop' : ''}`} style={style()}>
              <span className={`break-all ${t.text}`}>{p.text}</span>
              <span className={`mt-1.5 h-[3px] origin-left rounded-full ${t.line}`}
                style={animate ? { animation: `draw .5s var(--ease-out-expo) ${d + 0.15}s both` } : undefined} />
              <span className="mt-1.5 max-w-[22ch] pr-3 font-sans text-[11px] leading-snug sm:text-xs">
                <span className="text-fog">{p.role}</span>
                {p.note && <span className={`block ${t.note}`}>{p.note}</span>}
              </span>
            </span>
          )
        })}
      </div>
    </div>
  )
}
