// Run state: what the agent read and decided, what happened in Haulbook, and the audit trail.
// Persistence is injected, so the same store works in the browser (localStorage) and in tests (memory).

import type { BookingRecord, RecordStore } from './booking.js';
import type { AuditEntry, Extraction, FieldEdits, InboxEmail, Outcome, RequestDecision } from './types.js';

export interface EmailResult {
  email: InboxEmail;
  /** null when the reading step failed; see agent_error. */
  extraction: Extraction | null;
  agent_error: string | null;
  model: string | null;
  extracted_at: string | null;
  decisions: RequestDecision[];
  processed_at: string;
  /** Dispatcher edits per request index. Survive a re-run of the agent. */
  edits?: Record<string, FieldEdits>;
  /** What the agent decided before any dispatcher edits. Edits are only allowed from some outcomes. */
  agent_outcomes?: Outcome[];
}

export interface RunState {
  processed_at: string | null;
  emails: Record<string, EmailResult>;
  records: Record<string, BookingRecord>;
  /** Every action, oldest first. */
  audit: AuditEntry[];
}

export const emptyState = (): RunState => ({ processed_at: null, emails: {}, records: {}, audit: [] });

export class StateStore implements RecordStore {
  constructor(public state: RunState = emptyState(), private persist: (s: RunState) => void = () => {}) {
    this.recoverInterrupted();
  }

  /**
   * A booking still "in progress" on load means the page closed while sending it. Haulbook may or
   * may not have it, so it becomes "unknown": the next click looks it up before posting.
   */
  private recoverInterrupted() {
    const at = new Date().toISOString();
    let changed = false;
    for (const rec of Object.values(this.state.records)) {
      if (rec.state.state !== 'in_progress') continue;
      const detail = 'The page closed while this booking was being sent. Haulbook may or may not have it. The next click looks it up first and only books if it is not there.';
      rec.state = { state: 'unknown', at, detail };
      rec.log.push({ at, action: 'Interrupted during booking', result: detail });
      changed = true;
    }
    if (changed) this.save();
  }

  get(key: string) { return this.state.records[key]; }
  set(rec: BookingRecord) { this.state.records[rec.key] = structuredClone(rec); this.save(); }
  setEmail(result: EmailResult) { this.state.emails[result.email.id] = result; this.save(); }
  audit(entry: Omit<AuditEntry, 'at' | 'actor'> & { actor?: string }) {
    this.state.audit.push({ at: new Date().toISOString(), actor: entry.actor ?? 'dispatcher', ...entry });
    this.save();
  }
  save() { this.persist(this.state); }
}
