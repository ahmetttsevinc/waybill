// Dispatcher edits: fill in missing values or correct what the agent read.
// Edited values are marked source "dispatcher" and every rule runs again on them.
// Edits never override a block: requests the agent escalated cannot be edited.

import { isValidIsoDate } from './rules/normalize.js';
import type { EditableField, Extraction, FieldEdits, Outcome } from './types.js';
import { EDITABLE_FIELDS } from './types.js';

/** Only these agent outcomes can be edited. Escalations, duplicates, change requests and non-bookings cannot. */
export const EDITABLE_OUTCOMES: Outcome[] = ['ready_to_book', 'needs_check', 'ask_customer'];

export const FIELD_LABEL: Record<EditableField, string> = {
  pickup_address: 'pickup address', pickup_date: 'pickup date', pickup_time_window: 'pickup time',
  delivery_address: 'delivery address', delivery_date: 'delivery date', cargo_description: 'cargo',
  pallets: 'pallets', weight_kg: 'gross weight', po_number: 'customer ref / PO',
};

/** Checks and normalises raw input. Returns the clean edits, or an error per bad field. */
export function validateEdits(raw: unknown): { edits: FieldEdits; errors: string[] } {
  const edits: FieldEdits = {};
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return { edits, errors: ['No fields given.'] };
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(EDITABLE_FIELDS as readonly string[]).includes(k)) { errors.push(`"${k}" cannot be edited.`); continue; }
    const field = k as EditableField;
    const s = v === null || v === undefined ? '' : String(v).trim();
    if (s === '') { edits[field] = null; continue; }
    if (field === 'pickup_date' || field === 'delivery_date') {
      if (!isValidIsoDate(s)) errors.push(`${FIELD_LABEL[field]}: use a real date as YYYY-MM-DD.`);
      else edits[field] = s;
    } else if (field === 'pallets') {
      const n = Number(s);
      if (!Number.isInteger(n) || n <= 0 || n > 60) errors.push('pallets: enter a whole number between 1 and 60.');
      else edits[field] = n;
    } else if (field === 'weight_kg') {
      // Whole kilograms only. "8.400" and "8,400" are thousands separators (as Dutch/German emails write them), so 8400 kg.
      // Anything else with a separator (e.g. "8.4", "8,40") is ambiguous and refused, never guessed.
      const compact = s.replace(/\s|kg$/gi, '');
      const digits = /^\d{1,3}([.,]\d{3})+$/.test(compact) ? compact.replace(/[.,]/g, '') : compact;
      const n = /^\d+$/.test(digits) ? Number(digits) : NaN;
      if (!Number.isFinite(n) || n <= 0) errors.push(`gross weight: "${s}" is not clear. Enter whole kilograms without decimals, e.g. 8400.`);
      else edits[field] = n;
    } else {
      if (s.length > 300) errors.push(`${FIELD_LABEL[field]}: too long.`);
      else edits[field] = s;
    }
  }
  if (!Object.keys(edits).length && !errors.length) errors.push('No fields given.');
  return { edits, errors };
}

/** Returns a copy of the extraction with the dispatcher's values applied per request index. */
export function applyEdits(extraction: Extraction, edits: Record<string, FieldEdits> | undefined): Extraction {
  if (!edits || !Object.keys(edits).length) return extraction;
  const x = structuredClone(extraction);
  for (const [idx, fields] of Object.entries(edits)) {
    const req = x.requests[Number(idx)];
    if (!req) continue;
    for (const [k, v] of Object.entries(fields)) {
      (req as unknown as Record<string, unknown>)[k] = { value: v, source: 'dispatcher', quote: null };
    }
  }
  return x;
}
