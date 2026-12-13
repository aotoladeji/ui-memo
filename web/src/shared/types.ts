export type Role = 'super_admin' | 'admin' | 'org_account' | 'unit_head' | 'principal_officer' | 'staff';
export type OrgScopeType = 'faculty' | 'department' | 'unit';
export type Classification = 'standard' | 'executive' | 'confidential';

export type ManagedDocumentKind = 'word' | 'sheet';
export type DocumentSendMode = 'read_only' | 'editable';

export interface ManagedDocumentSummary {
  id: number;
  title: string;
  kind: ManagedDocumentKind;
  content?: string;
  status: 'draft' | 'sent';
  send_mode: DocumentSendMode | null;
  sent_at: string | null;
  version: number;
  owner_id: number;
  owner_name: string | null;
  original_name?: string | null;
  mime?: string | null;
  has_original?: boolean;
  recipient_count?: number;
  can_edit: boolean;
  can_send: boolean;
  created_at: string;
  updated_at: string;
}

export interface ManagedDocument extends ManagedDocumentSummary { content: string }

export interface DocumentRecipientTracking {
  id: number;
  user_id: number;
  name: string | null;
  staff_no?: string | null;
  recipient_type: string;
  delivered_at: string | null;
  read_at: string | null;
  status: 'delivered' | 'read';
  send_mode: DocumentSendMode | null;
  document_version: number;
}

export interface DocumentActivity {
  id: number;
  action: string;
  summary: string | null;
  actor_id: number | null;
  actor_name: string | null;
  meta: Record<string, unknown>;
  created_at: string | null;
}

export interface DocumentVersionSnapshot {
  id: number;
  version: number;
  title: string;
  content: string;
  changed_by: string | null;
  changed_by_id: number | null;
  summary: string | null;
  created_at: string | null;
}

export interface DocumentTracking {
  document: ManagedDocument;
  recipients: DocumentRecipientTracking[];
  versions: DocumentVersionSnapshot[];
  activity: DocumentActivity[];
  changes: DocumentActivity[];
}

export interface Me {
  id: number; name: string; email: string; role: Role;
  unit_id: number | null; is_executive: boolean; can_send_global_broadcast: boolean;
  staff_no?: string;
  title?: string | null;
  position?: string | null;
  designation?: string | null;
  display_title?: string;
  is_org_account?: boolean;
  account_scope_type?: OrgScopeType | null;
  account_scope_id?: number | null;
  unit_name?: string | null;
  department_id?: number | null;
  department_name?: string | null;
  faculty_name?: string | null;
  head_unit_id?: number | null;
  head_unit_name?: string | null;
  must_change_password?: boolean;
}
export interface Reply { id: number; note_id: number; author_id: number; body: string; created_at: string }
export interface MinuteReply { id: number; minute_id: number; author_id: number; body: string; created_at: string }
export interface Note {
  id: number; memo_id: number; page_number: number; x: number; y: number; body: string;
  classification: Classification; requires_action: boolean; status: 'open' | 'resolved';
  author_id: number; assigned_to: number | null; addressed_to?: string | null; color: string;
}
export interface Minute {
  id: number; memo_id: number; page_number: number; x: number; y: number; 
  body: string; classification: Classification;
  author_id: number; created_at: string; addressed_to?: string | null; color: string;
}
export interface Ann {
  id: string;                 // client id (stable); server id kept separately
  serverId?: number; page: number; tool: string; authorId: number;
  geometry: unknown; style?: unknown; classification?: Classification;
}
export interface AuthorInfo { id: number; name: string; is_executive: boolean }
export interface MemoAttachment { id: number; name: string; mime: string | null; size: number; url: string }
export interface PageDim { w: number; h: number }
export interface MemoView {
  memo: { 
    id: number; ref_no: string; subject: string; priority: string; 
    status: 'draft' | 'sent' | 'closed'; 
    routing_type: 'internal_unit' | 'peer' | 'global'; 
    created_by: number;
    drafted_by_id?: number | null;
    can_edit?: boolean;
    can_send?: boolean;
    on_behalf?: boolean;
    thru_chain?: number[] | null;
    current_thru_index?: number;
    thru_completed_at?: string | null;
  };
  route: { id: number; kind: 'origin' | 'forward'; depth: number };
  document: { url: string | null; mime: string; page_count: number; page_dims: PageDim[] | null; kind?: 'template' | 'file'; template?: any };
  distribution?: MemoDistributionTarget[];
  cc_recipients?: MemoCcRecipient[];
  annotations: { id: number; page_number: number; tool: string; geometry: unknown; style: unknown; classification: Classification; author_id: number }[];
  notes: Note[]; replies: Reply[]; minutes: Minute[]; minuteReplies: MinuteReply[]; authors: Record<string, AuthorInfo>;
  attachments: MemoAttachment[];
}
export interface UserLite { id: number; name: string }
export interface MemoDistributionTarget {
  type: 'faculty' | 'unit' | 'user' | string;
  id: number;
  label: string;
  hidden: boolean;
}
export interface MemoCcRecipient { id: number; name: string | null; staff_no?: string | null }
export interface ForwardPayload {
  recipient_ids: number[]; message?: string; include_annotations: boolean;
  editor_ids?: number[];
  note_mode: 'all' | 'none'; hidden_classifications: Array<'executive' | 'confidential'>;
  rules: { target_type: 'sticky_note' | 'annotation' | 'minute'; target_id: number; effect: 'include' | 'exclude' }[];
}

export interface MemoRecipientTracking {
  user: { id: number; name: string; staff_no?: string };
  recipient_order?: number;
  delivered_at: string | null;
  read_at: string | null;
  forwarded_at?: string | null;
  is_current?: boolean;
  status: 'awaiting' | 'pending' | 'forwarded' | 'delivered' | 'read';
}

export interface TrackingStatus {
  memo: {
    id: number;
    ref_no: string;
    subject: string;
    sent_at: string | null;
    has_thru_chain: boolean;
    current_thru_index: number;
    thru_completed_at: string | null;
  };
  thru_chain: MemoRecipientTracking[];
  to_recipients: MemoRecipientTracking[];
  cc_recipients: MemoRecipientTracking[];
  distribution: MemoDistributionTarget[];
  distribution_recipients: (MemoRecipientTracking & { hidden: boolean })[];
}
