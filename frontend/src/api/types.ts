export type Role = 'user' | 'admin'
export type Prediction = 'SAFE' | 'SUSPICIOUS' | 'PHISHING'
export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'

export interface User {
  id: number
  full_name: string
  email: string
  phone: string | null
  role: Role
  is_active: boolean
  is_verified: boolean
  pending_email: string | null
  notify_security_alerts: boolean
  notify_phishing_alerts: boolean
  created_at: string
  last_login_at: string | null
}

export interface TokenResponse {
  access_token: string
  refresh_token: string
  token_type: string
  user: User
}

export interface Lookalike {
  is_lookalike: boolean
  target_brand?: string | null
  official_domain?: string | null
  technique?: string
  similarity?: number
  matched_part?: string
  unicode_host?: string | null
}

export interface Contribution { feature: string; label: string; value: number; contribution: number }

export interface Explanation {
  suspicious_indicators: string[]
  positive_indicators: string[]
  summary: string
  recommendations: string[]
  disclaimer: string
  phishing_probability?: number
  model_probability?: number
  rule_adjustment?: string | null
  lookalike?: Lookalike
  contributions?: { method: string; unit?: string; base_value?: number; items: Contribution[] }
  source?: 'web' | 'message' | 'extension'
  model_version?: string | null
}

export interface Scan {
  id: number
  url: string
  prediction: Prediction
  confidence: number
  risk_score: number
  risk_level: RiskLevel
  model_name: string
  features: Record<string, number>
  explanation: Explanation
  created_at: string
  user_email?: string | null
}

export interface Page<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

export interface Counts { total: number; safe: number; suspicious: number; phishing: number }
export interface NameValue { name: string; value: number }
export interface DailyPoint extends Counts { date: string }

export interface ModelPerf {
  model: string
  accuracy: number
  precision: number
  recall: number
  f1: number
  roc_auc: number
}

export interface Analytics {
  date_from: string
  date_to: string
  totals: Counts & { avg_risk_score: number }
  distribution: NameValue[]
  risk_levels: NameValue[]
  daily: DailyPoint[]
  weekly: (Counts & { week: string })[]
  monthly: (Counts & { month: string })[]
  model_performance: ModelPerf[]
  selected_model: string | null
  model_trained_at: string | null
  feature_importances: { feature: string; importance: number }[]
}

export interface UserDashboard {
  totals: Counts
  recent: Scan[]
  daily: DailyPoint[]
  distribution: NameValue[]
  risk_levels: NameValue[]
}

export interface AdminDashboard {
  total_users: number
  active_users: number
  verified_users: number
  admins: number
  new_users_7d: number
  scans_7d: number
  totals: Counts
  distribution: NameValue[]
  daily: DailyPoint[]
  recent_phishing: Scan[]
}

export interface AdminUser extends User { scan_count: number }

export interface AdminLog {
  id: number
  admin_email: string
  action: string
  target: string
  details: string
  created_at: string
}

export interface RedFlag { category: string; phrases: string[] }

export interface MessageResult {
  verdict: 'DANGEROUS' | 'SUSPICIOUS' | 'LIKELY SAFE'
  risk_score: number
  summary: string
  text_analysis: {
    label: 'SCAM' | 'SUSPICIOUS' | 'LIKELY SAFE'
    risk_score: number
    model_probability: number | null
    rule_score: number
    red_flags: RedFlag[]
    model_name: string | null
  }
  urls: Scan[]
  skipped_urls: { url: string; reason: string }[]
  disclaimer: string
}

export interface Feedback {
  id: number
  scan_id: number | null
  url: string
  predicted: string
  correct_label: 'SAFE' | 'PHISHING'
  comment: string
  status: 'pending' | 'accepted' | 'rejected'
  reviewed_at: string | null
  used_in_version: string | null
  created_at: string
  user_email?: string
}

export interface ModelVersion {
  id: number
  version: string
  model_name: string
  is_active: boolean
  rows_used: number
  feedback_used: number
  trained_by: string
  notes: string
  created_at: string
  metrics: { accuracy: number; precision: number; recall: number; f1: number; roc_auc: number }
}

export interface TrainingStatus {
  running: boolean
  log: string[]
  started_at: string | null
  finished_at: string | null
  error: string | null
  version: string | null
  started_by: string | null
}

export interface ApiKey { id: number; name: string; prefix: string; revoked: boolean; last_used_at: string | null; created_at: string }
