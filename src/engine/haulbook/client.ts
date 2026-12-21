// Haulbook client following docs/haulbook-api.md.
// The transport is pluggable: MockHaulbook locally, real HTTP once the sandbox opens.
//
// Retry policy lives here for READS only (GET is safe to repeat).
// POST /bookings is never retried by the client: it has no idempotency key, so a blind retry
// can create a second truck. The booking service decides what to do after a failed POST.

import type { Account, NewBooking, HaulbookBooking } from '../types.js';
import type { HttpRequest, HttpResponse } from './mock.js';

export type Transport = (req: HttpRequest) => Promise<HttpResponse>;

export class HaulbookError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly field?: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
  /** 503: the request may or may not have been applied. */
  get ambiguous() {
    return this.status === 503;
  }
}

export interface ClientOptions {
  sleep?: (ms: number) => Promise<void>;
  maxReadAttempts?: number;
  /** Longest wait we accept for Retry-After before giving up. */
  maxRetryAfterSeconds?: number;
  /** Client-side pacing so we never cause Haulbook's 429 ourselves (API limit: 20/minute). 0 disables. */
  requestsPerMinute?: number;
  now?: () => number;
  log?: (msg: string) => void;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class HaulbookClient {
  private sleep: (ms: number) => Promise<void>;
  private maxReadAttempts: number;
  private maxRetryAfter: number;
  private log: (msg: string) => void;
  private perMinute: number;
  private now: () => number;
  private sent: number[] = [];
  private transport: Transport;

  constructor(transport: Transport, opts: ClientOptions = {}) {
    this.perMinute = opts.requestsPerMinute ?? 0;
    this.now = opts.now ?? Date.now;
    // Every request goes through the pacer, so the limit holds across reads and writes.
    this.transport = async (req) => { await this.pace(); return transport(req); };
    this.sleep = opts.sleep ?? realSleep;
    this.maxReadAttempts = opts.maxReadAttempts ?? 3;
    this.maxRetryAfter = opts.maxRetryAfterSeconds ?? 60;
    this.log = opts.log ?? (() => {});
  }

  private async pace() {
    if (!this.perMinute) return;
    for (;;) {
      const t = this.now();
      this.sent = this.sent.filter((x) => t - x < 60_000);
      if (this.sent.length < this.perMinute) { this.sent.push(t); return; }
      const waitMs = 60_000 - (t - this.sent[0]) + 50;
      this.log(`Pacing Haulbook requests (limit ${this.perMinute}/min): waiting ${Math.ceil(waitMs / 1000)}s.`);
      await this.sleep(waitMs);
    }
  }

  async searchAccounts(query: string): Promise<Account[]> {
    return (await this.read({ method: 'GET', path: '/accounts', query: { query } })) as Account[];
  }

  async listBookings(accountId: string, pickupDate: string): Promise<HaulbookBooking[]> {
    return (await this.read({ method: 'GET', path: '/bookings', query: { account_id: accountId, pickup_date: pickupDate } })) as HaulbookBooking[];
  }

  /**
   * Single POST attempt, except that a 429 is retried after Retry-After:
   * a 429 means the request was rejected before processing, so repeating it is safe.
   * 503 is thrown as an ambiguous HaulbookError for the caller to reconcile.
   */
  async createBooking(booking: NewBooking): Promise<{ booking_id: string; status: string }> {
    for (let attempt = 1; ; attempt++) {
      const res = await this.transport({ method: 'POST', path: '/bookings', body: booking });
      if (res.status === 201) return res.body as { booking_id: string; status: string };
      const err = toError(res);
      if (err.status === 429 && attempt < this.maxReadAttempts && (err.retryAfterSeconds ?? 0) <= this.maxRetryAfter) {
        this.log(`Haulbook rate limit (429). Waiting ${err.retryAfterSeconds}s before sending again.`);
        await this.sleep((err.retryAfterSeconds ?? 1) * 1000);
        continue;
      }
      throw err;
    }
  }

  private async read(req: HttpRequest): Promise<unknown> {
    for (let attempt = 1; ; attempt++) {
      const res = await this.transport(req);
      if (res.status === 200) return res.body;
      const err = toError(res);
      const retryable = err.status === 429 || err.status === 503;
      if (!retryable || attempt >= this.maxReadAttempts) throw err;
      const waitS = err.status === 429 ? err.retryAfterSeconds ?? 1 : 2 ** (attempt - 1);
      if (waitS > this.maxRetryAfter) throw err;
      this.log(`Haulbook ${err.status} on ${req.method} ${req.path}. Retrying in ${waitS}s.`);
      await this.sleep(waitS * 1000);
    }
  }
}

function toError(res: HttpResponse): HaulbookError {
  const body = (res.body ?? {}) as { field?: string; message?: string };
  const ra = Number(res.headers['retry-after']);
  return new HaulbookError(res.status, body.message ?? `HTTP ${res.status}`, body.field, Number.isFinite(ra) ? ra : undefined);
}

/** Real HTTP transport for when the Haulbook sandbox is reachable. Not used in v1. */
export function httpTransport(baseUrl: string, token: string): Transport {
  return async (req) => {
    const url = new URL(baseUrl.replace(/\/$/, '') + req.path);
    for (const [k, v] of Object.entries(req.query ?? {})) url.searchParams.set(k, v);
    const r = await fetch(url, {
      method: req.method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
    });
    const text = await r.text();
    let body: unknown = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = { message: text }; }
    return { status: r.status, headers: Object.fromEntries(r.headers.entries()), body };
  };
}
