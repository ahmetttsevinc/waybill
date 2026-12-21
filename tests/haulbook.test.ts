import { beforeEach, describe, expect, it } from 'vitest';
import { ACCOUNTS, EXISTING_BOOKINGS } from '../src/demo/data.js';
import { HaulbookClient, HaulbookError } from '../src/engine/haulbook/client.js';
import { MockHaulbook } from '../src/engine/haulbook/mock.js';
import type { NewBooking } from '../src/engine/types.js';

const validBooking = (): NewBooking => ({
  account_id: 'HB-A1004',
  pickup: { address: 'Kanaalweg 112, 3526 KM Utrecht, NL', date: '2027-01-14', time_window: '08:00-12:00' },
  delivery: { address: 'Aachener Strasse 512, 50933 Cologne, DE', date: '2027-01-15' },
  cargo: { description: 'Boxed soap', pallets: 12, weight_kg: 8400 },
  notes: 'Tail lift required at delivery.',
});

let mock: MockHaulbook;
let client: HaulbookClient;
let sleeps: number[];

beforeEach(() => {
  mock = new MockHaulbook({ accounts: structuredClone(ACCOUNTS), bookings: structuredClone(EXISTING_BOOKINGS) });
  sleeps = [];
  client = new HaulbookClient((r) => mock.handle(r), { sleep: async (ms) => void sleeps.push(ms) });
});

describe('Haulbook mock + client (docs/haulbook-api.md)', () => {
  it('POST returns 201 with the next booking id', async () => {
    const res = await client.createBooking(validBooking());
    expect(res).toEqual({ booking_id: 'HB-2027-0036', status: 'confirmed' });
    expect(await client.listBookings('HB-A1004', '2027-01-14')).toHaveLength(1);
  });

  it('has no idempotency: same body twice creates two bookings', async () => {
    await client.createBooking(validBooking());
    await client.createBooking(validBooking());
    expect(await client.listBookings('HB-A1004', '2027-01-14')).toHaveLength(2);
  });

  it.each([
    ['missing field', (b: NewBooking) => { (b.cargo as any).weight_kg = undefined; }, 'cargo.weight_kg'],
    ['delivery before pickup', (b: NewBooking) => { b.delivery.date = '2027-01-12'; }, 'delivery.date'],
    ['over 24,000 kg', (b: NewBooking) => { b.cargo.weight_kg = 25400; }, 'cargo.weight_kg'],
  ])('400 on %s', async (_name, mutate, field) => {
    const b = validBooking();
    mutate(b);
    const err = await client.createBooking(b).catch((e) => e);
    expect(err).toBeInstanceOf(HaulbookError);
    expect(err.status).toBe(400);
    expect(err.field).toBe(field);
    expect(mock.bookings).toHaveLength(EXISTING_BOOKINGS.length);
  });

  it('time window is optional', async () => {
    const b = validBooking();
    delete b.pickup.time_window;
    await expect(client.createBooking(b)).resolves.toHaveProperty('booking_id');
  });

  it('429 on POST waits Retry-After, then succeeds once', async () => {
    mock.injectFault({ kind: '429', retryAfterSeconds: 7 });
    await client.createBooking(validBooking());
    expect(sleeps).toEqual([7000]);
    expect(mock.bookings).toHaveLength(EXISTING_BOOKINGS.length + 1);
  });

  it('real rate limit: 21st request in a minute gets 429 with Retry-After', async () => {
    let t = 0;
    mock = new MockHaulbook({ accounts: structuredClone(ACCOUNTS), bookings: [], now: () => t });
    for (let i = 0; i < 20; i++) expect((await mock.handle({ method: 'GET', path: '/accounts', query: { query: 'x' } })).status).toBe(200);
    const res = await mock.handle({ method: 'GET', path: '/accounts', query: { query: 'x' } });
    expect(res.status).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    t = 60_000;
    expect((await mock.handle({ method: 'GET', path: '/accounts', query: { query: 'x' } })).status).toBe(200);
  });

  it('503 saved: caller gets an ambiguous error but the booking exists', async () => {
    mock.injectFault({ kind: '503_saved' });
    const err = await client.createBooking(validBooking()).catch((e) => e);
    expect(err.ambiguous).toBe(true);
    expect(await client.listBookings('HB-A1004', '2027-01-14')).toHaveLength(1);
  });

  it('503 not saved: caller gets an ambiguous error and nothing exists', async () => {
    mock.injectFault({ kind: '503_not_saved' });
    const err = await client.createBooking(validBooking()).catch((e) => e);
    expect(err.ambiguous).toBe(true);
    expect(await client.listBookings('HB-A1004', '2027-01-14')).toHaveLength(0);
  });

  it('POST is never retried on 503 by the client', async () => {
    mock.injectFault({ kind: '503_saved' });
    await client.createBooking(validBooking()).catch(() => {});
    expect(mock.requestLog.filter((r) => r.method === 'POST')).toHaveLength(1);
  });

  it('GET retries on 503 (safe to repeat)', async () => {
    mock.injectFault({ kind: '503_not_saved' }, 'any');
    expect(await client.listBookings('HB-A1004', '2027-01-13')).toHaveLength(1);
    expect(sleeps).toHaveLength(1);
  });

  it('account search is partial and includes held/inactive accounts (the name trap)', async () => {
    const res = await client.searchAccounts('nordlicht');
    expect(res.map((a) => [a.account_id, a.status])).toEqual([
      ['HB-A1011', 'active'],
      ['HB-A1012', 'credit_hold'],
    ]);
  });

  it('client paces itself under the limit instead of triggering 429', async () => {
    let t = 0;
    mock = new MockHaulbook({ accounts: structuredClone(ACCOUNTS), bookings: [], now: () => t });
    const waits: number[] = [];
    const paced = new HaulbookClient((r) => mock.handle(r), { requestsPerMinute: 18, now: () => t, sleep: async (ms) => { waits.push(ms); t += ms; } });
    for (let i = 0; i < 25; i++) await paced.searchAccounts('x');
    expect(mock.requestLog.every((r) => r.status === 200)).toBe(true);
    expect(waits.length).toBeGreaterThan(0);
  });
});
