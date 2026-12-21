// Turns rule results into exactly one outcome per truck request, a next step and a draft.
// Priority (most serious first): escalate > already booked > ask customer > needs check > ready.

import type { Account, Extraction, InboxEmail, Outcome, RequestDecision, HaulbookBooking, RuleResult } from '../types.js';
import { emailAddress } from './normalize.js';
import {
  SENIOR_DISPATCHER, buildBooking, checkAccountStatus, checkClarity, checkDangerousGoods, checkDates, checkDuplicate,
  checkRequiredFields, checkAddresses, checkSources, checkWeight, matchAccount, missingFields,
} from './rules.js';

const ESCALATION_RULES = new Set(['account_active', 'weight_limit', 'dangerous_goods']);

export const OUTCOME_LABEL: Record<Outcome, string> = {
  ready_to_book: 'Ready to book',
  needs_check: 'Needs a check',
  ask_customer: 'Ask customer',
  escalate: 'Send to Ines',
  already_booked: 'Already booked',
  change_request: 'Change to existing booking',
  not_a_booking: 'Not a booking',
};

export interface DecideInput {
  email: InboxEmail;
  extraction: Extraction;
  accounts: Account[];
  /** Existing bookings for an account + pickup date (Haulbook GET /bookings); null if Haulbook could not be checked. */
  existingFor: (accountId: string, pickupDate: string, requestIndex: number) => HaulbookBooking[] | null;
  today: string;
}

export function decideEmail(input: DecideInput): RequestDecision[] {
  const { email, extraction, accounts } = input;

  if (!extraction.is_booking_request) {
    return [{
      index: 0, outcome: 'not_a_booking', rules: [], matched_account: null, duplicate_of: null, proposed_booking: null, draft: null,
      next_step: `This is not a booking request. Forward it if another team needs it; there is nothing to book.`,
    }];
  }

  const match = matchAccount(email, extraction, accounts);

  // Changes and cancellations of existing bookings: Haulbook's API cannot edit or cancel,
  // so a dispatcher handles these by hand. Never turned into a new booking.
  if (extraction.request_type === 'change_existing' || extraction.request_type === 'cancellation') {
    const what = extraction.request_type === 'cancellation' ? 'cancel' : 'change';
    const ref = extraction.referenced_booking_id;
    return [{
      index: 0, outcome: 'change_request', rules: [match.result, checkAccountStatus(match.account)], matched_account: match.account,
      duplicate_of: ref, proposed_booking: null,
      next_step: `The customer wants to ${what} ${ref ? `booking ${ref}` : 'an existing booking (no booking number given)'}: ${extraction.summary.replace(/\.\s*$/, '')}. Make the ${what} in Haulbook by hand (the API cannot ${what} bookings). Nothing new will be booked.`,
      draft: {
        to: emailAddress(email.from),
        subject: `Re: ${email.subject}`,
        body: `Hello,\n\nThanks for your message. We have received your request to ${what} ${ref ? `booking ${ref}` : 'your booking'} and will confirm as soon as it is updated in our system.\n\nKind regards,\nLarkspur Haulage dispatch`,
      },
    }];
  }

  if (extraction.requests.length === 0) {
    return [{
      index: 0, outcome: 'needs_check', rules: [match.result], matched_account: match.account, duplicate_of: null, proposed_booking: null, draft: null,
      next_step: 'The agent thinks this is a booking request but could not find any truck details. Read the email and handle it manually.',
    }];
  }

  return extraction.requests.map((request, index) => {
    const rules: RuleResult[] = [match.result, checkAccountStatus(match.account)];
    rules.push(checkRequiredFields(request), checkDates(request, input.today), checkWeight(request), checkDangerousGoods(email, extraction, request));
    const existing = match.account && request.pickup_date.value ? input.existingFor(match.account.account_id, request.pickup_date.value, index) : [];
    const dup = checkDuplicate(request, existing, !!match.account);
    rules.push(dup.result, checkClarity(extraction));
    const addr = checkAddresses(request);
    if (addr) rules.push(addr);
    const src = checkSources(request);
    if (src) rules.push(src);

    const failed = rules.filter((r) => r.status === 'fail');
    const escalations = failed.filter((r) => ESCALATION_RULES.has(r.rule) && !(r.rule === 'account_active' && !match.account));
    const proposed = buildBooking(request, match.account);
    const subject = email.subject.replace(/^(re|fw|fwd):\s*/gi, '');
    const route = `${request.pickup_address.value ?? '?'} → ${request.delivery_address.value ?? '?'}`;
    const multi = extraction.requests.length > 1 ? ` (truck ${index + 1} of ${extraction.requests.length})` : '';

    let outcome: Outcome;
    let next_step: string;
    let draft: RequestDecision['draft'] = null;

    if (escalations.length) {
      outcome = 'escalate';
      next_step = `Do not book. Send to ${SENIOR_DISPATCHER.name} (${SENIOR_DISPATCHER.id}) with the reasons below.`;
      draft = {
        to: `${SENIOR_DISPATCHER.name} (${SENIOR_DISPATCHER.id})`,
        subject: `Escalation: ${match.account?.company_name ?? email.from}: ${subject}${multi}`,
        body: [
          `Hi Ines,`, ``,
          `This booking request needs your decision. The agent did not book it.`, ``,
          `Customer: ${match.account ? `${match.account.company_name} (${match.account.account_id}, ${match.account.status})` : email.from}`,
          `Route: ${route}`,
          `Pickup ${request.pickup_date.value ?? '?'}, delivery ${request.delivery_date.value ?? '?'}`,
          `Cargo: ${request.pallets.value ?? '?'} pallets ${request.cargo_description.value ?? '?'}, ${request.weight_kg.value?.toLocaleString('en-US') ?? '?'} kg`,
          ``, `Why it was stopped:`, ...escalations.map((r) => `- ${r.detail}`),
          ``, `Original email: ${email.id} from ${email.from}, ${email.date}`,
        ].join('\n'),
      };
    } else if (dup.duplicateOf) {
      outcome = 'already_booked';
      next_step = `Do not book. This truck is already in Haulbook as ${dup.duplicateOf}. Reply to the customer with that reference.`;
      draft = {
        to: emailAddress(email.from),
        subject: `Re: ${email.subject}`,
        body: `Hello,\n\nThanks for checking. This transport is already confirmed in our system under booking reference ${dup.duplicateOf} (pickup ${request.pickup_date.value}, ${request.pallets.value} pallets). No further action is needed on your side.\n\nKind regards,\nLarkspur Haulage dispatch`,
      };
    } else if (failed.length) {
      outcome = 'ask_customer';
      const questions = missingFields(request).map((m) => m.question);
      for (const r of failed) if (r.rule === 'dates' && !questions.some((q) => q.includes('date'))) questions.push(`Please confirm the dates: ${r.detail}`);
      if (!match.account) {
        outcome = 'needs_check';
        next_step = 'Find the correct customer account in Haulbook before doing anything else. The agent could not identify it.';
      } else {
        next_step = `Do not book yet. Reply to the customer and ask for the missing details${multi}.`;
        draft = {
          to: emailAddress(email.from),
          subject: `Re: ${email.subject}`,
          body: `Hello,\n\nThanks for your booking request${multi}. Before we can book the truck we need a few details:\n\n${questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}\n\nAs soon as we have these we will confirm the booking.\n\nKind regards,\nLarkspur Haulage dispatch`,
        };
      }
    } else if (rules.some((r) => r.status === 'warn')) {
      outcome = 'needs_check';
      next_step = 'All hard rules pass, but something needs a human look (see the warnings). Check the values against the email, then tick the box and book, or click Don\'t book.';
    } else {
      outcome = 'ready_to_book';
      next_step = 'All checks passed. Review the booking details, then click Book in Haulbook.';
    }

    const order = { fail: 0, warn: 1, pass: 2 } as const;
    rules.sort((a, b) => order[a.status] - order[b.status]);
    return { index, outcome, rules, next_step, draft, proposed_booking: proposed, matched_account: match.account, duplicate_of: dup.duplicateOf };
  });
}

/** Outcomes where a dispatcher may approve (after review) and send to Haulbook. */
export function canApprove(d: RequestDecision): boolean {
  return (d.outcome === 'ready_to_book' || d.outcome === 'needs_check') && !!d.proposed_booking && !!d.matched_account && d.matched_account.status === 'active';
}
