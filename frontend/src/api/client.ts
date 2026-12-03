import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios'

/**
 * Token storage:
 *  - "Remember me"  -> localStorage   (survives browser restarts, refresh token valid 30 days)
 *  - otherwise      -> sessionStorage (cleared when the browser/tab closes)
 */
const ACCESS = 'pg_access'
const REFRESH = 'pg_refresh'

function store(): Storage {
  return localStorage.getItem(REFRESH) ? localStorage : sessionStorage
}

export const tokens = {
  get access() { return store().getItem(ACCESS) },
  get refresh() { return store().getItem(REFRESH) },
  set(access: string, refresh: string, remember?: boolean) {
    const target = remember === undefined ? store() : remember ? localStorage : sessionStorage
    this.clear()
    target.setItem(ACCESS, access)
    target.setItem(REFRESH, refresh)
  },
  clear() {
    for (const s of [localStorage, sessionStorage]) { s.removeItem(ACCESS); s.removeItem(REFRESH) }
  },
}

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '',
  timeout: 20000,
  headers: { 'Content-Type': 'application/json' },
})

api.interceptors.request.use((config) => {
  const t = tokens.access
  if (t) config.headers.Authorization = `Bearer ${t}`
  return config
})

let refreshing: Promise<string | null> | null = null
let onLogout: () => void = () => {}
export const setLogoutHandler = (fn: () => void) => { onLogout = fn }

async function refreshAccessToken(): Promise<string | null> {
  const rt = tokens.refresh
  if (!rt) return null
  try {
    const { data } = await axios.post(`${api.defaults.baseURL}/api/auth/refresh`, { refresh_token: rt })
    tokens.set(data.access_token, data.refresh_token)
    return data.access_token
  } catch {
    return null
  }
}

// On 401: refresh the access token once (shared between parallel requests), then retry.
api.interceptors.response.use(undefined, async (error: AxiosError) => {
  const original = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined
  const isAuthCall = original?.url?.includes('/api/auth/')
  if (error.response?.status === 401 && original && !original._retry && !isAuthCall) {
    original._retry = true
    refreshing ??= refreshAccessToken().finally(() => { refreshing = null })
    const newToken = await refreshing
    if (newToken) {
      original.headers.Authorization = `Bearer ${newToken}`
      return api(original)
    }
    tokens.clear()
    onLogout()
  }
  return Promise.reject(error)
})

export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (axios.isAxiosError(err)) {
    if (!err.response) return 'Cannot reach the server. Is the backend running?'
    const d = (err.response.data as { detail?: unknown })?.detail
    if (typeof d === 'string') return d
    if (Array.isArray(d) && d[0]?.msg) return String(d[0].msg)
    if (err.response.status === 429) return 'Too many requests. Please wait a moment.'
  }
  return fallback
}
