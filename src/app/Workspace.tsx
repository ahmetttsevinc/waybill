import './app.css';
import { useEffect, useState } from 'react';
import { INBOX } from '../demo/data.js';
import type { Fault } from '../engine/haulbook/mock.js';
import { Link, go } from '../router.js';
import { Icon, Logo, type IconName } from '../ui/bits.js';
import { Activity, Bookings } from './Records.js';
import { Inbox } from './Inbox.js';
import { Overview } from './Overview.js';
import { DeskContext, useDesk, useDeskHandle } from './useDesk.js';

const TABS: [string, string, IconName][] = [['/app', 'Overview', 'grid'], ['/app/inbox', 'Inbox', 'inbox'], ['/app/bookings', 'Bookings', 'truck'], ['/app/activity', 'Activity', 'list']];

export default function Workspace({ path }: { path: string }) {
  const handle = useDeskHandle();
  const tab = TABS.findLast(([p]) => path === p || path.startsWith(`${p}/`)) ?? TABS[0];
  useEffect(() => { document.title = `${tab[1]} | Waybill`; }, [tab]);
  useEffect(() => { if (tab[0] === '/app' && path !== '/app') go('/app', true); }, [path, tab]);
  return (
    <DeskContext.Provider value={handle}>
      <div className="app">
        <header className="bar">
          <Link to="/" aria-label="Back to the Waybill site"><Logo /></Link>
          <nav aria-label="Workspace">{TABS.map(([p, l, i]) => <Link key={p} to={p} aria-current={p === tab[0] ? 'page' : undefined}><Icon name={i} size={19} /><span>{l}</span></Link>)}</nav>
          <DemoTools />
        </header>
        <main>
          {handle.busy ? <Reading n={handle.progress} /> : tab[1] === 'Inbox' ? <Inbox id={path.split('/')[3] ?? null} /> : tab[1] === 'Bookings' ? <Bookings /> : tab[1] === 'Activity' ? <Activity /> : <Overview />}
        </main>
      </div>
    </DeskContext.Provider>
  );
}

function Reading({ n }: { n: number }) {
  const mail = INBOX[Math.max(0, Math.min(n, INBOX.length) - 1)];
  return (
    <div className="reading" role="status">
      <h1>Reading the morning inbox</h1>
      <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={INBOX.length} aria-valuenow={n} aria-label="Emails read"><span style={{ width: `${(n / INBOX.length) * 100}%` }} /></div>
      <p>{n} of {INBOX.length}: {mail.subject}</p>
    </div>
  );
}

const FAULTS: [Fault['kind'], string, string][] = [['503_saved', 'Time out after saving', 'The truck exists, but no answer comes back.'], ['503_not_saved', 'Time out before saving', 'No truck, no answer.'], ['429', 'Too many requests', 'Haulbook asks you to wait.']];

function DemoTools() {
  const { desk, act, reset } = useDesk();
  const [open, setOpen] = useState(false);
  const queued = desk.pendingFaults;
  useEffect(() => {
    if (!open) return;
    const f = (e: KeyboardEvent | PointerEvent) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest('.tools')) setOpen(false); };
    addEventListener('keydown', f); addEventListener('pointerdown', f);
    return () => { removeEventListener('keydown', f); removeEventListener('pointerdown', f); };
  }, [open]);
  return (
    <div className="tools">
      <button className="btn small line" aria-expanded={open} onClick={() => setOpen(!open)}>Demo tools{queued.length > 0 && <span className="badge">{queued.length}</span>}</button>
      {open && <div className="popover">
        <h2>Break the next booking</h2>
        <p>Haulbook is simulated. Queue a failure, then book a truck and watch its history.</p>
        <ul>{FAULTS.map(([k, l, h]) => <li key={k}><button onClick={() => act(() => desk.injectFault(k))}><strong>{l}</strong><span>{h}</span></button></li>)}</ul>
        <p className="queued">{queued.length ? `Queued: ${queued.map((f) => FAULTS.find(([k]) => k === f.kind)![1].toLowerCase()).join(', ')}` : 'Nothing queued.'}
          {queued.length > 0 && <button className="text" onClick={() => act(() => desk.clearFaults())}>Clear</button>}</p>
        <button className="btn small line" onClick={() => { setOpen(false); reset(); }}>Start the morning again</button>
      </div>}
    </div>
  );
}
