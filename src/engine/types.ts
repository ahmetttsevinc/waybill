// Shared types for the booking agent. Field names follow docs/haulbook-api.md where possible.

export type AccountStatus = 'active' | 'credit_hold' | 'inactive';

export interface Account {
  account_id: string;
  company_name: string;
  city: string;
  country: string;
  status: AccountStatus | string;
  contact_email: string;
}

export interface HaulbookBooking {
  booking_id: string;
  account_id: string;
  company_name?: string;
  status: string;
  pickup: { address: string; date: string; time_window?: string };
  delivery: { address: string; date: string };
  cargo: { description: string; pallets: number; weight_kg: number };
  notes: string;
}

export type NewBooking = Omit<HaulbookBooking, 'booking_id' | 'status' | 'company_name'>;

export interface InboxEmail {
  id: string; // e.g. "email-01"
  from: string;
  to: string;
  date: string;
  subject: string;
  body: string; // full text after the headers, including quoted replies
  attachments: { name: string; path: string; mediaType: string }[];
}

/** Where the agent found a value. Shown to dispatchers next to every field. */
export type Source = 'email_body' | 'quoted_older_message' | 'attachment' | 'dispatcher';

/** Fields a dispatcher may fill in or correct on the screen. Account, cargo hazards and notes are not editable. */
export const EDITABLE_FIELDS = ['pickup_address', 'pickup_date', 'pickup_time_window', 'delivery_address', 'delivery_date', 'cargo_description', 'pallets', 'weight_kg', 'po_number'] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];
export type FieldEdits = Partial<Record<EditableField, string | number | null>>;

/** One entry in the audit trail: every action a dispatcher takes on the screen. */
export interface AuditEntry {
  at: string;
  actor: string;
  action: string;
  email_id: string | null;
  request: number | null;
  detail: string;
}

export interface Field<T> {
  value: T | null;
  source: Source | null;
  /** The exact words from the email/attachment the value came from. */
  quote: string | null;
}

/** One truck request as the LLM read it. Nothing here is trusted until the rules run. */
export interface ExtractedRequest {
  pickup_address: Field<string>;
  pickup_date: Field<string>; // YYYY-MM-DD
  pickup_time_window: Field<string>;
  delivery_address: Field<string>;
  delivery_date: Field<string>; // YYYY-MM-DD
  cargo_description: Field<string>;
  pallets: Field<number>;
  weight_kg: Field<number>; // gross
  po_number: Field<string>;
  /** Driver notes and handling requirements, one per entry. */
  handling_notes: Field<string>[];
}

export interface Extraction {
  email_id: string;
  is_booking_request: boolean;
  /** new_booking, a change/cancellation of an existing booking, or other (invoice, question...). */
  request_type: 'new_booking' | 'change_existing' | 'cancellation' | 'other';
  /** Booking number the customer refers to (e.g. HB-2027-0410), if any. */
  referenced_booking_id: string | null;
  /** Short plain-English description of what the email is. */
  summary: string;
  customer_company_name: string | null;
  requests: ExtractedRequest[];
  /** Any words suggesting dangerous goods (ADR, UN numbers, lithium, flammable...). */
  hazmat_mentions: string[];
  /** True when quoted older messages give different details than the latest one. */
  thread_has_conflicting_versions: boolean;
  thread_note: string | null;
  /** Things the LLM found ambiguous. Each becomes a question, never a guess. */
  unclear_points: string[];
}

export type RuleStatus = 'pass' | 'fail' | 'warn';

export interface RuleResult {
  rule: string; // stable id, e.g. "account_active"
  label: string; // dispatcher-facing name, e.g. "Customer account is active"
  status: RuleStatus;
  detail: string; // plain-English reason
  sop?: string; // rule reference, e.g. "Rule 1"
}

export type Outcome =
  | 'ready_to_book'
  | 'needs_check'
  | 'ask_customer'
  | 'escalate'
  | 'already_booked'
  | 'change_request'
  | 'not_a_booking';

export interface RequestDecision {
  index: number;
  outcome: Outcome;
  rules: RuleResult[];
  /** What a dispatcher should do next, in one sentence. */
  next_step: string;
  /** Draft text for the customer or for Ines. Never sent automatically. */
  draft: { to: string; subject: string; body: string } | null;
  /** The booking body that would be posted on Approve (only when complete). */
  proposed_booking: NewBooking | null;
  matched_account: Account | null;
  duplicate_of: string | null;
}

export type BookingState =
  | { state: 'not_started' }
  | { state: 'in_progress'; at: string }
  | { state: 'booked'; booking_id: string; at: string; detail: string }
  /** A matching booking already existed in Haulbook, so nothing was posted. */
  | { state: 'duplicate_found'; booking_id: string; at: string; detail: string }
  /** Haulbook may or may not have saved it and we could not confirm. A human must check. */
  | { state: 'unknown'; at: string; detail: string }
  /** Definitely not booked. detail says why and whether retrying is safe. */
  | { state: 'failed'; at: string; detail: string; retry_safe: boolean }
  | { state: 'rejected'; at: string; detail: string };

export interface AttemptLog {
  at: string;
  action: string;
  result: string;
}
