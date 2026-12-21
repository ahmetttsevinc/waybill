import type { EmailView, RequestView } from '../engine/desk.js';

export type Tone = 'pink' | 'manila' | 'blue' | 'green' | 'grey';
export interface Status { label: string; tone: Tone }

/** What actually happened in Haulbook always wins over what the agent proposed. */
export function statusOf(r: RequestView): Status {
  const s = r.booking?.state;
  switch (s?.state) {
    case 'booked': return { label: 'Booked', tone: 'green' };
    case 'duplicate_found': return { label: 'Already in Haulbook', tone: 'grey' };
    case 'unknown': return { label: 'Not confirmed', tone: 'manila' };
    case 'failed': return { label: 'Not booked, try again', tone: 'manila' };
    case 'rejected': return { label: 'Marked as not booked', tone: 'grey' };
    case 'in_progress': return { label: 'Booking…', tone: 'blue' };
  }
  switch (r.outcome) {
    case 'ready_to_book': return { label: 'Ready to book', tone: 'blue' };
    case 'needs_check': return { label: 'Needs a check', tone: 'manila' };
    case 'ask_customer': return { label: 'Ask customer', tone: 'manila' };
    case 'change_request': return { label: 'Change by hand', tone: 'manila' };
    case 'escalate': return { label: 'Stopped', tone: 'pink' };
    case 'already_booked': return { label: 'Already booked', tone: 'grey' };
    default: return { label: 'Not a booking', tone: 'grey' };
  }
}

export const GROUPS: { tone: Tone; title: string; hint: string }[] = [
  { tone: 'blue', title: 'Ready to book', hint: 'All rules passed' },
  { tone: 'manila', title: 'Needs a person', hint: 'Check, ask or change' },
  { tone: 'pink', title: 'Stopped', hint: 'For the senior dispatcher' },
  { tone: 'green', title: 'Booked', hint: 'Confirmed this morning' },
  { tone: 'grey', title: 'Nothing to do', hint: 'Duplicates and other mail' },
];
/** An email with several trucks sits in the group of its most pressing one. */
export const groupOf = (e: EmailView): Tone => GROUPS.map((g) => g.tone).find((t) => e.requests.some((r) => statusOf(r).tone === t)) ?? 'grey';

export const cityOf = (address: string | null | undefined) => address?.split(',')[1]?.trim().replace(/^[\d ]+([A-Z]{2} )?/, '') || null;
export const companyOf = (e: EmailView) => e.requests.find((r) => r.matched_account)?.matched_account?.company_name ?? e.email.from;
export const shortCompany = (n: string) => n.replace(/ (BV|NV|GmbH|SARL|SAS|SL|Srl|ApS|s\.r\.o\.)$/, '');
export const clock = (d: string) => d.match(/\d{2}:\d{2}/)?.[0] ?? '';
export const localTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
export const kg = (n: number) => `${n.toLocaleString('en-US')} kg`;
export const day = (iso: string, long = false) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(+d) ? iso : d.toLocaleDateString('en-GB', { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short', timeZone: 'UTC' });
};
