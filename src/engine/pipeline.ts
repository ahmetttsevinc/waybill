// The agent run: for each inbox email → LLM extraction → account + Haulbook lookups →
// rules → decision. It never books anything; booking happens only on Approve.

import type { HaulbookClient } from './haulbook/client.js';
import { applyEdits } from './edits.js';
import { decideEmail } from './rules/decide.js';
import { matchAccount } from './rules/rules.js';
import type { StateStore, EmailResult } from './store.js';
import type { Account, Extraction, InboxEmail, HaulbookBooking } from './types.js';

export type Extractor = (email: InboxEmail) => Promise<{ extraction: Extraction; model: string; extracted_at: string }>;

export interface PipelineDeps {
  extract: Extractor;
  client: HaulbookClient;
  store: StateStore;
  accounts: Account[];
  today: string;
  concurrency?: number;
  onProgress?: (msg: string) => void;
}

export async function processEmail(email: InboxEmail, deps: PipelineDeps): Promise<EmailResult> {
  const processed_at = new Date().toISOString();
  let extracted: Awaited<ReturnType<Extractor>>;
  try {
    extracted = await deps.extract(email);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const result: EmailResult = {
      email, extraction: null, agent_error: msg, model: null, extracted_at: null, processed_at,
      decisions: [{
        index: 0, outcome: 'needs_check', rules: [], matched_account: null, duplicate_of: null, proposed_booking: null, draft: null,
        next_step: `The agent could not read this email (${msg}). Handle it manually, or run the agent again.`,
      }],
    };
    deps.store.setEmail(result);
    return result;
  }

  const prior = deps.store.state.emails[email.id];
  return decideAndStore(email, extracted, prior?.edits, deps, processed_at);
}

/** Runs the rules again on the stored extraction plus dispatcher edits, with fresh Haulbook lookups. No LLM call. */
export async function redecide(emailId: string, deps: PipelineDeps): Promise<EmailResult | null> {
  const r = deps.store.state.emails[emailId];
  if (!r?.extraction) return null;
  return decideAndStore(r.email, { extraction: r.extraction, model: r.model ?? '', extracted_at: r.extracted_at ?? '' }, r.edits, deps, new Date().toISOString());
}

async function decideAndStore(email: InboxEmail, extracted: Awaited<ReturnType<Extractor>>, edits: EmailResult['edits'], deps: PipelineDeps, processed_at: string): Promise<EmailResult> {
  // Pre-fetch existing bookings from Haulbook for each request (Rule 6).
  const raw = extracted.extraction;
  const extraction = applyEdits(raw, edits);
  const account = matchAccount(email, extraction, deps.accounts).account;
  const existing = new Map<number, HaulbookBooking[] | null>();
  if (account && extraction.is_booking_request) {
    for (const [i, r] of extraction.requests.entries()) {
      if (!r.pickup_date.value) continue;
      try {
        const list = await deps.client.listBookings(account.account_id, r.pickup_date.value);
        // A booking this request created itself is not a "duplicate" of itself.
        const own = deps.store.get(`${email.id}#${i}`);
        const ownId = own && (own.state.state === 'booked') ? own.state.booking_id : null;
        existing.set(i, list.filter((b) => b.booking_id !== ownId));
      } catch {
        existing.set(i, null);
      }
    }
  }

  const existingFor = (_acc: string, _date: string, i: number) => (existing.has(i) ? existing.get(i)! : []);
  const decisions = decideEmail({ email, extraction, accounts: deps.accounts, today: deps.today, existingFor });
  const agent_outcomes = edits && Object.keys(edits).length
    ? decideEmail({ email, extraction: raw, accounts: deps.accounts, today: deps.today, existingFor }).map((d) => d.outcome)
    : decisions.map((d) => d.outcome);
  // The raw extraction is stored; edits are applied again on every decision so they stay visible as edits.
  const result: EmailResult = { email, extraction: raw, agent_error: null, model: extracted.model, extracted_at: extracted.extracted_at, decisions, processed_at, edits, agent_outcomes };
  deps.store.setEmail(result);
  return result;
}

export async function processInbox(inbox: InboxEmail[], deps: PipelineDeps): Promise<EmailResult[]> {
  const results: EmailResult[] = new Array(inbox.length);
  let next = 0;
  const worker = async () => {
    while (next < inbox.length) {
      const i = next++;
      deps.onProgress?.(`Reading ${inbox[i].id}: ${inbox[i].subject}`);
      results[i] = await processEmail(inbox[i], deps);
    }
  };
  await Promise.all(Array.from({ length: Math.min(deps.concurrency ?? 3, inbox.length) }, worker));
  deps.store.state.processed_at = new Date().toISOString();
  deps.store.save();
  return results;
}
