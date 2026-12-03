import { useState } from 'react'
import { Check } from 'lucide-react'

export const THEMES = [
  { id: 'aurora', name: 'Aurora', note: 'Violet and pink', bg: '#0a0714', a: '#8b5cf6', b: '#e052c8' },
  { id: 'ocean', name: 'Ocean', note: 'Navy and blue', bg: '#060b18', a: '#4c8dff', b: '#38bdf8' },
  { id: 'cyber', name: 'Cyber', note: 'Teal and cyan', bg: '#03100f', a: '#06b6d4', b: '#6366f1' },
  { id: 'graphite', name: 'Graphite', note: 'Black and sky', bg: '#09090b', a: '#38bdf8', b: '#818cf8' },
] as const
export type ThemeId = (typeof THEMES)[number]['id']
const KEY = 'pg_theme'

// eslint-disable-next-line react-refresh/only-export-components
export function savedTheme(): ThemeId {
  try {
    const t = localStorage.getItem(KEY)
    if (THEMES.some((x) => x.id === t)) return t as ThemeId
  } catch { /* storage unavailable */ }
  return 'aurora'
}
// eslint-disable-next-line react-refresh/only-export-components
export function applyTheme(id: ThemeId) {
  document.documentElement.dataset.theme = id
  try { localStorage.setItem(KEY, id) } catch { /* ignore */ }
}

export default function ThemePicker({ compact = false }: { compact?: boolean }) {
  const [theme, setTheme] = useState<ThemeId>(savedTheme)
  const pick = (id: ThemeId) => { applyTheme(id); setTheme(id) }
  if (compact) return (
    <div className="flex items-center gap-2" role="radiogroup" aria-label="Colour theme">
      {THEMES.map((t) => (
        <button key={t.id} role="radio" aria-checked={theme === t.id} aria-label={`${t.name} theme`} title={t.name} onClick={() => pick(t.id)}
          className={`h-6 w-6 rounded-full transition duration-200 hover:scale-110 ${theme === t.id ? 'ring-2 ring-white ring-offset-2 ring-offset-navy-950' : ''}`}
          style={{ backgroundImage: `linear-gradient(135deg, ${t.a}, ${t.b})` }} />
      ))}
    </div>
  )
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="radiogroup" aria-label="Colour theme">
      {THEMES.map((t) => (
        <button key={t.id} role="radio" aria-checked={theme === t.id} onClick={() => pick(t.id)}
          className={`group relative overflow-hidden rounded-2xl border p-3 text-left transition duration-200 hover:-translate-y-0.5 ${theme === t.id ? 'border-blue-500' : 'border-navy-600 hover:border-blue-500/50'}`}
          style={{ background: t.bg }}>
          <span className="block h-14 rounded-xl" style={{ backgroundImage: `linear-gradient(135deg, ${t.a}, ${t.b})` }} />
          <span className="mt-3 flex items-center justify-between">
            <span><span className="block text-sm font-semibold text-white">{t.name}</span><span className="block text-xs text-white/60">{t.note}</span></span>
            {theme === t.id && <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-black animate-pop"><Check className="h-4 w-4" /></span>}
          </span>
        </button>
      ))}
    </div>
  )
}
