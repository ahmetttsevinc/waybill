import { useState } from 'react';
import { DISPATCH_DAY } from '../demo/data.js';
import type { EmailView, RequestView } from '../engine/desk.js';
import { Link } from '../router.js';
import { Icon } from '../ui/bits.js';
import map from './map.json';
import { ActivityList } from './Records.js';
import { GROUPS, cityOf, companyOf, day, groupOf, kg, shortCompany, statusOf, type Tone } from './status.js';
import { useDesk } from './useDesk.js';

interface Truck { e: EmailView; r: RequestView; tone: Tone; from: string | null; to: string | null }

export function Overview() {
  const { desk } = useDesk();
  const emails = desk.emails();
  const trucks: Truck[] = emails.flatMap((e) => e.requests.map((r) => {
    const x = e.extraction?.requests[r.index];
    return { e, r, tone: statusOf(r).tone, from: cityOf(x?.pickup_address.value), to: cityOf(x?.delivery_address.value) };
  }));
  const count = (t: Tone) => trucks.filter((x) => x.tone === t).length;
  const next = trucks.filter((t) => t.tone === 'blue');
  const waiting = count('blue') + count('manila');

  return (
    <div className="page">
      <header className="page-head">
        <h1>{day(DISPATCH_DAY, true)}</h1>
        <p>{emails.length} emails read. {waiting ? `${waiting} ${waiting === 1 ? 'request is' : 'requests are'} waiting for you.` : 'Nothing is waiting for you.'}</p>
      </header>
      <ul className="copies">{GROUPS.map((g) => {
        const first = emails.find((e) => groupOf(e) === g.tone);
        const body = <><strong>{count(g.tone)}</strong><span>{g.title}</span><small>{g.hint}</small></>;
        return <li key={g.tone} className={g.tone}>{first ? <Link to={`/app/inbox/${first.email.id}`}>{body}</Link> : <div>{body}</div>}</li>;
      })}</ul>

      <div className="board">
        <section className="sheet map-sheet"><h2>Where the trucks go</h2><RouteMap trucks={trucks} /></section>
        <section className="sheet">
          <h2>Ready for your approval</h2>
          {next.length ? <ul className="next">{next.map((t) => (
            <li key={`${t.e.email.id}${t.r.index}`}><Link to={`/app/inbox/${t.e.email.id}`}>
              <span><strong>{t.from} to {t.to}</strong><small>{shortCompany(companyOf(t.e))}, {t.r.proposed_booking!.cargo.pallets} pallets, {kg(t.r.proposed_booking!.cargo.weight_kg)}</small></span>
              <span className="when">{day(t.r.proposed_booking!.pickup.date)}</span><Icon name="arrow" size={18} />
            </Link></li>))}</ul>
            : <p className="empty">Every clean request is handled. Look at the ones that need a person next.</p>}
        </section>
        <section className="sheet"><h2>Trucks by pickup day</h2><DayChart trucks={trucks} /></section>
        <section className="sheet"><h2>What held requests back</h2><ReasonChart trucks={trucks} /></section>
        <section className="sheet wide"><div className="sheet-head"><h2>Latest activity</h2><Link to="/app/activity">See all</Link></div><ActivityList limit={5} /></section>
      </div>
    </div>
  );
}

/** Label offsets for cities whose default label (right of the dot) would hit a neighbour. */
const LABEL: Record<string, [number, number, 'start' | 'middle' | 'end']> = {
  Utrecht: [2, -12, 'middle'], Rotterdam: [-10, 1, 'end'], Antwerp: [-10, 6, 'end'], Eindhoven: [-1, 30, 'end'], Cologne: [2, 20, 'start'], Leipzig: [-4, 20, 'end'], Dresden: [10, 8, 'start'],
  Nantes: [-9, 4, 'end'], Bordeaux: [-9, 4, 'end'], Lyon: [-9, 4, 'end'], Zaragoza: [-9, 4, 'end'], Munich: [-9, 12, 'end'],
};
function RouteMap({ trucks }: { trucks: Truck[] }) {
  const [hot, setHot] = useState<number | null>(null);
  const cities = map.cities as unknown as Record<string, [number, number]>;
  const routes = trucks.filter((t) => t.from && t.to && cities[t.from] && cities[t.to] && t.tone !== 'grey');
  const active = hot === null ? null : routes[hot];
  const named = new Set(active ? [active.from!, active.to!] : routes.flatMap((t) => [t.from!, t.to!]));
  return (
    <>
      <svg className="map" viewBox={`0 0 ${map.w} ${map.h}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label={`Map of ${routes.length} requested routes: ${routes.map((t) => `${t.from} to ${t.to}`).join(', ')}`}>
        <path className="land" d={map.land} /><path className="borders" d={map.borders} />
        {routes.map((t, i) => {
          const [x1, y1] = cities[t.from!], [x2, y2] = cities[t.to!], mx = (x1 + x2) / 2 + (y1 - y2) * 0.16, my = (y1 + y2) / 2 - Math.abs(x2 - x1) * 0.16 - 8;
          const d = `M${x1} ${y1}Q${mx} ${my} ${x2} ${y2}`;
          return <g key={i} className={`route ${t.tone} ${hot !== null && hot !== i ? 'dim' : ''}`} onPointerEnter={() => setHot(i)} onPointerLeave={() => setHot(null)}>
            <path className="hit" d={d} /><path className="edge" d={d} /><path className="line" d={d} /><circle cx={x2} cy={y2} r="5" /></g>;
        })}
        {[...named].map((c) => { const [x, y] = cities[c]; const [dx, dy, anchor] = LABEL[c] ?? [9, 4, 'start']; return <g key={c} className="city"><circle cx={x} cy={y} r="2.6" /><text x={x + dx} y={y + dy} textAnchor={anchor}>{c}</text></g>; })}
      </svg>
      <p className="map-note">{active ? <><span className={`dot ${active.tone}`} /><strong>{active.from} to {active.to}</strong> {shortCompany(companyOf(active.e))}, {statusOf(active.r).label.toLowerCase()}</>
        : <>{GROUPS.filter((g) => routes.some((t) => t.tone === g.tone)).map((g) => <span key={g.tone} className="key"><span className={`dot ${g.tone}`} />{g.title}</span>)}</>}</p>
    </>
  );
}

function DayChart({ trucks }: { trucks: Truck[] }) {
  const { desk } = useDesk();
  const days = ['2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15'];
  const rows = days.map((d) => ({
    d, booked: desk.bookings.filter((b) => b.pickup.date === d && b.status !== 'cancelled').length,
    open: trucks.filter((t) => (t.tone === 'blue' || t.tone === 'manila') && t.e.extraction?.requests[t.r.index]?.pickup_date.value === d).length,
  }));
  const max = Math.max(4, ...rows.map((r) => r.booked + r.open));
  return (
    <figure className="days">
      <div className="plot" role="table" aria-label="Trucks by pickup day">
        {rows.map((r) => (
          <div key={r.d} role="row" className="col" tabIndex={0}>
            <span role="cell" className="total">{r.booked + r.open}</span>
            <div className="stack" aria-hidden="true">
              {r.open > 0 && <i className="open" style={{ height: `${(r.open / max) * 100}%` }} />}{r.booked > 0 && <i className="done" style={{ height: `${(r.booked / max) * 100}%` }} />}
            </div>
            <span role="rowheader">{day(r.d)}</span>
            <span role="cell" className="tip">{r.booked} booked, {r.open} waiting</span>
          </div>))}
      </div>
      <figcaption><span className="key"><i className="swatch done" />Booked</span><span className="key"><i className="swatch open" />Waiting for you</span></figcaption>
    </figure>
  );
}

const REASON: Record<string, string> = { account_active: 'Account on hold', weight_limit: 'Too heavy for one truck', dangerous_goods: 'Dangerous goods', required_fields: 'Details missing', no_duplicate: 'Already booked', clarity: 'Conflicting messages' };
function ReasonChart({ trucks }: { trucks: Truck[] }) {
  const tally = new Map<string, number>();
  for (const t of trucks) for (const r of t.r.rules) if (REASON[r.rule] && r.status !== 'pass' && !(r.rule === 'weight_limit' && r.status === 'warn') && !(r.rule === 'clarity' && !t.e.extraction?.thread_has_conflicting_versions)) tally.set(r.rule, (tally.get(r.rule) ?? 0) + 1);
  const rows = Object.keys(REASON).map((k) => [k, tally.get(k) ?? 0] as const).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  const max = Math.max(3, ...rows.map(([, n]) => n));
  return <ul className="reasons">{rows.map(([k, n]) => <li key={k} title={`${REASON[k]}: ${n}`}><span>{REASON[k]}</span><i style={{ width: `${(n / max) * 100}%` }} /><strong>{n}</strong></li>)}</ul>;
}
