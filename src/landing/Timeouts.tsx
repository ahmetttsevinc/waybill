import { useRef, useState } from 'react';
import { ACCOUNTS } from '../demo/data.js';
import { READINGS } from '../demo/readings.js';
import { MemoryRecordStore, approveAndBook } from '../engine/booking.js';
import { HaulbookClient } from '../engine/haulbook/client.js';
import { MockHaulbook, type Fault, type HttpRequest, type HttpResponse } from '../engine/haulbook/mock.js';
import { buildBooking } from '../engine/rules/rules.js';

interface Step { action: string; result: string; tone: 'green' | 'manila' | 'blue' }
interface Run { steps: Step[]; trucks: number | null }
const EMPTY: Run = { steps: [], trucks: null };
const FAULTS: [Fault['kind'], string][] = [['503_saved', 'Time out after saving'], ['503_not_saved', 'Time out before saving'], ['429', 'Refuse: too many requests']];
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Runs one strategy against its own fresh booking system and reports each request as it happens. */
async function run(strategy: 'blind' | 'waybill', fault: Fault['kind'], report: (r: Run) => void) {
  const mock = new MockHaulbook({ accounts: ACCOUNTS, bookings: [] });
  mock.injectFault(fault === '429' ? { kind: fault, retryAfterSeconds: 1 } : { kind: fault });
  const steps: Step[] = [];
  const send = async (req: HttpRequest): Promise<HttpResponse> => {
    await wait(620);
    const res = await mock.handle(req);
    if (req.path === '/accounts') return res;
    const n = req.method === 'GET' ? (res.body as unknown[]).length : 0;
    steps.push(req.method === 'GET'
      ? { action: 'Look up this truck', result: n ? 'Found. It was saved.' : 'Not there', tone: 'blue' }
      : { action: 'Send booking', result: res.status === 201 ? 'Confirmed' : res.status === 429 ? 'Refused, wait first' : 'No answer', tone: res.status === 201 ? 'green' : 'manila' });
    report({ steps: [...steps], trucks: null });
    return res;
  };
  const booking = buildBooking(READINGS['email-01'].requests[0], ACCOUNTS[0])!;
  if (strategy === 'waybill') await approveAndBook('try', booking, { store: new MemoryRecordStore(), client: new HaulbookClient(send, { sleep: () => wait(500) }) });
  else for (let i = 0; i < 4; i++) if ((await send({ method: 'POST', path: '/bookings', body: booking })).status === 201) break;
  await wait(350);
  report({ steps, trucks: mock.bookings.length });
}

export function Timeouts() {
  const [blind, setBlind] = useState(EMPTY), [safe, setSafe] = useState(EMPTY), [busy, setBusy] = useState(false);
  const last = useRef<Fault['kind'] | null>(null);
  const [picked, setPicked] = useState<Fault['kind'] | null>(null);
  const start = async (k: Fault['kind']) => {
    last.current = k; setPicked(k); setBusy(true); setBlind(EMPTY); setSafe(EMPTY);
    await Promise.all([run('blind', k, setBlind), run('waybill', k, setSafe)]);
    setBusy(false);
  };
  return (
    <section className="lab timeouts" id="timeouts"><div className="wrap">
      <div className="lab-head"><h2>Now break the booking system</h2><p>It can't tell a retry from a new order: send the same booking twice and two trucks turn up. Pick a failure and compare both approaches.</p></div>
      <div className="faults">{FAULTS.map(([k, l]) => <button key={k} className={`btn ${picked === k ? 'ink' : 'line'}`} disabled={busy} onClick={() => start(k)}>{l}</button>)}</div>
      <div className="duel" aria-live="polite">
        <Lane title="Retry until it works" run={blind} idle={!picked} /><Lane title="Waybill" run={safe} idle={!picked} />
      </div>
    </div></section>
  );
}

function Lane({ title, run, idle }: { title: string; run: Run; idle: boolean }) {
  const over = (run.trucks ?? 0) > 1;
  return (
    <div className="lane">
      <h3>{title}</h3>
      <ol>{run.steps.map((s, i) => <li key={i}><span className={`dot ${s.tone}`} /><strong>{s.action}</strong><span>{s.result}</span></li>)}
        {!run.steps.length && <li className="idle">{idle ? 'Choose a failure above.' : 'Sending…'}</li>}</ol>
      <div className={`result ${run.trucks === null ? '' : over ? 'pink' : 'green'}`}>
        {run.trucks !== null && <><span className="trucks" aria-hidden="true">{Array.from({ length: run.trucks }, (_, i) => <img key={i} src="/truck.svg" alt="" width="92" height="46" />)}</span>
          <strong>{over ? `${run.trucks} trucks on the way, 1 ordered` : 'One truck, as ordered'}</strong></>}
      </div>
    </div>
  );
}
