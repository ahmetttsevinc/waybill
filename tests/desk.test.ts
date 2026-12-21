// What a dispatcher can and cannot do, checked at the desk rather than in the buttons.
import { beforeEach, describe, expect, it } from 'vitest';
import { ACCOUNTS, DISPATCH_DAY, EXISTING_BOOKINGS, INBOX } from '../src/demo/data.js';
import { READINGS } from '../src/demo/readings.js';
import { Desk } from '../src/engine/desk.js';
import { HaulbookClient } from '../src/engine/haulbook/client.js';
import { MockHaulbook } from '../src/engine/haulbook/mock.js';
import { StateStore, emptyState } from '../src/engine/store.js';

let mock: MockHaulbook, store: StateStore, desk: Desk;
const posts = () => mock.requestLog.filter((r) => r.method === 'POST').length;
const req = (id: string, n = 0) => desk.email(id)!.requests[n];
const book = (id: string, n = 0, tick = false) => desk.approve(id, n, req(id, n).proposed_booking, tick);

beforeEach(async () => {
  mock = new MockHaulbook({ accounts: structuredClone(ACCOUNTS), bookings: EXISTING_BOOKINGS, rateLimitPerMinute: 1000 });
  store = new StateStore();
  desk = new Desk({ store, mock, client: new HaulbookClient((r) => mock.handle(r), { sleep: async () => {} }), accounts: ACCOUNTS, inbox: INBOX, today: DISPATCH_DAY,
    extract: async (e) => ({ extraction: structuredClone(READINGS[e.id]), model: 'recorded', extracted_at: 'now' }) });
  await desk.readInbox();
});

describe('booking', () => {
  it('reading the inbox books nothing', () => expect(posts()).toBe(0));
  it('books once, however often it is clicked', async () => {
    await Promise.all([book('email-01'), book('email-01')]);
    await book('email-01');
    expect(posts()).toBe(1);
    expect(req('email-01').booking!.state).toMatchObject({ state: 'booked', booking_id: 'HB-2027-0036' });
  });
  it.each(['email-04', 'email-06', 'email-07', 'email-08', 'email-05'])('refuses blocked %s', async (id) => {
    await expect(book(id, 0, true)).rejects.toThrow(/Cannot book/);
    expect(posts()).toBe(0);
  });
  it('needs the tick when something needs a check', async () => {
    await expect(book('email-03')).rejects.toThrow(/needs a check/);
    expect((await book('email-03', 0, true)).state.state).toBe('booked');
  });
  it('refuses when the details changed after they were shown', async () => {
    const seen = req('email-01').proposed_booking;
    await desk.edit('email-01', 0, { pallets: 20 });
    await expect(desk.approve('email-01', 0, seen, true)).rejects.toThrow(/changed since/);
    expect(posts()).toBe(0);
  });
  it('a timeout that saved the booking gives one truck, with its real number', async () => {
    desk.injectFault('503_saved');
    expect((await book('email-01')).state).toMatchObject({ state: 'booked', booking_id: 'HB-2027-0036' });
    expect(posts()).toBe(1);
  });
  it('a booking cut off by closing the page is never shown as booked', () => {
    const s = emptyState();
    s.records['email-01#0'] = { key: 'email-01#0', booking: null, state: { state: 'in_progress', at: '' }, log: [] };
    expect(new StateStore(s).get('email-01#0').state.state).toBe('unknown');
  });
});

describe('editing and undo', () => {
  it('filling in missing details re-runs the rules and asks for the tick', async () => {
    await desk.edit('email-05', 0, { weight_kg: '4.950', delivery_date: '2027-01-14' });
    expect(req('email-05')).toMatchObject({ outcome: 'needs_check', can_approve: true });
    expect(req('email-05').proposed_booking!.cargo.weight_kg).toBe(4950);
    expect((await book('email-05', 0, true)).state.state).toBe('booked');
  });
  it('a blocked request cannot be edited into passing', async () => {
    await expect(desk.edit('email-06', 0, { weight_kg: 24000 })).rejects.toThrow(/cannot be edited/);
  });
  it('an edit over the limit is blocked by the same rule', async () => {
    await desk.edit('email-01', 0, { weight_kg: 26000 });
    expect(req('email-01').outcome).toBe('escalate');
  });
  it.each(['8.4', '8,40', 'about 8t'])('refuses the ambiguous weight "%s"', async (w) => {
    await expect(desk.edit('email-01', 0, { weight_kg: w })).rejects.toThrow(/whole kilograms/);
  });
  it('"Don\'t book" holds until it is reopened with a reason', async () => {
    desk.reject('email-01', 0, 'Customer called');
    await expect(book('email-01')).rejects.toThrow(/Reopen it first/);
    await expect(desk.reopen('email-01', 0, ' ')).rejects.toThrow(/reason/);
    await desk.reopen('email-01', 0, 'They called back');
    expect((await book('email-01')).state.state).toBe('booked');
  });
  it('writes every action to the audit trail', async () => {
    desk.reject('email-01', 0, 'x'); await desk.reopen('email-01', 0, 'y'); await book('email-01');
    expect(desk.audit.map((a) => a.action)).toEqual(['Read inbox', 'Marked as not booked', 'Reopened', 'Clicked book', 'Booking result']);
  });
});
