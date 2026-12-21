// Runs the desk entirely in the visitor's browser. State lives in localStorage, so every visitor
// has a private copy that survives a reload and can be reset.

import { Desk } from '../engine/desk.js';
import { HaulbookClient } from '../engine/haulbook/client.js';
import { MockHaulbook } from '../engine/haulbook/mock.js';
import { StateStore, emptyState, type RunState } from '../engine/store.js';
import type { HaulbookBooking } from '../engine/types.js';
import { ACCOUNTS, DISPATCH_DAY, EXISTING_BOOKINGS, INBOX } from './data.js';
import { READINGS } from './readings.js';

export const STORAGE_KEY = 'waybill.v1';
interface Saved { run: RunState; bookings: HaulbookBooking[] }

function load(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return s?.run?.emails && Array.isArray(s.bookings) ? s : null;
  } catch { return null; }
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createDemoDesk(): Desk {
  const saved = load();
  const persist = () => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ run: store.state, bookings: mock.bookings })); } catch { /* private mode: the demo still works, it just forgets */ }
  };
  const mock: MockHaulbook = new MockHaulbook({ accounts: structuredClone(ACCOUNTS), bookings: saved?.bookings ?? EXISTING_BOOKINGS, rateLimitPerMinute: 1000, onChange: () => persist() });
  const store: StateStore = new StateStore(saved?.run ?? emptyState(), () => persist());
  // A little latency, so sending a booking looks like the network call it stands for.
  const client = new HaulbookClient(async (req) => { await wait(req.method === 'POST' ? 420 : 160); return mock.handle(req); });
  return new Desk({
    store, client, mock, accounts: ACCOUNTS, inbox: INBOX, today: DISPATCH_DAY,
    extract: async (email) => { await wait(260); return { extraction: structuredClone(READINGS[email.id]), model: 'recorded', extracted_at: new Date().toISOString() }; },
  });
}
export const resetDemo = () => { try { localStorage.removeItem(STORAGE_KEY); } catch { /* nothing stored */ } };
