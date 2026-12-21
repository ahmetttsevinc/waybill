import { useMemo, useState } from 'react';
import { DISPATCH_DAY } from '../demo/data.js';
import { READINGS } from '../demo/readings.js';
import { decideEmail } from '../engine/rules/decide.js';
import type { Outcome } from '../engine/types.js';
import { Icon } from '../ui/bits.js';

const CARGO = [
  { label: 'Boxed soap', text: 'boxed soap' },
  { label: 'E-bikes with lithium batteries', text: 'e-bikes with lithium batteries, UN 3171' },
  { label: 'Aerosol cans', text: 'aerosol cans' },
  { label: 'Varnish, "non-hazardous"', text: 'water-based varnish, non-hazardous' },
];
const ACCOUNT = [['active', 'Active'], ['credit_hold', 'On credit hold'], ['inactive', 'Inactive']] as const;
const DELIVERY = [['2027-01-14', 'Day after pickup'], ['2027-01-12', 'Day before pickup'], ['', 'Not given']] as const;
const VERDICT: Record<Outcome, [string, string, string]> = {
  ready_to_book: ['Ready to book', 'A dispatcher can approve this truck.', 'green'],
  needs_check: ['Needs a check', 'A dispatcher has to confirm the details first.', 'manila'],
  ask_customer: ['Ask the customer', 'Waybill drafts the questions instead of guessing.', 'manila'],
  escalate: ['Stopped', 'This goes to the senior dispatcher. There is no button to book it.', 'pink'],
  already_booked: ['Already booked', '', 'blue'], change_request: ['Change', '', 'blue'], not_a_booking: ['Not a booking', '', 'blue'],
};

export function RuleTester() {
  const [weight, setWeight] = useState(7900);
  const [cargo, setCargo] = useState(0);
  const [status, setStatus] = useState<string>('active');
  const [delivery, setDelivery] = useState('2027-01-14');

  const d = useMemo(() => {
    const extraction = structuredClone(READINGS['email-01']);
    const r = extraction.requests[0], c = CARGO[cargo];
    r.weight_kg.value = weight; r.cargo_description = { value: c.text, quote: c.text, source: 'email_body' };
    r.delivery_date.value = delivery || null; r.handling_notes = [];
    return decideEmail({
      email: { id: 'test', from: 'orders@tallowbirch.example', to: '', date: '', subject: 'Truck', body: c.text, attachments: [] }, extraction, today: DISPATCH_DAY, existingFor: () => [],
      accounts: [{ account_id: 'HB-A1004', company_name: 'Tallow & Birch Soapworks BV', city: 'Utrecht', country: 'NL', status, contact_email: 'orders@tallowbirch.example' }],
    })[0];
  }, [weight, cargo, status, delivery]);
  const [title, text, tone] = VERDICT[d.outcome];
  const stops = d.rules.filter((r) => r.status === 'fail');

  return (
    <section className="lab" id="rules"><div className="wrap">
      <div className="lab-head"><h2>Try to sneak a bad truck past it</h2><p>Change the request and watch the verdict. These are the same rules the demo uses, running on this page.</p></div>
      <div className="tester">
        <form onSubmit={(e) => e.preventDefault()}>
          <label className="range"><span>Gross weight <output>{weight.toLocaleString('en-US')} kg</output></span>
            <input type="range" min={500} max={32000} step={100} value={weight} onChange={(e) => setWeight(+e.target.value)} style={{ '--fill': `${((weight - 500) / 31500) * 100}%` } as never} />
          </label>
          <Choice name="cargo" legend="Cargo" options={CARGO.map((c, i) => [String(i), c.label])} value={String(cargo)} onChange={(v) => setCargo(+v)} />
          <Choice name="status" legend="Customer account" options={ACCOUNT} value={status} onChange={setStatus} />
          <Choice name="delivery" legend="Delivery date" options={DELIVERY} value={delivery} onChange={setDelivery} />
        </form>
        <div className={`verdict-card ${tone}`} aria-live="polite">
          <h3>{title}</h3><p>{text}</p>
          <ul>{(stops.length ? stops : d.rules).slice(0, 6).map((r) => (
            <li key={r.rule}><Icon name={r.status === 'pass' ? 'check' : r.status === 'warn' ? 'alert' : 'cross'} size={18} /><span>{stops.length ? r.detail : r.label}</span></li>
          ))}</ul>
        </div>
      </div>
    </div></section>
  );
}

function Choice({ name, legend, options, value, onChange }: { name: string; legend: string; options: readonly (readonly [string, string])[]; value: string; onChange: (v: string) => void }) {
  return <fieldset><legend>{legend}</legend><div className="choices">{options.map(([v, l]) => (
    <label key={v}><input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} /><span>{l}</span></label>
  ))}</div></fieldset>;
}
