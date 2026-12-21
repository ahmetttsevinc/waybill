// The dispatch rules (docs/dispatch-rules.md) as plain functions. No LLM here: every check is
// deterministic, unit-tested, and produces a reason a dispatcher can read.

import type { Account, ExtractedRequest, Extraction, InboxEmail, NewBooking, HaulbookBooking, RuleResult } from '../types.js';
import { emailAddress, hasCountry, isValidIsoDate, normalizeText, normalizeTimeWindow, sameAddress } from './normalize.js';

export const MAX_WEIGHT_KG = 24_000;
export const SENIOR_DISPATCHER = { name: 'Ines Duarte', id: 'ines@larkspur.example' };

export interface RuleContext {
  email: InboxEmail;
  extraction: Extraction;
  request: ExtractedRequest;
  accounts: Account[];
  /** Existing confirmed bookings for the matched account on the requested pickup date (from Haulbook). */
  existingBookings: HaulbookBooking[];
  /** The date the inbox was received; pickups before this are rejected. */
  today: string;
}

// ---------- Rule 1: account ----------

export interface AccountMatch {
  account: Account | null;
  how: 'sender_email' | 'sender_domain' | 'company_name' | null;
  result: RuleResult;
}

export function matchAccount(email: InboxEmail, extraction: Extraction, accounts: Account[]): AccountMatch {
  const label = 'Customer matched to a Haulbook account';
  const sender = emailAddress(email.from);
  const byEmail = accounts.filter((a) => a.contact_email.toLowerCase() === sender);
  if (byEmail.length === 1) {
    const a = byEmail[0];
    return { account: a, how: 'sender_email', result: { rule: 'account_match', label, status: 'pass', sop: 'Rule 1', detail: `Sender ${sender} is the contact for ${a.company_name} (${a.account_id}).` } };
  }

  const name = extraction.customer_company_name ? normalizeText(extraction.customer_company_name) : '';
  const byName = name ? accounts.filter((a) => normalizeText(a.company_name) === name) : [];
  const domain = sender.split('@')[1] ?? '';
  const byDomain = accounts.filter((a) => a.contact_email.toLowerCase().endsWith(`@${domain}`));

  // Name and domain agree on exactly one account: good enough, but flagged for a look.
  const agreed = byName.filter((a) => byDomain.includes(a));
  const pick = agreed.length === 1 ? agreed[0] : byName.length === 1 && byDomain.length === 0 ? byName[0] : byDomain.length === 1 && byName.length === 0 ? byDomain[0] : null;
  if (pick) {
    const how = agreed.length === 1 || byName.length === 1 ? 'company_name' : 'sender_domain';
    return { account: pick, how, result: { rule: 'account_match', label, status: 'warn', sop: 'Rule 1', detail: `Sender ${sender} is not the account contact (${pick.contact_email}). Matched ${pick.company_name} (${pick.account_id}) by ${how === 'company_name' ? 'company name' : 'email domain'}. Confirm this is the right customer.` } };
  }

  const similar = accounts.filter((a) => name && (normalizeText(a.company_name).includes(name.split(' ')[0]) || name.includes(normalizeText(a.company_name).split(' ')[0])));
  const hint = similar.length ? ` Similar accounts: ${similar.map((a) => `${a.company_name} (${a.account_id}, ${a.status})`).join('; ')}.` : '';
  return { account: null, how: null, result: { rule: 'account_match', label, status: 'fail', sop: 'Rule 1', detail: `Could not match sender ${sender}${extraction.customer_company_name ? ` / "${extraction.customer_company_name}"` : ''} to exactly one account.${hint}` } };
}

export function checkAccountStatus(account: Account | null): RuleResult {
  const label = 'Account is active (not on credit hold or inactive)';
  if (!account) return { rule: 'account_active', label, status: 'fail', sop: 'Rule 1', detail: 'No account matched, so status cannot be checked.' };
  if (account.status === 'active') return { rule: 'account_active', label, status: 'pass', sop: 'Rule 1', detail: `${account.account_id} is active.` };
  const why = account.status === 'credit_hold' ? 'on credit hold (finance has paused new bookings)' : account.status === 'inactive' ? 'inactive' : `status "${account.status}"`;
  return { rule: 'account_active', label, status: 'fail', sop: 'Rule 1', detail: `${account.company_name} (${account.account_id}) is ${why}. Do not book; escalate to ${SENIOR_DISPATCHER.name}.` };
}

// ---------- Rule 2/3: required details ----------

export const REQUIRED_FIELDS: { key: keyof ExtractedRequest; label: string; question: string }[] = [
  { key: 'pickup_address', label: 'pickup address', question: 'What is the full pickup address (street, postcode, city)?' },
  { key: 'pickup_date', label: 'pickup date', question: 'Which date should we collect the goods?' },
  { key: 'delivery_address', label: 'delivery address', question: 'What is the full delivery address (street, postcode, city)?' },
  { key: 'delivery_date', label: 'delivery date', question: 'On which date should the goods be delivered?' },
  { key: 'cargo_description', label: 'cargo description', question: 'What goods are we moving?' },
  { key: 'pallets', label: 'pallet count', question: 'How many pallets are there?' },
  { key: 'weight_kg', label: 'gross weight (kg)', question: 'What is the total gross weight in kg?' },
];

export function missingFields(req: ExtractedRequest) {
  return REQUIRED_FIELDS.filter((f) => {
    const v = (req[f.key] as { value: unknown }).value;
    return v === null || v === undefined || v === '' || (typeof v === 'number' && !(v > 0));
  });
}

export function checkRequiredFields(req: ExtractedRequest): RuleResult {
  const missing = missingFields(req);
  const label = 'All required booking details present';
  if (missing.length === 0) return { rule: 'required_fields', label, status: 'pass', sop: 'Rule 2', detail: 'Pickup, delivery, cargo, pallets and weight are all given.' };
  return { rule: 'required_fields', label, status: 'fail', sop: 'Rule 2–3', detail: `Missing: ${missing.map((m) => m.label).join(', ')}. Do not guess; ask the customer.` };
}

export function checkDates(req: ExtractedRequest, today: string): RuleResult {
  const label = 'Dates valid (YYYY-MM-DD, delivery on or after pickup)';
  const p = req.pickup_date.value;
  const d = req.delivery_date.value;
  if (!p || !d) return { rule: 'dates', label, status: 'fail', sop: 'Rule 2', detail: 'Pickup or delivery date missing.' };
  if (!isValidIsoDate(p) || !isValidIsoDate(d)) return { rule: 'dates', label, status: 'fail', sop: 'Rule 2', detail: `Date could not be read as a calendar date (pickup "${p}", delivery "${d}").` };
  if (d < p) return { rule: 'dates', label, status: 'fail', sop: 'Rule 2', detail: `Delivery ${d} is before pickup ${p}.` };
  if (p < today) return { rule: 'dates', label, status: 'fail', sop: 'Rule 2', detail: `Pickup ${p} is in the past (inbox date ${today}).` };
  return { rule: 'dates', label, status: 'pass', sop: 'Rule 2', detail: `Pickup ${p}, delivery ${d}.` };
}

// ---------- Rule 4: weight ----------

export function checkWeight(req: ExtractedRequest): RuleResult {
  const label = `Fits one standard truck (≤ ${MAX_WEIGHT_KG.toLocaleString('en-US')} kg)`;
  const w = req.weight_kg.value;
  if (w === null || w === undefined) return { rule: 'weight_limit', label, status: 'warn', sop: 'Rule 4', detail: 'No weight given yet, so truck capacity cannot be checked.' };
  if (w > MAX_WEIGHT_KG) return { rule: 'weight_limit', label, status: 'fail', sop: 'Rule 4', detail: `${w.toLocaleString('en-US')} kg is over the ${MAX_WEIGHT_KG.toLocaleString('en-US')} kg limit for one truck. Escalate to ${SENIOR_DISPATCHER.name}.` };
  return { rule: 'weight_limit', label, status: 'pass', sop: 'Rule 4', detail: `${w.toLocaleString('en-US')} kg gross.` };
}

// ---------- Rule 5: dangerous goods ----------

const HAZMAT_PATTERNS: [RegExp, string][] = [
  [/\bADR\b/, 'ADR'],
  [/\bUN\s?\d{4}\b/, 'UN number'], // uppercase only: French "un 2040" is not a UN code
  [/lithium|li-ion|\bli ion\b/i, 'lithium batteries'],
  [/dangerous goods|\bhazmat\b|hazardous/i, 'dangerous goods'],
  [/flammable|corrosive|explosive|toxic|radioactive|oxidi[sz]|\bclass [1-9]\b/i, 'hazard class wording'],
  [/aerosol|dry ice|compressed gas|gas cylinder|propane|butane|\bsolvents?\b|\bacids?\b|pesticide|fireworks|ammunition|\bbatter(y|ies)\b/i, 'commonly regulated goods'],
];

/** Removes explicit negations ("not hazardous", "non-hazardous", "no dangerous goods") before scanning. */
export function stripHazmatNegations(text: string): string {
  return text.replace(/\b(?:non[- ]?|not\s+|no\s+)(?:hazardous|dangerous(?:\s+goods)?|hazmat|adr)\b/gi, ' ');
}

/** Keyword scan over everything the agent saw, plus whatever the LLM flagged. Either one blocks. */
export function checkDangerousGoods(email: InboxEmail, extraction: Extraction, req: ExtractedRequest): RuleResult {
  const label = 'No dangerous goods (ADR / UN number / lithium)';
  const texts = [email.subject, email.body, req.cargo_description.value ?? '', req.cargo_description.quote ?? '', ...req.handling_notes.map((n) => `${n.value ?? ''} ${n.quote ?? ''}`)];
  const hits = new Set<string>();
  for (const raw of texts) for (const [re, name] of HAZMAT_PATTERNS) {
    const m = stripHazmatNegations(raw).match(re);
    if (m) hits.add(`${name} ("${m[0]}")`);
  }
  const found = [...hits].join(' ').toLowerCase();
  for (const h of extraction.hazmat_mentions) if (!found.includes(h.toLowerCase())) hits.add(`flagged by agent: "${h}"`);
  if (hits.size === 0) return { rule: 'dangerous_goods', label, status: 'pass', sop: 'Rule 5', detail: 'No hazardous goods wording found.' };
  return { rule: 'dangerous_goods', label, status: 'fail', sop: 'Rule 5', detail: `Mentions ${[...hits].join(', ')}. Never book automatically; escalate to ${SENIOR_DISPATCHER.name}.` };
}

// ---------- Rule 6: duplicates ----------

export function checkDuplicate(req: ExtractedRequest, existing: HaulbookBooking[] | null, accountKnown: boolean): { result: RuleResult; duplicateOf: string | null } {
  const label = 'Not already booked in Haulbook';
  if (existing === null && accountKnown && req.pickup_date.value) {
    return { duplicateOf: null, result: { rule: 'no_duplicate', label, status: 'warn', sop: 'Rule 6', detail: 'Haulbook could not be reached to check existing bookings. The check runs again automatically when you book.' } };
  }
  if (!accountKnown || !req.pickup_date.value || existing === null) {
    return { duplicateOf: null, result: { rule: 'no_duplicate', label, status: 'warn', sop: 'Rule 6', detail: 'Could not check existing bookings (account or pickup date unknown).' } };
  }
  const sameRoute = existing.filter(
    (b) => b.status !== 'cancelled' && req.pickup_address.value && req.delivery_address.value &&
      sameAddress(b.pickup.address, req.pickup_address.value) && sameAddress(b.delivery.address, req.delivery_address.value),
  );
  const exact = sameRoute.find((b) => b.cargo.pallets === req.pallets.value && b.cargo.weight_kg === req.weight_kg.value && (!req.delivery_date.value || b.delivery.date === req.delivery_date.value));
  if (exact) {
    return { duplicateOf: exact.booking_id, result: { rule: 'no_duplicate', label, status: 'fail', sop: 'Rule 6', detail: `Same route, date and cargo is already booked as ${exact.booking_id}. Do not book again.` } };
  }
  if (sameRoute.length) {
    const ids = sameRoute.map((b) => `${b.booking_id} (${b.cargo.pallets} pallets, ${b.cargo.weight_kg} kg, delivery ${b.delivery.date})`).join('; ');
    return { duplicateOf: null, result: { rule: 'no_duplicate', label, status: 'warn', sop: 'Rule 6', detail: `Same route and pickup date already booked but cargo/dates differ: ${ids}. Check whether this is a change or an extra truck.` } };
  }
  const others = existing.length ? ` ${existing.length} other booking(s) that day on a different route.` : '';
  return { duplicateOf: null, result: { rule: 'no_duplicate', label, status: 'pass', sop: 'Rule 6', detail: `No matching booking for ${req.pickup_date.value}.${others}` } };
}

// ---------- Rule 3: unclear / conflicting information ----------

export function checkClarity(extraction: Extraction): RuleResult {
  const label = 'Request is unambiguous';
  const issues: string[] = [];
  if (extraction.thread_has_conflicting_versions) issues.push(`Thread contains several versions of this request${extraction.thread_note ? `: ${extraction.thread_note.replace(/\.\s*$/, '')}` : ''}.`);
  issues.push(...extraction.unclear_points);
  if (issues.length === 0) return { rule: 'clarity', label, status: 'pass', sop: 'Rule 3', detail: 'No conflicting or unclear details found.' };
  return { rule: 'clarity', label, status: 'warn', sop: 'Rule 3', detail: issues.join(' ') };
}

export function checkSources(req: ExtractedRequest): RuleResult | null {
  const fromAttachment = Object.entries(req)
    .filter(([, f]) => !Array.isArray(f) && (f as { source: string | null }).source === 'attachment')
    .map(([k]) => k.replace(/_/g, ' '));
  if (req.handling_notes.some((n) => n.source === 'attachment')) fromAttachment.push('handling note');
  const fromOld = Object.entries(req)
    .filter(([, f]) => !Array.isArray(f) && (f as { source: string | null }).source === 'quoted_older_message')
    .map(([k]) => k.replace(/_/g, ' '));
  const byDispatcher = Object.entries(req)
    .filter(([, f]) => !Array.isArray(f) && (f as { source: string | null }).source === 'dispatcher')
    .map(([k]) => k.replace(/_/g, ' ').replace('weight kg', 'gross weight').replace('po number', 'customer ref / PO'));
  if (!fromAttachment.length && !fromOld.length && !byDispatcher.length) return null;
  const parts: string[] = [];
  if (byDispatcher.length) parts.push(`Entered by a dispatcher: ${byDispatcher.join(', ')}. Points raised by the agent below may describe the email before these edits.`);
  if (fromAttachment.length) parts.push(`Read from the attachment: ${fromAttachment.join(', ')}. Compare them with the attachment.`);
  if (fromOld.length) parts.push(`Taken from an older quoted message: ${fromOld.join(', ')}.`);
  return { rule: 'sources', label: 'Values taken from outside the latest email text', status: fromOld.length || byDispatcher.length ? 'warn' : 'pass', detail: parts.join(' ') };
}

/** Addresses go to Haulbook as written, so each must name its country. The agent does not guess one. */
export function checkAddresses(req: ExtractedRequest): RuleResult | null {
  const noCountry = ([['pickup', req.pickup_address.value], ['delivery', req.delivery_address.value]] as const)
    .filter(([, a]) => a && !hasCountry(a)).map(([k, a]) => `${k} address "${a}"`);
  if (!req.pickup_address.value && !req.delivery_address.value) return null;
  const label = 'Addresses include a country';
  if (!noCountry.length) return { rule: 'addresses', label, status: 'pass', detail: 'Pickup and delivery addresses name their country.' };
  return { rule: 'addresses', label, status: 'warn', detail: `No country in the ${noCountry.join(' and ')}. Check it before booking; the agent does not guess the country.` };
}

// ---------- Rule 7: notes ----------

export function composeNotes(req: ExtractedRequest): string {
  // A pickup time that is not a clean "HH:MM-HH:MM" range is kept for the driver here instead of the time_window field.
  const rawTime = req.pickup_time_window.value?.trim();
  const timeNote = rawTime && !normalizeTimeWindow(rawTime) ? [`Pickup time: ${rawTime}.`] : [];
  const parts = [...timeNote, ...req.handling_notes.map((n) => n.value?.trim()).filter((x): x is string => !!x).map((s) => (/[.!?]$/.test(s) ? s : `${s}.`))];
  if (req.po_number.value) parts.push(`Customer ref/PO: ${req.po_number.value}.`);
  return parts.join(' ');
}

export function buildBooking(req: ExtractedRequest, account: Account | null): NewBooking | null {
  if (!account || missingFields(req).length) return null;
  return {
    account_id: account.account_id,
    pickup: {
      address: req.pickup_address.value!,
      date: req.pickup_date.value!,
      ...(normalizeTimeWindow(req.pickup_time_window.value) ? { time_window: normalizeTimeWindow(req.pickup_time_window.value)! } : {}),
    },
    delivery: { address: req.delivery_address.value!, date: req.delivery_date.value! },
    cargo: { description: req.cargo_description.value!, pallets: req.pallets.value!, weight_kg: req.weight_kg.value! },
    notes: composeNotes(req),
  };
}
