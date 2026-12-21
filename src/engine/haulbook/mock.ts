// Local stand-in for the Haulbook sandbox (not reachable yet, ().
// Behaves like docs/haulbook-api.md at the HTTP level: same paths, status codes and bodies,
// including the two hazards of the real system:
//   - POST /bookings has no idempotency key (same body twice = two bookings)
//   - 503 during morning sync, where the booking may or may not have been saved
// Faults can be injected so the client's retry logic can be tested and demoed.

import type { Account, NewBooking, HaulbookBooking } from '../types.js';

export interface HttpRequest {
  method: 'GET' | 'POST';
  path: string; // e.g. "/bookings"
  query?: Record<string, string>;
  body?: unknown;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export type Fault =
  | { kind: '503_saved' } // booking is persisted, but the caller gets a 503
  | { kind: '503_not_saved' } // nothing persisted, caller gets a 503
  | { kind: '429'; retryAfterSeconds: number };

export interface MockOptions {
  accounts: Account[];
  bookings: HaulbookBooking[];
  now?: () => number;
  rateLimitPerMinute?: number;
  onChange?: (bookings: HaulbookBooking[]) => void;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_WEIGHT_KG = 24000;

export class MockHaulbook {
  readonly accounts: Account[];
  bookings: HaulbookBooking[];
  private faults: { match: 'POST /bookings' | 'any'; fault: Fault }[] = [];
  private requestTimes: number[] = [];
  private now: () => number;
  private limit: number;
  private onChange?: (b: HaulbookBooking[]) => void;
  /** Every request received, for tests and the activity log. */
  readonly requestLog: { method: string; path: string; status: number }[] = [];

  constructor(opts: MockOptions) {
    this.accounts = opts.accounts;
    this.bookings = structuredClone(opts.bookings);
    this.now = opts.now ?? Date.now;
    this.limit = opts.rateLimitPerMinute ?? 20;
    this.onChange = opts.onChange;
  }

  /** Queue faults; each is consumed by the next matching request. */
  injectFault(fault: Fault, match: 'POST /bookings' | 'any' = 'POST /bookings') {
    this.faults.push({ match, fault });
  }

  clearFaults() {
    this.faults = [];
  }

  pendingFaults() {
    return this.faults.map((f) => f.fault);
  }

  async handle(req: HttpRequest): Promise<HttpResponse> {
    const res = this.route(req);
    this.requestLog.push({ method: req.method, path: req.path, status: res.status });
    return res;
  }

  private route(req: HttpRequest): HttpResponse {
    const key = `${req.method} ${req.path}`;

    // Rate limit: 20 requests per rolling minute.
    const t = this.now();
    this.requestTimes = this.requestTimes.filter((x) => t - x < 60_000);
    if (this.requestTimes.length >= this.limit) {
      const retry = Math.ceil((60_000 - (t - this.requestTimes[0])) / 1000);
      return { status: 429, headers: { 'retry-after': String(retry) }, body: { message: 'Too many requests' } };
    }
    this.requestTimes.push(t);

    const idx = this.faults.findIndex((f) => f.match === 'any' || f.match === key);
    const fault = idx >= 0 ? this.faults.splice(idx, 1)[0].fault : null;
    if (fault?.kind === '429') {
      return { status: 429, headers: { 'retry-after': String(fault.retryAfterSeconds) }, body: { message: 'Too many requests' } };
    }

    if (key === 'GET /accounts') {
      if (fault) return unavailable();
      const q = (req.query?.query ?? '').toLowerCase();
      const found = this.accounts
        .filter((a) => a.company_name.toLowerCase().includes(q))
        .sort((a, b) => a.account_id.localeCompare(b.account_id));
      return ok(200, found);
    }

    if (key === 'GET /bookings') {
      if (fault) return unavailable();
      const { account_id, pickup_date } = req.query ?? {};
      if (!account_id || !pickup_date) return bad('account_id', 'account_id and pickup_date are required');
      return ok(200, this.bookings.filter((b) => b.account_id === account_id && b.pickup.date === pickup_date));
    }

    if (key === 'POST /bookings') {
      const err = validate(req.body);
      if (err) return bad(err.field, err.message);
      const body = req.body as NewBooking;
      if (!this.accounts.some((a) => a.account_id === body.account_id)) return bad('account_id', 'Unknown account');
      if (fault?.kind === '503_not_saved') return unavailable();
      // No idempotency: every accepted POST creates a new booking.
      const booking: HaulbookBooking = { booking_id: this.nextId(), status: 'confirmed', ...structuredClone(body) };
      this.bookings.push(booking);
      this.onChange?.(this.bookings);
      if (fault?.kind === '503_saved') return unavailable();
      return ok(201, { booking_id: booking.booking_id, status: 'confirmed' });
    }

    return { status: 404, headers: {}, body: { message: `No route ${key}` } };
  }

  private nextId(): string {
    const max = this.bookings.reduce((m, b) => Math.max(m, Number(b.booking_id.split('-').pop()) || 0), 0);
    return `HB-2027-${String(max + 1).padStart(4, '0')}`;
  }
}

function ok(status: number, body: unknown): HttpResponse {
  return { status, headers: {}, body };
}
function bad(field: string, message: string): HttpResponse {
  return { status: 400, headers: {}, body: { field, message } };
}
function unavailable(): HttpResponse {
  return { status: 503, headers: {}, body: { message: 'Service unavailable (morning sync)' } };
}

function validate(body: unknown): { field: string; message: string } | null {
  const b = body as Partial<NewBooking> | undefined;
  const required: [string, unknown][] = [
    ['account_id', b?.account_id],
    ['pickup.address', b?.pickup?.address],
    ['pickup.date', b?.pickup?.date],
    ['delivery.address', b?.delivery?.address],
    ['delivery.date', b?.delivery?.date],
    ['cargo.description', b?.cargo?.description],
    ['cargo.pallets', b?.cargo?.pallets],
    ['cargo.weight_kg', b?.cargo?.weight_kg],
  ];
  for (const [field, v] of required) {
    if (v === undefined || v === null || v === '') return { field, message: `${field} is required` };
  }
  if (!DATE_RE.test(b!.pickup!.date)) return { field: 'pickup.date', message: 'Expected YYYY-MM-DD' };
  if (!DATE_RE.test(b!.delivery!.date)) return { field: 'delivery.date', message: 'Expected YYYY-MM-DD' };
  if (b!.delivery!.date < b!.pickup!.date) return { field: 'delivery.date', message: 'delivery.date must not be before pickup.date' };
  if (!(Number(b!.cargo!.weight_kg) > 0)) return { field: 'cargo.weight_kg', message: 'Must be a positive number' };
  if (Number(b!.cargo!.weight_kg) > MAX_WEIGHT_KG) return { field: 'cargo.weight_kg', message: 'Exceeds 24000 kg' };
  if (!(Number(b!.cargo!.pallets) > 0)) return { field: 'cargo.pallets', message: 'Must be a positive number' };
  return null;
}
