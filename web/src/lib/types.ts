export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type?: string;
}

export interface Me {
  id: string;
  email: string;
  full_name: string;
  roles: string[];
  permissions: string[];
}

export interface Attachment {
  id: string;
  kind: string;
  mime_type: string | null;
  original_name: string | null;
  size_bytes: number;
  is_quarantined: boolean;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_type: string;
  content_text: string | null;
  content_type: string;
  created_at: string;
  attachments: Attachment[];
}

export interface Conversation {
  id: string;
  branch_id: string;
  employee_id: string;
  status: string;
  ai_enabled: boolean;
  taken_over_by: string | null;
  subject: string | null;
  last_message_at: string | null;
  created_at: string;
  employee_name?: string | null;
  employee_phone?: string | null;
  branch_name?: string | null;
  branch_code?: string | null;
  topic_summary?: string | null;
  message_count?: number;
}

export interface ConversationDetail extends Conversation {
  messages: Message[];
}

export interface Ticket {
  id: string;
  public_code: string;
  branch_id: string;
  employee_id: string;
  conversation_id: string | null;
  category: string;
  priority: string;
  status: string;
  title: string;
  description: string | null;
  assigned_to: string | null;
  created_at: string;
  updated_at?: string | null;
  resolved_at?: string | null;
  closed_at?: string | null;
  employee_name?: string | null;
  employee_phone?: string | null;
  branch_name?: string | null;
  branch_code?: string | null;
  assigned_to_name?: string | null;
}

export interface TicketEvent {
  id: string;
  actor_type: string;
  actor_name: string | null;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  comment: string | null;
  visibility: string;
  created_at: string;
}

export interface TicketDetail extends Ticket {
  ai_diagnosis: string | null;
  events: TicketEvent[];
}

export interface CountItem {
  key: string;
  count: number;
}

export interface DailyPoint {
  date: string;
  conversations: number;
  tickets: number;
}

export interface HourPoint {
  hour: number;
  count: number;
}

export interface BranchStat {
  branch_id: string;
  name: string;
  code: string | null;
  conversations: number;
}

export interface StatsOverview {
  generated_at: string;
  conversations_total: number;
  conversations_open: number;
  conversations_today: number;
  people_today: number;
  ai_enabled: number;
  operator_mode: number;
  tickets_total: number;
  tickets_open: number;
  tickets_in_progress: number;
  tickets_resolved_today: number;
  tickets_critical_open: number;
  avg_resolution_minutes: number | null;
  tickets_by_status: CountItem[];
  tickets_by_category: CountItem[];
  tickets_by_priority: CountItem[];
  daily: DailyPoint[];
  hourly: HourPoint[];
  top_branches: BranchStat[];
}

export interface AiProviderStatus {
  id: string;
  name: string;
  role: string;
  configured: boolean;
  status: "active" | "rate_limited" | "standby" | "error";
  standby_note: string | null;
  models: string[];
  today_requests: number;
  today_errors: number;
  today_tokens: number;
  today_input_tokens: number;
  today_output_tokens: number;
  total_tokens: number;
  avg_latency_ms: number;
  last_ok_at: string | null;
  last_error_at: string | null;
  last_error: string | null;
  // Real limit ma'lumotlari
  limit_kind: "tokens" | "neurons" | "requests" | "none";
  limit_scope: string;
  daily_limit: number; // 0 = noma'lum
  limit_source: string;
  limit_note: string | null;
  usage_today: number;
  usage_unit: string;
  remaining_est: number | null;
  est_remaining_requests: number | null;
}

export interface AiIncident {
  id: string;
  created_at: string;
  provider: string;
  model: string;
  capability: string;
  reason: string;
  raw_error: string;
}

export interface GeminiLimitDay {
  date: string;
  requests: number;
  peak_rpm: number;
  peak_tpm: number;
}

export interface GeminiLimitModel {
  model: string;
  label: string;
  category: string;
  rpm_limit: number;
  tpm_limit: number;
  rpd_limit: number;
  rpm_peak: number;
  tpm_peak: number;
  rpd_peak: number;
  requests_window: number;
  input_tokens_window: number;
  used_by_bot: boolean;
  daily: GeminiLimitDay[];
}

export interface GeminiLimitsResponse {
  window_days: number;
  window_start: string;
  window_end: string;
  timezone: string;
  now_pt?: string;
  models: GeminiLimitModel[];
  note: string;
}

export interface AiActivityEvent {
  id: string;
  created_at: string;
  provider: string;
  model: string;
  capability: string;
  status: string;
  latency_ms: number;
}

export interface AiStatusResponse {
  bot: {
    status: "active" | "degraded" | "idle";
    last_activity_at: string | null;
    total_requests_today: number;
    error_count_today: number;
    active_ai_count: number;
    configured_ai_count: number;
    playbook_rules_count: number;
  };
  providers: AiProviderStatus[];
  recent_activity?: AiActivityEvent[];
  incidents: AiIncident[];
}

