import { useEffect, useState } from 'react'

/** Semicircle gauge: green → amber → red. The needle swings to the score when the result appears. */
export default function RiskGauge({ score, color, label }: { score: number; color: string; label: string }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce) { setShown(score); return }
    let raf = 0
    const start = performance.now()
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 1100)
      const eased = 1 - Math.pow(1 - p, 4)
      setShown(score * eased)
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [score])

  const R = 80, cx = 100, cy = 96
  const arc = (from: number, to: number) => {
    const a = (v: number) => Math.PI * (1 - v / 100)
    const p = (v: number) => [cx + R * Math.cos(a(v)), cy - R * Math.sin(a(v))]
    const [x1, y1] = p(from), [x2, y2] = p(to)
    return `M ${x1} ${y1} A ${R} ${R} 0 0 1 ${x2} ${y2}`
  }
  const angle = -90 + (shown / 100) * 180
  return (
    <figure className="flex flex-col items-center" aria-label={`Risk ${Math.round(score)} out of 100, ${label}`}>
      <svg viewBox="0 0 200 112" className="w-56 max-w-full" role="img" aria-hidden>
        <path d={arc(0, 100)} style={{ stroke: 'var(--color-navy-700)' }} strokeWidth="16" fill="none" strokeLinecap="round" />
        <path d={arc(0, 39)} stroke="#059669" strokeWidth="16" fill="none" strokeLinecap="round" />
        <path d={arc(41, 69)} stroke="#ca8a04" strokeWidth="16" fill="none" />
        <path d={arc(71, 100)} stroke="#dc2626" strokeWidth="16" fill="none" strokeLinecap="round" />
        <g transform={`rotate(${angle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy} x2={cx} y2={cy - R + 4} style={{ stroke: 'var(--color-ice)' }} strokeWidth="3" strokeLinecap="round" />
        </g>
        <circle cx={cx} cy={cy} r="7" style={{ fill: 'var(--color-ice)' }} />
        <circle cx={cx} cy={cy} r="3" fill={color} />
      </svg>
      <figcaption className="-mt-1 text-center">
        <span className="font-display text-5xl font-bold tabular-nums text-ice">{Math.round(shown)}</span>
        <span className="text-sm text-fog"> / 100 risk</span>
        <span className="mt-1 block font-display text-2xl font-bold tracking-tight" style={{ color }}>{label}</span>
      </figcaption>
    </figure>
  )
}
