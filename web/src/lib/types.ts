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
