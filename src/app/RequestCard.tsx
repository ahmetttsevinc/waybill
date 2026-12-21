import { useEffect, useState } from 'react';
import type { EmailView, RequestView } from '../engine/desk.js';
import type { EditableField, ExtractedRequest, Field, Source } from '../engine/types.js';
import { Icon } from '../ui/bits.js';
import { day, kg, localTime, statusOf } from './status.js';
import { useDesk } from './useDesk.js';

type Point = (f: Field<unknown> | null) => void;
const TITLE: Record<RequestView['outcome'], string> = {
  ready_to_book: 'Ready to book', needs_check: 'Check this before booking', ask_customer: 'Ask the customer first', escalate: 'Stopped: send to Ines Duarte',
  already_booked: 'Already booked', change_request: 'Change this one by hand', not_a_booking: 'Not a booking request',
};

export function RequestCard({ e, r, onPoint }: { e: EmailView; r: RequestView; onPoint: Point }) {
  const s = r.booking?.state, tried = s && s.state !== 'not_started', { tone, label } = statusOf(r);
  const req = e.extraction?.requests[r.index];
  const title = !tried ? TITLE[r.outcome] : s.state === 'booked' ? `Booked as ${s.booking_id}` : s.state === 'unknown' ? 'Not confirmed: check Haulbook' : s.state === 'failed' ? 'Not booked' : label;
  const text = !tried ? r.next_step : s.state === 'in_progress' ? 'Sending to Haulbook…' : s.state === 'rejected' ? s.detail : 'detail' in s ? s.detail : '';
  return (
    <section className="request" aria-label={e.requests.length > 1 ? `Truck ${r.index + 1}` : 'Request'}>
      <div className={`verdict ${tone}`} role="status">{e.requests.length > 1 && <span className="which">Truck {r.index + 1} of {e.requests.length}</span>}<h2>{title}</h2><p>{text}</p></div>
      {req && <Details e={e} r={r} req={req} onPoint={onPoint} />}
      <Actions e={e} r={r} />
      {r.draft && !(s?.state === 'booked') && <Draft e={e} r={r} />}
      {r.rules.length > 0 && <Rules r={r} />}
      <History r={r} />
    </section>
  );
}

const FROM: Record<Source, string> = { email_body: '', quoted_older_message: 'Old reply', attachment: 'Attached', dispatcher: 'Edited' };
interface Row { key: EditableField; label: string; required?: boolean; type?: string; hint?: string; show?: (v: never) => string }
const ROWS: Row[] = [
  { key: 'pickup_address', label: 'Pickup address', required: true, hint: 'Street 1, 12345 City, CC' }, { key: 'pickup_date', label: 'Pickup date', required: true, type: 'date', show: day as never },
  { key: 'pickup_time_window', label: 'Pickup time', hint: '08:00-12:00' }, { key: 'delivery_address', label: 'Delivery address', required: true, hint: 'Street 1, 12345 City, CC' },
  { key: 'delivery_date', label: 'Delivery date', required: true, type: 'date', show: day as never }, { key: 'cargo_description', label: 'Cargo', required: true },
  { key: 'pallets', label: 'Pallets', required: true, type: 'number' }, { key: 'weight_kg', label: 'Weight', required: true, hint: 'Whole kilograms, such as 8400', show: kg as never }, { key: 'po_number', label: 'Reference' },
];

function Details({ e, r, req, onPoint }: { e: EmailView; r: RequestView; req: ExtractedRequest; onPoint: Point }) {
  const { desk, act } = useDesk();
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const val = (k: EditableField) => (req[k].value === null ? '' : String(req[k].value));
  const save = async () => {
    const changed = Object.fromEntries(Object.entries(edit!).filter(([k, v]) => v !== val(k as EditableField)));
    if (!Object.keys(changed).length) return setEdit(null);
    const m = await act(() => desk.edit(e.email.id, r.index, changed));
    setErr(m); if (!m) setEdit(null);
  };
  const hover = (f: Field<unknown>) => ({ tabIndex: 0, onPointerEnter: () => onPoint(f), onPointerLeave: () => onPoint(null), onFocus: () => onPoint(f), onBlur: () => onPoint(null) });
  return (
    <form className="block details" onSubmit={(x) => { x.preventDefault(); save(); }}>
      <div className="block-head"><h3>Booking details</h3>{r.editable && !edit && <button type="button" className="text" onClick={() => { setErr(null); setEdit(Object.fromEntries(ROWS.map((x) => [x.key, val(x.key)]))); }}>{r.outcome === 'ask_customer' ? 'Fill in details' : 'Correct details'}</button>}</div>
      <p className="hint">{edit ? 'Enter only what the customer confirmed. Every rule runs again when you save.' : 'Point at a value to see its words in the email.'}</p>
      <dl className="slip-grid">
        {ROWS.map(({ key, label, required, type, hint, show }) => {
          const f = req[key] as Field<unknown>, none = f.value === null || f.value === '';
          if (!edit && none && !required) return null;
          return <div key={key} className={`f-${key} ${none && required ? 'missing' : ''}`} {...(!edit && !none ? hover(f) : {})}>
            <dt>{edit ? <label htmlFor={`${r.index}-${key}`}>{label}</label> : label}{!edit && f.source && FROM[f.source] && <span className="from">{FROM[f.source]}</span>}</dt>
            <dd>{edit ? <input id={`${r.index}-${key}`} type={type ?? 'text'} value={edit[key]} placeholder={hint} onChange={(x) => setEdit({ ...edit, [key]: x.target.value })} /> : none ? 'Missing' : show ? show(f.value as never) : String(f.value)}</dd>
          </div>;
        })}
        {req.handling_notes.map((n, i) => <div key={i} className="f-note" {...hover(n)}><dt>Driver note{n.source && FROM[n.source] && <span className="from">{FROM[n.source]}</span>}</dt><dd>{n.value}</dd></div>)}
      </dl>
      {edit && <div className="row"><button className="btn small ink">Save and check again</button><button type="button" className="btn small line" onClick={() => setEdit(null)}>Cancel</button></div>}
      {err && <p className="error" role="alert">{err}</p>}
    </form>
  );
}

function Actions({ e, r }: { e: EmailView; r: RequestView }) {
  const { desk, act } = useDesk();
  const [tick, setTick] = useState(false), [busy, setBusy] = useState(false), [why, setWhy] = useState<string | null>(null), [err, setErr] = useState<string | null>(null);
  // The tick only covers the values on screen, so it clears whenever they change.
  const shown = JSON.stringify(r.proposed_booking);
  useEffect(() => setTick(false), [shown]);
  const s = r.booking?.state, id = e.email.id;
  if (!r.can_approve || s?.state === 'booked' || s?.state === 'duplicate_found') return null;
  const run = async (f: () => unknown) => { setBusy(true); setErr(await act(f)); setBusy(false); };

  if (s?.state === 'rejected') return (
    <form className="block actions-block" onSubmit={(x) => { x.preventDefault(); run(async () => { await desk.reopen(id, r.index, why ?? ''); setWhy(null); }); }}>
      <label htmlFor={`re-${r.index}`}>Still needed? Say why and it goes through every check again.</label>
      <div className="row"><input id={`re-${r.index}`} value={why ?? ''} onChange={(x) => setWhy(x.target.value)} placeholder="The customer called back" /><button className="btn small ink" disabled={busy || !why?.trim()}>Reopen</button></div>
      {err && <p className="error" role="alert">{err}</p>}
    </form>);

  const stuck = s?.state === 'failed' && !s.retry_safe;
  return (
    <div className="block actions-block">
      {r.requires_confirmation && <label className="tick"><input type="checkbox" checked={tick} onChange={(x) => setTick(x.target.checked)} />I compared the warnings with the email and the details are right.</label>}
      {why === null ? <div className="row">
        <button className="btn ink" disabled={busy || stuck || (r.requires_confirmation && !tick)} onClick={() => run(() => desk.approve(id, r.index, r.proposed_booking, tick))}>{busy ? 'Booking…' : s?.state === 'unknown' ? 'Look it up, then book if missing' : s?.state === 'failed' ? 'Try again' : 'Book this truck'}</button>
        <button className="btn line" disabled={busy} onClick={() => setWhy('')}>Don't book</button>
      </div> : <form className="row" onSubmit={(x) => { x.preventDefault(); run(() => { desk.reject(id, r.index, why); setWhy(null); }); }}>
        <input autoFocus aria-label="Reason for not booking" value={why} onChange={(x) => setWhy(x.target.value)} placeholder="Reason (optional)" /><button className="btn small ink">Mark as not booked</button><button type="button" className="btn small line" onClick={() => setWhy(null)}>Cancel</button>
      </form>}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

function Rules({ r }: { r: RequestView }) {
  const passed = r.rules.filter((x) => x.status === 'pass').length;
  return <div className="block"><div className="block-head"><h3>Dispatch rules</h3><span className="hint">{passed} of {r.rules.length} passed</span></div>
    <ul className="rules">{r.rules.map((x) => <li key={x.rule}><span className={`dot ${x.status === 'pass' ? 'green' : x.status === 'warn' ? 'manila' : 'pink'}`} role="img" aria-label={{ pass: 'Passed', warn: 'Check', fail: 'Stopped' }[x.status]}><Icon name={{ pass: 'check', warn: 'alert', fail: 'cross' }[x.status] as 'check'} size={15} /></span><div><strong>{x.label}</strong><p>{x.detail}</p></div></li>)}</ul></div>;
}

function Draft({ e, r }: { e: EmailView; r: RequestView }) {
  const { desk, act } = useDesk();
  const [state, setState] = useState('Copy draft');
  const d = r.draft!;
  const copy = async () => {
    try { await navigator.clipboard.writeText(`To: ${d.to}\nSubject: ${d.subject}\n\n${d.body}`); act(() => desk.logCopy(e.email.id, r.index)); setState('Copied'); } catch { setState('Select the text to copy it'); }
    setTimeout(() => setState('Copy draft'), 2200);
  };
  return <div className="block draft"><div className="block-head"><h3>Draft message</h3><button className="text" onClick={copy}>{state}</button></div><p className="hint">To {d.to}. Nothing is sent from here.</p><pre>{d.body}</pre></div>;
}

/** Dispatcher actions and booking-system steps for this request, oldest first. */
function History({ r }: { r: RequestView }) {
  const items = [
    ...r.activity.filter((a) => a.action !== 'Booking result').map((a) => ({ at: a.at, action: a.action, detail: a.detail })),
    ...(r.booking?.log ?? []).filter((l) => !/by dispatcher/.test(l.action)).map((l) => ({ at: l.at, action: l.action, detail: l.result })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  if (!items.length) return null;
  return <div className="block"><h3>History</h3><ol className="history">{items.map((x, i) => <li key={i}><time>{localTime(x.at)}</time><div><strong>{x.action}</strong><p>{x.detail}</p></div></li>)}</ol></div>;
}
