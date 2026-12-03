import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'

type Kind = 'success' | 'error' | 'info'
interface Toast { id: number; kind: Kind; text: string }
interface ToastApi { success: (t: string) => void; error: (t: string) => void; info: (t: string) => void }

const ToastContext = createContext<ToastApi | null>(null)
let nextId = 1

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id))
  const push = useCallback((kind: Kind, text: string) => {
    const id = nextId++
    setToasts((t) => [...t.slice(-3), { id, kind, text }])
    setTimeout(() => dismiss(id), kind === 'error' ? 6000 : 4000)
  }, [])
  const [api] = useState<ToastApi>(() => ({
    success: (t) => push('success', t), error: (t) => push('error', t), info: (t) => push('info', t),
  }))
  const styles: Record<Kind, string> = {
    success: 'text-emerald-400', error: 'text-red-400', info: 'text-blue-400',
  }
  const Icon = { success: CheckCircle2, error: AlertTriangle, info: Info }
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="fixed right-4 top-4 z-[100] flex w-[min(92vw,380px)] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => {
          const I = Icon[t.kind]
          return (
            <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'}
              className="toast-in relative flex items-start gap-3 overflow-hidden rounded-2xl border border-navy-600 bg-navy-900/95 px-4 py-3.5 text-sm text-ice shadow-2xl shadow-black/50 backdrop-blur-xl">
              <I className={`mt-0.5 h-[18px] w-[18px] shrink-0 ${styles[t.kind]}`} />
              <p className="flex-1">{t.text}</p>
              <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-fog hover:text-ice">
                <X className="h-4 w-4" />
              </button>
              <span aria-hidden className={`absolute bottom-0 left-0 h-[2px] w-full origin-left bg-current ${styles[t.kind]}`}
                style={{ animation: `drain ${t.kind === 'error' ? 6 : 4}s linear both` }} />
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
