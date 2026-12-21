import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryRecordStore, approveAndBook, reject } from '../src/engine/booking.js';
import { ACCOUNTS, EXISTING_BOOKINGS } from '../src/demo/data.js';
import { HaulbookClient } from '../src/engine/haulbook/client.js';
import { MockHaulbook } from '../src/engine/haulbook/mock.js';
import type { NewBooking } from '../src/engine/types.js';

const booking = (): NewBooking => ({
  account_id: 'HB-A1004',
  pickup: { address: 'Kanaalweg 112, 3526 KM Utrecht, NL', date: '2027-01-14', time_window: '08:00-12:00' },
  delivery: { address: 'Aachener Strasse 512, 50933 Cologne, DE', date: '2027-01-15' },
  cargo: { description: 'Boxed soap', pallets: 12, weight_kg: 8400 },
  notes: 'Tail lift required at delivery.',
});

let mock: MockHaulbook;
let client: HaulbookClient;
let store: MemoryRecordStore;
const posts = () => mock.requestLog.filter((r) => r.method === 'POST').length;
const bookingsFor = () => mock.bookings.filter((b) => b.account_id === 'HB-A1004' && b.pickup.date === '2027-01-14');

beforeEach(() => {
  mock = new MockHaulbook({ accounts: structuredClone(ACCOUNTS), bookings: structuredClone(EXISTING_BOOKINGS) });
  client = new HaulbookClient((r) => mock.handle(r), { sleep: async () => {} });
  store = new MemoryRecordStore();
});

describe('approve → book', () => {
  it('happy path: booked only with the id Haulbook returned', async () => {
    const rec = await approveAndBook('email-01#0', booking(), { client, store });
    expect(rec.state).toMatchObject({ state: 'booked', booking_id: 'HB-2027-0036' });
    expect(posts()).toBe(1);
  });

  it('approving twice does not create a second truck', async () => {
    await approveAndBook('email-01#0', booking(), { client, store });
    const again = await approveAndBook('email-01#0', booking(), { client, store });
    expect(again.state).toMatchObject({ state: 'booked', booking_id: 'HB-2027-0036' });
    expect(posts()).toBe(1);
    expect(bookingsFor()).toHaveLength(1);
  });

  it('two concurrent clicks post only once', async () => {
    const [a, b] = await Promise.all([
      approveAndBook('email-01#0', booking(), { client, store }),
      approveAndBook('email-01#0', booking(), { client, store }),
    ]);
    expect(posts()).toBe(1);
    expect([a.state.state, b.state.state]).toContain('booked');
    expect(bookingsFor()).toHaveLength(1);
  });

  it('503 but saved: lookup finds it, no second POST, shows the real id', async () => {
    mock.injectFault({ kind: '503_saved' });
    const rec = await approveAndBook('email-01#0', booking(), { client, store });
    expect(rec.state).toMatchObject({ state: 'booked', booking_id: 'HB-2027-0036' });
    expect(posts()).toBe(1);
    expect(bookingsFor()).toHaveLength(1);
    expect(rec.log.map((l) => l.result).join(' ')).toMatch(/saved despite the 503/);
  });

  it('503 not saved: lookup finds nothing, one safe retry succeeds', async () => {
    mock.injectFault({ kind: '503_not_saved' });
    const rec = await approveAndBook('email-01#0', booking(), { client, store });
    expect(rec.state.state).toBe('booked');
    expect(posts()).toBe(2);
    expect(bookingsFor()).toHaveLength(1);
  });

  it('503 twice, nothing saved: failed (not booked), retry is safe', async () => {
    mock.injectFault({ kind: '503_not_saved' });
    mock.injectFault({ kind: '503_not_saved' });
    const rec = await approveAndBook('email-01#0', booking(), { client, store });
    expect(rec.state).toMatchObject({ state: 'failed', retry_safe: true });
    expect(bookingsFor()).toHaveLength(0);
  });

  /** Client whose GETs fail with 503 once a POST has been sent (Haulbook down mid-sync). */
  const flakyAfterPost = () => {
    let posted = false;
    return new HaulbookClient(async (r) => {
      if (r.method === 'POST') posted = true;
      else if (posted) return { status: 503, headers: {}, body: { message: 'down' } };
      return mock.handle(r);
    }, { sleep: async () => {} });
  };

  it('503 and the lookup also fails: unknown, never "booked"', async () => {
    mock.injectFault({ kind: '503_saved' });
    const rec = await approveAndBook('email-01#0', booking(), { client: flakyAfterPost(), store });
    expect(rec.state.state).toBe('unknown');
    expect(posts()).toBe(1);
  });

  it('after "unknown", approving again checks first and reconciles instead of posting', async () => {
    mock.injectFault({ kind: '503_saved' });
    const first = await approveAndBook('email-01#0', booking(), { client: flakyAfterPost(), store });
    expect(first.state.state).toBe('unknown');
    const rec = await approveAndBook('email-01#0', booking(), { client, store });
    expect(rec.state).toMatchObject({ state: 'booked', booking_id: 'HB-2027-0036' });
    expect(posts()).toBe(1);
    expect(bookingsFor()).toHaveLength(1);
  });

  it('existing matching booking in Haulbook: nothing is posted', async () => {
    const b = booking();
    b.account_id = 'HB-A1036';
    b.pickup = { address: 'Havnegade 41, 8000 Aarhus', date: '2027-01-12' };
    b.delivery = { address: 'Lagerstr. 28, 20357 Hamburg', date: '2027-01-13' };
    b.cargo = { description: 'Planed spruce boards', pallets: 18, weight_kg: 15300 };
    const rec = await approveAndBook('email-08#0', b, { client, store });
    expect(rec.state).toMatchObject({ state: 'duplicate_found', booking_id: 'HB-2027-0031' });
    expect(posts()).toBe(0);
  });

  it('400 from Haulbook: failed, not retried', async () => {
    const b = booking();
    b.cargo.weight_kg = 30000;
    const rec = await approveAndBook('x#0', b, { client, store });
    expect(rec.state).toMatchObject({ state: 'failed', retry_safe: false });
    expect(rec.state.state === 'failed' && rec.state.detail).toMatch(/weight_kg/);
    expect(posts()).toBe(1);
  });

  it('429 once: waits and succeeds', async () => {
    mock.injectFault({ kind: '429', retryAfterSeconds: 3 });
    const rec = await approveAndBook('email-01#0', booking(), { client, store });
    expect(rec.state.state).toBe('booked');
    expect(bookingsFor()).toHaveLength(1);
  });

  it('"Don\'t book" is final: a later approve does not post', async () => {
    reject('email-01#0', booking(), 'customer cancelled by phone', store);
    const rec = await approveAndBook('email-01#0', booking(), { client, store });
    expect(rec.state.state).toBe('rejected');
    expect(posts()).toBe(0);
  });

  it('account put on credit hold after the agent ran: not booked, escalate', async () => {
    mock.accounts.find((a) => a.account_id === 'HB-A1004')!.status = 'credit_hold';
    const rec = await approveAndBook('email-01#0', booking(), { client, store }, { companyName: 'Tallow & Birch Soapworks BV' });
    expect(rec.state).toMatchObject({ state: 'failed', retry_safe: false });
    expect(rec.state.state === 'failed' && rec.state.detail).toMatch(/credit hold.*Ines/);
    expect(posts()).toBe(0);
  });

  it('account still active: re-check passes and books', async () => {
    const rec = await approveAndBook('email-01#0', booking(), { client, store }, { companyName: 'Tallow & Birch Soapworks BV' });
    expect(rec.state.state).toBe('booked');
    expect(rec.log[0].result).toMatch(/still active/);
  });
});
