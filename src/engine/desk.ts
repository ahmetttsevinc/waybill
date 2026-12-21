// The dispatch desk: everything the screen can do, with the same guards a server would enforce.
// The screen hides buttons that make no sense, but these checks are what actually protects a booking.

import { approveAndBook, reject as rejectRecord, reopen as reopenRecord, type BookingRecord } from './booking.js';
import { EDITABLE_OUTCOMES, FIELD_LABEL, applyEdits, validateEdits } from './edits.js';
import type { HaulbookClient } from './haulbook/client.js';
import type { Fault, MockHaulbook } from './haulbook/mock.js';
import { processInbox, redecide, type Extractor } from './pipeline.js';
import { OUTCOME_LABEL, canApprove } from './rules/decide.js';
import type { EmailResult, StateStore } from './store.js';
import type { Account, AuditEntry, EditableField, Extraction, InboxEmail, NewBooking, RequestDecision } from './types.js';

export interface RequestView extends RequestDecision {
  outcome_label: string;
  can_approve: boolean;
  requires_confirmation: boolean;
  booking: BookingRecord | null;
  editable: boolean;
  activity: AuditEntry[];
}
export interface EmailView extends Omit<EmailResult, 'decisions'> { extraction: Extraction | null; requests: RequestView[] }

export interface DeskDeps {
  store: StateStore;
  client: HaulbookClient;
  mock: MockHaulbook;
  accounts: Account[];
  inbox: InboxEmail[];
  today: string;
  extract: Extractor;
}

/** An action the desk refused. The message is written for the dispatcher. */
export class Refused extends Error {}

/** JSON with sorted keys, so two bookings compare equal regardless of key order. */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

export class Desk {
  constructor(private d: DeskDeps) {}

  get processedAt() { return this.d.store.state.processed_at; }
  get today() { return this.d.today; }
  get audit() { return this.d.store.state.audit; }
  get bookings() { return this.d.mock.bookings; }
  get pendingFaults() { return this.d.mock.pendingFaults(); }

  private deps() { const { store, client, accounts, today, extract } = this.d; return { store, client, accounts, today, extract }; }
  private find(id: string, n: number) {
    const r = this.d.store.state.emails[id];
    const d = r?.decisions.find((x) => x.index === n);
    if (!r || !d) throw new Refused('This request is not in the inbox any more.');
    return { r, d, key: `${id}#${n}` };
  }
  private isEditable(r: EmailResult, n: number) {
    const st = this.d.store.get(`${r.email.id}#${n}`)?.state.state ?? 'not_started';
    const outcome = r.agent_outcomes?.[n] ?? r.decisions.find((d) => d.index === n)?.outcome;
    return !!r.extraction?.requests[n] && !!outcome && EDITABLE_OUTCOMES.includes(outcome) && (st === 'not_started' || st === 'failed');
  }

  private view(r: EmailResult): EmailView {
    const { decisions, ...rest } = r;
    return {
      ...rest,
      // Shown and booked values are the same: the reading plus the dispatcher's edits.
      extraction: r.extraction ? applyEdits(r.extraction, r.edits) : null,
      requests: decisions.map((d) => ({
        ...d, outcome_label: OUTCOME_LABEL[d.outcome], can_approve: canApprove(d), requires_confirmation: d.outcome === 'needs_check',
        booking: this.d.store.get(`${r.email.id}#${d.index}`) ?? null, editable: this.isEditable(r, d.index),
        activity: this.audit.filter((a) => a.email_id === r.email.id && (a.request === d.index || a.request === null)),
      })),
    };
  }

  emails(): EmailView[] {
    return Object.values(this.d.store.state.emails).sort((a, b) => a.email.id.localeCompare(b.email.id)).map((r) => this.view(r));
  }
  email(id: string): EmailView | null {
    const r = this.d.store.state.emails[id];
    return r ? this.view(r) : null;
  }

  async readInbox(onProgress?: (msg: string) => void) {
    this.d.store.audit({ action: 'Read inbox', email_id: null, request: null, detail: `${this.d.inbox.length} emails.` });
    await processInbox(this.d.inbox, { ...this.deps(), onProgress });
  }

  /** `expected` is the booking the dispatcher had on screen. If it changed since, nothing is sent. */
  async approve(id: string, n: number, expected: NewBooking | null, confirmed = false): Promise<BookingRecord> {
    const { d, key } = this.find(id, n);
    const { store, client } = this.d;
    if (!canApprove(d)) throw new Refused(`Cannot book: the outcome is "${OUTCOME_LABEL[d.outcome]}".`);
    if (!expected) throw new Refused('Open the booking details before booking.');
    if (stableJson(expected) !== stableJson(d.proposed_booking)) throw new Refused('The booking details changed since you opened this email. Review them again before booking.');
    if (d.outcome === 'needs_check' && !confirmed) throw new Refused('This request needs a check. Confirm that you reviewed the warnings first.');
    if (store.get(key)?.state.state === 'rejected') throw new Refused('This request was marked as not booked. Reopen it first.');
    const b = d.proposed_booking!;
    store.audit({
      action: 'Clicked book', email_id: id, request: n,
      detail: `${b.pickup.address} to ${b.delivery.address}, ${b.cargo.pallets} pallets, ${b.cargo.weight_kg} kg.${d.outcome === 'needs_check' ? ' Confirmed the warnings were checked.' : ''}`,
    });
    const rec = await approveAndBook(key, b, { client, store }, { companyName: d.matched_account?.company_name });
    const s = rec.state;
    store.audit({ actor: 'system', action: 'Booking result', email_id: id, request: n, detail: s.state === 'booked' ? `Booked as ${s.booking_id}.` : 'detail' in s ? s.detail : s.state });
    return rec;
  }

  reject(id: string, n: number, reason: string) {
    const { d, key } = this.find(id, n);
    const rec = rejectRecord(key, d.proposed_booking, reason.trim(), this.d.store);
    if (rec.state.state === 'rejected') this.d.store.audit({ action: 'Marked as not booked', email_id: id, request: n, detail: reason.trim() || 'No reason given.' });
    return rec;
  }

  /** Undo of "Don't book". Needs a reason and goes back through every check. */
  async reopen(id: string, n: number, reason: string) {
    const { key } = this.find(id, n);
    if (!reason.trim()) throw new Refused('Give a reason for reopening.');
    if (!reopenRecord(key, reason.trim(), this.d.store)) throw new Refused('Only a request marked as not booked can be reopened.');
    this.d.store.audit({ action: 'Reopened', email_id: id, request: n, detail: reason.trim() });
    await redecide(id, this.deps());
  }

  /** Fill in or correct fields. Every rule runs again; blocked requests cannot be edited. */
  async edit(id: string, n: number, fields: Record<string, unknown>) {
    const { r } = this.find(id, n);
    if (!this.isEditable(r, n)) throw new Refused('This request cannot be edited: it was blocked, or it has already gone to Haulbook.');
    const { edits, errors } = validateEdits(fields);
    if (errors.length) throw new Refused(errors.join(' '));
    const current = applyEdits(r.extraction!, r.edits).requests[n] as unknown as Record<EditableField, { value: unknown }>;
    const changes = (Object.entries(edits) as [EditableField, unknown][]).filter(([k, v]) => current[k].value !== v);
    if (!changes.length) return;
    r.edits = { ...r.edits, [n]: { ...r.edits?.[n], ...Object.fromEntries(changes) } };
    this.d.store.audit({ action: 'Edited details', email_id: id, request: n, detail: changes.map(([k, v]) => `${FIELD_LABEL[k]}: ${current[k].value ?? '(empty)'} changed to ${v ?? '(empty)'}`).join('; ') });
    await redecide(id, this.deps());
  }

  logCopy(id: string, n: number) {
    this.find(id, n);
    this.d.store.audit({ action: 'Copied draft message', email_id: id, request: n, detail: '' });
  }

  injectFault(kind: Fault['kind']) {
    this.d.mock.injectFault(kind === '429' ? { kind, retryAfterSeconds: 2 } : { kind });
    this.d.store.audit({ action: 'Simulated a Haulbook problem', email_id: null, request: null, detail: { '503_saved': 'Timeout, booking saved', '503_not_saved': 'Timeout, booking not saved', '429': 'Rate limit' }[kind] });
  }
  clearFaults() { this.d.mock.clearFaults(); }
}
