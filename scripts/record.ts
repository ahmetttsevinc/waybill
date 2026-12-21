// Reads the demo inbox with the live model and compares the values with the recorded readings.
// Usage: ANTHROPIC_API_KEY=... npm run record
import { INBOX } from '../src/demo/data.js';
import { READINGS } from '../src/demo/readings.js';
import { DEFAULT_MODEL, extractEmail } from './extract.js';

if (!process.env.ANTHROPIC_API_KEY) { console.error('Set ANTHROPIC_API_KEY first.'); process.exit(1); }
const KEYS = ['pickup_address', 'pickup_date', 'delivery_address', 'delivery_date', 'pallets', 'weight_kg', 'po_number'] as const;
let differences = 0;
for (const email of INBOX) {
  const live = await extractEmail(email);
  const want = READINGS[email.id];
  const diff: string[] = [];
  if (live.is_booking_request !== want.is_booking_request) diff.push(`is_booking_request: ${live.is_booking_request}`);
  if (live.request_type !== want.request_type) diff.push(`request_type: ${live.request_type}`);
  if (want.requests.length && live.requests.length !== want.requests.length) diff.push(`trucks: ${live.requests.length}`);
  want.requests.forEach((r, i) => KEYS.forEach((k) => { const v = live.requests[i]?.[k].value ?? null; if (v !== r[k].value) diff.push(`${k}: live "${v}", recorded "${r[k].value}"`); }));
  differences += diff.length;
  console.log(`${diff.length ? 'DIFF' : 'same'}  ${email.id}  ${email.subject}${diff.map((d) => `\n      ${d}`).join('')}`);
}
console.log(`\n${DEFAULT_MODEL}: ${differences} difference(s) across ${INBOX.length} emails.`);
