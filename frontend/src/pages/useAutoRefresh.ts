import { useEffect } from 'react'

/** Re-fetch when the tab regains focus and every `ms` milliseconds, so charts follow new scans. */
export function useAutoRefresh(fn: () => unknown, ms = 30000) {
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === 'visible') fn() }
    document.addEventListener('visibilitychange', onFocus)
    const id = setInterval(onFocus, ms)
    return () => { document.removeEventListener('visibilitychange', onFocus); clearInterval(id) }
  }, [fn, ms])
}
