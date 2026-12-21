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
const RETRY_AFTER_S = 1;
type Strategy = 'blind' | 'waybill';
interface Verdict { tone: 'green' | 'manila' | 'pink'; title: string; note: string }
/** What each run shows, and why. A single truck is only a good result if the strategy knew it was safe to send again. */
const VERDICTS: Record<Fault['kind'], Record<Strategy, Verdict>> = {
  '503_saved': {
    blind: { tone: 'pink', title: '2 trucks on the way, 1 ordered', note: 'The first try had been saved. Sending again ordered a second truck.' },
    waybill: { tone: 'green', title: 'One truck, as ordered', note: "Checked first, so it didn't send again." },
  },
  '503_not_saved': {
    blind: { tone: 'manila', title: 'One truck, by luck', note: 'It never checked. Had the booking been saved, this would be two trucks.' },
    waybill: { tone: 'green', title: 'One truck, as ordered', note: 'Checked first, then sent again.' },
  },
  '429': {
    blind: { tone: 'green', title: 'One truck, as ordered', note: 'A refusal saves nothing, so both are safe here.' },
    waybill: { tone: 'green', title: 'One truck, as ordered', note: 'Same result. Waybill just waits as asked.' },
  },
};
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Runs one strategy against its own fresh booking system and reports each request as it happens. */
async function run(strategy: Strategy, fault: Fault['kind'], report: (r: Run) => void) {
  const mock = new MockHaulbook({ accounts: ACCOUNTS, bookings: [] });
  if (fault !== '429') mock.injectFault({ kind: fault });
  let refuseUntil: number | null = null; // 429: every booking sent before the wait is over is refused
  const steps: Step[] = [];
  const send = async (req: HttpRequest): Promise<HttpResponse> => {
    await wait(620);
    if (fault === '429' && req.method === 'POST') {
      refuseUntil ??= Date.now() + RETRY_AFTER_S * 1000;
      if (Date.now() < refuseUntil) mock.injectFault({ kind: fault, retryAfterSeconds: RETRY_AFTER_S });
    }
    const res = await mock.handle(req);
    if (req.path === '/accounts') return res;
    const n = req.method === 'GET' ? (res.body as unknown[]).length : 0;
    steps.push(req.method === 'GET'
      ? { action: 'Look up this truck', result: n ? 'Found. It was saved.' : 'Not there', tone: 'blue' }
      : { action: 'Send booking', result: res.status === 201 ? 'Confirmed' : res.status === 429 ? 'Refused, wait first' : 'No answer', tone: res.status === 201 ? 'green' : 'manila' });
    report({ steps: [...steps], trucks: null });
    return res;
  };
  const sleep = async (ms: number) => {
    steps.push({ action: `Wait ${ms / 1000} second${ms === 1000 ? '' : 's'}`, result: 'As asked', tone: 'blue' });
    report({ steps: [...steps], trucks: null });
    await wait(ms);
  };
  const booking = buildBooking(READINGS['email-01'].requests[0], ACCOUNTS[0])!;
  if (strategy === 'waybill') await approveAndBook('try', booking, { store: new MemoryRecordStore(), client: new HaulbookClient(send, { sleep }) });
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
        <Lane title="Retry until it works" run={blind} verdict={picked && VERDICTS[picked].blind} /><Lane title="Waybill" run={safe} verdict={picked && VERDICTS[picked].waybill} />
      </div>
    </div></section>
  );
}

function Lane({ title, run, verdict }: { title: string; run: Run; verdict: Verdict | null }) {
  const done = run.trucks !== null && verdict;
  return (
    <div className="lane">
      <h3>{title}</h3>
      <ol>{run.steps.map((s, i) => <li key={i}><span className={`dot ${s.tone}`} /><strong>{s.action}</strong><span>{s.result}</span></li>)}
        {!run.steps.length && <li className="idle">{!verdict ? 'Choose a failure above.' : 'Sending…'}</li>}</ol>
      <div className={`result ${done ? verdict.tone : ''}`}>
        {done && <><span className="trucks" aria-hidden="true">{Array.from({ length: run.trucks! }, (_, i) => <img key={i} src="/truck.svg" alt="" width="92" height="46" />)}</span>
          <div><strong>{verdict.title}</strong><p>{verdict.note}</p></div></>}
      </div>
    </div>
  );
}
