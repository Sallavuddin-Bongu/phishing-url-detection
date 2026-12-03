import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { setLogoutHandler, tokens } from '../api/client'
import { authApi } from '../api/services'
import type { User } from '../api/types'

interface AuthState {
  user: User | null
  loading: boolean
  login: (email: string, password: string, remember: boolean) => Promise<User>
  logout: () => Promise<void>
  setUser: (u: User) => void
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  const refreshUser = useCallback(async () => {
    if (!tokens.refresh) { setUser(null); return }
    try { setUser(await authApi.me()) } catch { setUser(null) }
  }, [])

  useEffect(() => {
    setLogoutHandler(() => setUser(null))
    refreshUser().finally(() => setLoading(false))
  }, [refreshUser])

  const login = async (email: string, password: string, remember: boolean) => {
    const res = await authApi.login(email, password, remember)
    tokens.set(res.access_token, res.refresh_token, remember)
    setUser(res.user)
    return res.user
  }

  const logout = async () => {
    const rt = tokens.refresh
    tokens.clear()
    setUser(null)
    if (rt) await authApi.logout(rt).catch(() => undefined)
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, setUser, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
