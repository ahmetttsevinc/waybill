// One expected outcome per demo email, plus the edges of each rule.
import { describe, expect, it } from 'vitest';
import { ACCOUNTS, DISPATCH_DAY, EXISTING_BOOKINGS, INBOX } from '../src/demo/data.js';
import { READINGS } from '../src/demo/readings.js';
import { canApprove, decideEmail } from '../src/engine/rules/decide.js';
import { sameAddress } from '../src/engine/rules/normalize.js';
import type { Extraction, HaulbookBooking, InboxEmail } from '../src/engine/types.js';

const inbox = Object.fromEntries(INBOX.map((e) => [e.id, e]));
const decide = (id: string, x: Extraction = READINGS[id], bookings: HaulbookBooking[] = EXISTING_BOOKINGS, email: InboxEmail = inbox[id]) =>
  decideEmail({ email, extraction: x, accounts: ACCOUNTS, today: DISPATCH_DAY, existingFor: (a, d) => bookings.filter((b) => b.account_id === a && b.pickup.date === d) });
const change = (id: string, fn: (x: Extraction) => void) => { const x = structuredClone(READINGS[id]); fn(x); return x; };
const rule = (d: ReturnType<typeof decide>[number], name: string) => d.rules.find((r) => r.rule === name)!;

describe('the demo inbox', () => {
  it.each([
    ['email-01', ['ready_to_book']], ['email-02', ['ready_to_book', 'ready_to_book']], ['email-03', ['needs_check']],
    ['email-04', ['escalate']], ['email-05', ['ask_customer']], ['email-06', ['escalate']], ['email-07', ['escalate']],
    ['email-08', ['already_booked']], ['email-09', ['ready_to_book']], ['email-10', ['not_a_booking']],
    ['email-11', ['change_request']], ['email-12', ['ready_to_book']],
  ])('%s: %j', (id, want) => {
    const ds = decide(id);
    expect(ds.map((d) => d.outcome)).toEqual(want);
    for (const d of ds) expect(canApprove(d)).toBe(d.outcome === 'ready_to_book' || d.outcome === 'needs_check');
  });

  it('every recorded quote really appears in its source email', () => {
    for (const x of Object.values(READINGS)) for (const r of x.requests) for (const f of [...Object.values(r).flat()] as { source: string | null; quote: string | null }[]) {
      if (f.quote && f.source !== 'attachment') {
        const body = inbox[x.email_id].body;
        expect(body, `${x.email_id}: ${f.quote}`).toContain(f.quote);
        if (f.source === 'email_body') expect(body.split('\n>')[0], `${x.email_id}: ${f.quote}`).toContain(f.quote);
      }
    }
  });

  it('carries notes and references into the booking', () => {
    expect(decide('email-01')[0].proposed_booking!.notes).toMatch(/Tail lift.*TB-20714/);
    expect(decide('email-03')[0].proposed_booking!.notes).toContain('NF-5582');
  });
  it('gives the reason for each block', () => {
    expect(rule(decide('email-04')[0], 'dangerous_goods').detail).toMatch(/UN 3171/);
    expect(rule(decide('email-06')[0], 'weight_limit').detail).toMatch(/26,800/);
    expect(rule(decide('email-07')[0], 'account_active').detail).toMatch(/credit hold/);
    expect(decide('email-08')[0].duplicate_of).toBe('HB-2027-0031');
  });
});

describe('rule edges', () => {
  it('24,000 kg fits, 24,001 kg does not', () => {
    expect(decide('email-01', change('email-01', (x) => { x.requests[0].weight_kg.value = 24000; }))[0].outcome).toBe('ready_to_book');
    expect(decide('email-01', change('email-01', (x) => { x.requests[0].weight_kg.value = 24001; }))[0].outcome).toBe('escalate');
  });
  it('dangerous goods block if either the keyword scan or the reading finds them', () => {
    expect(decide('email-01', change('email-01', (x) => { x.hazmat_mentions = ['aerosol cans']; }))[0].outcome).toBe('escalate');
    expect(decide('email-01', undefined, undefined, { ...inbox['email-01'], body: '3 pallets, ADR class 3' })[0].outcome).toBe('escalate');
    expect(rule(decide('email-09')[0], 'dangerous_goods').status).toBe('pass'); // "non-hazardous"
  });
  it('impossible or past dates go back to the customer', () => {
    expect(decide('email-01', change('email-01', (x) => { x.requests[0].delivery_date.value = '2027-01-12'; }))[0].outcome).toBe('ask_customer');
    expect(decide('email-01', change('email-01', (x) => { x.requests[0].pickup_date.value = '2027-01-08'; }))[0].outcome).toBe('ask_customer');
  });
  it('an unknown sender with a lookalike name is never booked', () => {
    const [d] = decide('email-12', change('email-12', (x) => { x.customer_company_name = 'Nordlicht'; }), undefined, { ...inbox['email-12'], from: 'someone@mail.example' });
    expect(d.outcome).toBe('needs_check');
    expect(canApprove(d)).toBe(false);
  });
  it('same route and day with other cargo is a question, not a second truck', () => {
    expect(decide('email-08', change('email-08', (x) => { x.requests[0].pallets.value = 6; x.requests[0].weight_kg.value = 5000; }))[0].outcome).toBe('needs_check');
  });
  it('matches addresses across spellings', () => {
    expect(sameAddress('Lagerstr. 28, 20357 Hamburg', 'Lagerstrasse 28, 20357 Hamburg, DE')).toBe(true);
    expect(sameAddress('Lagerstrasse 28, 20357 Hamburg', 'Lagerstrasse 30, 20357 Hamburg')).toBe(false);
  });
});
