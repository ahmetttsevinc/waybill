// Approve → book. Runs only after a dispatcher clicks Approve.
// Safety rules (docs/haulbook-api.md):
//   - POST /bookings has no idempotency key → never post twice for the same request.
//   - 503 may or may not have saved → look it up before any retry.
//   - "booked" is only shown with a booking_id Haulbook gave us (201) or one we found by lookup.

import { HaulbookError, type HaulbookClient } from './haulbook/client.js';
import { sameAddress } from './rules/normalize.js';
import type { AttemptLog, BookingState, NewBooking, HaulbookBooking } from './types.js';

export interface BookingRecord {
  key: string; // `${email_id}#${request_index}`
  booking: NewBooking | null;
  state: BookingState;
  log: AttemptLog[];
}

export interface RecordStore {
  get(key: string): BookingRecord | undefined;
  set(rec: BookingRecord): void;
}

export class MemoryRecordStore implements RecordStore {
  private m = new Map<string, BookingRecord>();
  get(key: string) { return this.m.get(key); }
  set(rec: BookingRecord) { this.m.set(rec.key, structuredClone(rec)); }
}

export function bookingMatches(rg: HaulbookBooking, b: NewBooking): boolean {
  return rg.account_id === b.account_id && rg.pickup.date === b.pickup.date && rg.delivery.date === b.delivery.date &&
    sameAddress(rg.pickup.address, b.pickup.address) && sameAddress(rg.delivery.address, b.delivery.address) &&
    rg.cargo.pallets === b.cargo.pallets && rg.cargo.weight_kg === b.cargo.weight_kg;
}

const inFlight = new Set<string>();
const now = () => new Date().toISOString();

export interface BookDeps {
  client: HaulbookClient;
  store: RecordStore;
  /** Max POST attempts. Only used after a lookup proved the previous attempt saved nothing. */
  maxPostAttempts?: number;
}

export interface BookContext {
  /** Company name of the matched account, used to re-check its status in Haulbook right before posting. */
  companyName?: string;
}

export async function approveAndBook(key: string, booking: NewBooking, deps: BookDeps, ctx: BookContext = {}): Promise<BookingRecord> {
  const { client, store } = deps;
  const maxPosts = deps.maxPostAttempts ?? 2;
  const existingRec = store.get(key);
  const rec: BookingRecord = existingRec ?? { key, booking, state: { state: 'not_started' }, log: [] };

  // Idempotent approve: never post again for something already settled.
  if (rec.state.state === 'booked' || rec.state.state === 'duplicate_found') {
    rec.log.push({ at: now(), action: 'Book clicked again', result: `Ignored: already ${rec.state.state === 'booked' ? 'booked' : 'found'} as ${rec.state.booking_id}.` });
    store.set(rec);
    return rec;
  }
  // "Don't book" is final: it cannot be overridden by a second click or a direct API call.
  if (rec.state.state === 'rejected') {
    rec.log.push({ at: now(), action: 'Book clicked after "Don\'t book"', result: 'Ignored: this request was marked as not booked.' });
    store.set(rec);
    return rec;
  }
  if (inFlight.has(key)) {
    rec.log.push({ at: now(), action: 'Book clicked again', result: 'Ignored: a booking attempt is already running.' });
    return rec;
  }

  inFlight.add(key);
  const log = (action: string, result: string) => rec.log.push({ at: now(), action, result });
  const finish = (state: BookingState) => { rec.state = state; store.set(rec); return rec; };
  rec.booking = booking;
  const previousState = rec.state.state;
  rec.state = { state: 'in_progress', at: now() };
  store.set(rec);

  try {
    // 0. Account status can change after the agent ran (e.g. finance puts it on credit hold). Check it now (Rule 1).
    if (ctx.companyName) {
      let current;
      try {
        current = (await client.searchAccounts(ctx.companyName)).find((a) => a.account_id === booking.account_id);
      } catch (e) {
        log('Check account status in Haulbook', `Could not reach Haulbook (${describe(e)}). Nothing was sent.`);
        return finish({ state: 'failed', at: now(), retry_safe: true, detail: `Haulbook could not be reached to re-check the account status (${describe(e)}). Nothing was booked; it is safe to try again.` });
      }
      if (!current || current.status !== 'active') {
        const why = !current ? 'could not be found' : current.status === 'credit_hold' ? 'is now on credit hold' : `is now ${current.status}`;
        log('Check account status in Haulbook', `Account ${booking.account_id} ${why}. Not posting.`);
        return finish({ state: 'failed', at: now(), retry_safe: false, detail: `Not booked: account ${booking.account_id} ${why}. Escalate to Ines Duarte.` });
      }
      log('Check account status in Haulbook', `${booking.account_id} is still active.`);
    }

    // 1. Fresh duplicate check right before posting (Rule 6). Also reconciles an earlier "unknown".
    let before: HaulbookBooking[];
    try {
      before = await client.listBookings(booking.account_id, booking.pickup.date);
    } catch (e) {
      log('Check Haulbook for existing bookings', `Could not reach Haulbook (${describe(e)}). Nothing was sent.`);
      return finish({ state: 'failed', at: now(), retry_safe: true, detail: `Haulbook could not be reached to check for duplicates (${describe(e)}). Nothing was booked; it is safe to try again.` });
    }
    const match = before.find((b) => bookingMatches(b, booking));
    if (match) {
      const wasUnknown = previousState === 'unknown';
      log('Check Haulbook for existing bookings', `Found matching booking ${match.booking_id}. Not posting again.`);
      return finish(wasUnknown
        ? { state: 'booked', booking_id: match.booking_id, at: now(), detail: `Confirmed by lookup: the earlier attempt was saved as ${match.booking_id}.` }
        : { state: 'duplicate_found', booking_id: match.booking_id, at: now(), detail: `Haulbook already has a matching booking ${match.booking_id}. Nothing new was booked.` });
    }
    log('Check Haulbook for existing bookings', `No matching booking (${before.length} other booking(s) that day).`);
    const knownIds = new Set(before.map((b) => b.booking_id));

    // 2. Post, with a lookup after every ambiguous failure.
    for (let attempt = 1; attempt <= maxPosts; attempt++) {
      try {
        const res = await client.createBooking(booking);
        log(`Send booking to Haulbook (attempt ${attempt})`, `201 Created: ${res.booking_id}.`);
        return finish({ state: 'booked', booking_id: res.booking_id, at: now(), detail: `Haulbook confirmed booking ${res.booking_id}.` });
      } catch (e) {
        if (!(e instanceof HaulbookError)) throw e;
        if (e.status === 400) {
          log(`Send booking to Haulbook (attempt ${attempt})`, `400 rejected: ${e.field ?? ''} ${e.message}.`);
          return finish({ state: 'failed', at: now(), retry_safe: false, detail: `Haulbook rejected the booking: ${e.field ? `${e.field}: ` : ''}${e.message}. Nothing was booked. Fix the details first.` });
        }
        if (e.status === 429) {
          log(`Send booking to Haulbook (attempt ${attempt})`, `429 rate limited (retry after ${e.retryAfterSeconds ?? '?'}s).`);
          return finish({ state: 'failed', at: now(), retry_safe: true, detail: `Haulbook is rate-limiting requests. Nothing was booked. Try again in ${e.retryAfterSeconds ?? 60} seconds.` });
        }
        if (!e.ambiguous) {
          log(`Send booking to Haulbook (attempt ${attempt})`, `Error ${e.status}: ${e.message}.`);
          return finish({ state: 'unknown', at: now(), detail: `Haulbook returned an unexpected error (${e.status}). Check Haulbook before trying again.` });
        }

        // 503: may or may not be saved. Look before doing anything else.
        log(`Send booking to Haulbook (attempt ${attempt})`, '503 unavailable: the booking may or may not have been saved.');
        let after: HaulbookBooking[];
        try {
          after = await client.listBookings(booking.account_id, booking.pickup.date);
        } catch (e2) {
          log('Look up whether it was saved', `Lookup failed (${describe(e2)}).`);
          return finish({ state: 'unknown', at: now(), detail: 'Haulbook timed out while saving and could not be checked afterwards. The booking MAY exist. Check Haulbook before trying again; booking again will check first.' });
        }
        const saved = after.find((b) => !knownIds.has(b.booking_id) && bookingMatches(b, booking));
        if (saved) {
          log('Look up whether it was saved', `Found ${saved.booking_id}: it was saved despite the 503.`);
          return finish({ state: 'booked', booking_id: saved.booking_id, at: now(), detail: `Haulbook timed out, but a lookup confirmed booking ${saved.booking_id}.` });
        }
        log('Look up whether it was saved', 'Not saved. Safe to send again.');
      }
    }
    return finish({ state: 'failed', at: now(), retry_safe: true, detail: `Haulbook was unavailable (503) ${maxPosts} times. A lookup confirmed nothing was saved. Try again in a few minutes.` });
  } catch (e) {
    log('Unexpected error', describe(e));
    return finish({ state: 'unknown', at: now(), detail: `Unexpected error (${describe(e)}). Check Haulbook before trying again.` });
  } finally {
    inFlight.delete(key);
  }
}

export function reject(key: string, booking: NewBooking | null, reason: string, store: RecordStore): BookingRecord {
  const rec = store.get(key) ?? { key, booking, state: { state: 'not_started' }, log: [] };
  if (rec.state.state === 'booked') return rec; // cannot un-book from here
  rec.state = { state: 'rejected', at: now(), detail: reason || 'Rejected by dispatcher.' };
  rec.log.push({ at: now(), action: 'Rejected by dispatcher', result: reason || '(no reason given)' });
  store.set(rec);
  return rec;
}

/** Undo of "Don't book": back to not_started. Booking then goes through every check again. */
export function reopen(key: string, reason: string, store: RecordStore): BookingRecord | null {
  const rec = store.get(key);
  if (!rec || rec.state.state !== 'rejected') return null;
  rec.state = { state: 'not_started' };
  rec.log.push({ at: now(), action: 'Reopened by dispatcher', result: reason });
  store.set(rec);
  return rec;
}

function describe(e: unknown): string {
  if (e instanceof HaulbookError) return `HTTP ${e.status}: ${e.message}`;
  return e instanceof Error ? e.message : String(e);
}
