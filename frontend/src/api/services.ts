import { api } from './client'
import type {
  AdminDashboard, AdminLog, AdminUser, Analytics, ApiKey, Feedback, MessageResult, ModelVersion, Page, Scan,
  TokenResponse, TrainingStatus, User, UserDashboard,
} from './types'

type Msg = { message: string }
const data = <T>(p: Promise<{ data: T }>) => p.then((r) => r.data)
const clean = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && v !== null))

export const authApi = {
  register: (body: { full_name: string; email: string; phone?: string; password: string; confirm_password: string }) =>
    data<Msg>(api.post('/api/auth/register', body)),
  verifyOtp: (email: string, code: string) => data<Msg>(api.post('/api/auth/verify-otp', { email, code })),
  resendOtp: (email: string, purpose: 'register' | 'reset') =>
    data<Msg>(api.post('/api/auth/resend-otp', { email, purpose })),
  login: (email: string, password: string, remember_me: boolean) =>
    data<TokenResponse>(api.post('/api/auth/login', { email, password, remember_me })),
  logout: (refresh_token: string) => data<Msg>(api.post('/api/auth/logout', { refresh_token })),
  me: () => data<User>(api.get('/api/auth/me')),
  forgotPassword: (email: string) => data<Msg>(api.post('/api/auth/forgot-password', { email })),
  verifyResetOtp: (email: string, code: string) =>
    data<{ reset_token: string; message: string }>(api.post('/api/auth/verify-reset-otp', { email, code })),
  resetPassword: (reset_token: string, password: string, confirm_password: string) =>
    data<Msg>(api.post('/api/auth/reset-password', { reset_token, password, confirm_password })),
}

export const profileApi = {
  get: () => data<User>(api.get('/api/profile')),
  update: (full_name: string, phone: string) => data<User>(api.put('/api/profile', { full_name, phone: phone || null })),
  requestEmailChange: (new_email: string, current_password: string) =>
    data<Msg>(api.post('/api/profile/email', { new_email, current_password })),
  confirmEmailChange: (code: string) => data<User>(api.post('/api/profile/email/verify', { code })),
  changePassword: (current_password: string, password: string, confirm_password: string) =>
    data<Msg>(api.post('/api/profile/password', { current_password, password, confirm_password })),
  notifications: (notify_security_alerts: boolean, notify_phishing_alerts: boolean) =>
    data<User>(api.put('/api/profile/notifications', { notify_security_alerts, notify_phishing_alerts })),
}

export interface ScanFilters {
  search?: string
  prediction?: string
  risk_level?: string
  date_from?: string
  date_to?: string
  sort?: string
  order?: string
  page?: number
  page_size?: number
  user_email?: string
}

export const scanApi = {
  scan: (url: string) => data<Scan>(api.post('/api/scan', { url })),
  message: (text: string) => data<MessageResult>(api.post('/api/scan/message', { text }, { timeout: 60000 })),
  history: (f: ScanFilters) => data<Page<Scan>>(api.get('/api/history', { params: clean({ ...f }) })),
  detail: (id: number) => data<Scan>(api.get(`/api/history/${id}`)),
  remove: (id: number) => data<Msg>(api.delete(`/api/history/${id}`)),
  clear: () => data<Msg>(api.delete('/api/history')),
  dashboard: () => data<UserDashboard>(api.get('/api/dashboard')),
  analytics: (date_from?: string, date_to?: string) =>
    data<Analytics>(api.get('/api/analytics', { params: clean({ date_from, date_to }) })),
}

export const adminApi = {
  dashboard: () => data<AdminDashboard>(api.get('/api/admin/dashboard')),
  analytics: (date_from?: string, date_to?: string) =>
    data<Analytics>(api.get('/api/admin/analytics', { params: clean({ date_from, date_to }) })),
  users: (p: { search?: string; role?: string; status?: string; page?: number }) =>
    data<Page<AdminUser>>(api.get('/api/admin/users', { params: clean(p) })),
  user: (id: number) =>
    data<{ user: User; totals: Record<string, number>; recent_scans: Scan[] }>(api.get(`/api/admin/users/${id}`)),
  updateUser: (id: number, body: { is_active?: boolean; role?: string }) =>
    data<User>(api.patch(`/api/admin/users/${id}`, body)),
  deleteUser: (id: number, confirm_email: string) =>
    data<Msg>(api.delete(`/api/admin/users/${id}`, { params: { confirm_email } })),
  scans: (f: ScanFilters) => data<Page<Scan>>(api.get('/api/admin/scans', { params: clean({ ...f }) })),
  logs: (page = 1) => data<Page<AdminLog>>(api.get('/api/admin/logs', { params: { page } })),
}

export const feedbackApi = {
  submit: (scan_id: number, correct_label: 'SAFE' | 'PHISHING', comment: string) =>
    data<Feedback>(api.post('/api/feedback', { scan_id, correct_label, comment })),
  mine: () => data<Feedback[]>(api.get('/api/feedback/mine')),
}

export const keysApi = {
  list: () => data<ApiKey[]>(api.get('/api/keys')),
  create: (name: string) => data<ApiKey & { key: string; message: string }>(api.post('/api/keys', { name })),
  revoke: (id: number) => data<Msg>(api.delete(`/api/keys/${id}`)),
}

export const modelApi = {
  feedback: (status: string, page = 1) =>
    data<Page<Feedback> & { counts: Record<string, number> }>(api.get('/api/admin/feedback', { params: clean({ status, page }) })),
  review: (id: number, status: 'accepted' | 'rejected' | 'pending') =>
    data<Feedback>(api.patch(`/api/admin/feedback/${id}`, { status })),
  models: () => data<{ versions: ModelVersion[]; training: TrainingStatus; dataset_available: boolean; accepted_feedback_unused: number }>(api.get('/api/admin/models')),
  retrain: (sample: number) => data<{ message: string }>(api.post('/api/admin/models/retrain', { sample })),
  status: () => data<TrainingStatus>(api.get('/api/admin/models/status')),
  activate: (id: number) => data<Msg>(api.post(`/api/admin/models/${id}/activate`)),
}
