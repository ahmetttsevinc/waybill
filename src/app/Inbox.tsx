import { useEffect, useMemo, useState } from 'react';
import type { EmailView } from '../engine/desk.js';
import type { Field } from '../engine/types.js';
import { Link, go } from '../router.js';
import { Icon } from '../ui/bits.js';
import { RequestCard } from './RequestCard.js';
import { GROUPS, clock, companyOf, groupOf, shortCompany, statusOf } from './status.js';
import { useDesk } from './useDesk.js';

export function Inbox({ id }: { id: string | null }) {
  const { desk } = useDesk();
  const emails = desk.emails();
  const groups = GROUPS.map((g) => ({ ...g, items: emails.filter((e) => groupOf(e) === g.tone) })).filter((g) => g.items.length);
  const order = groups.flatMap((g) => g.items.map((e) => e.email.id));
  const current = emails.find((e) => e.email.id === id) ?? null;
  const wide = matchMedia('(min-width: 901px)').matches;

  useEffect(() => { if (!current && wide && order[0]) go(`/app/inbox/${order[0]}`, true); }, [current, order, wide]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.key !== 'j' && e.key !== 'k') || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test((e.target as Element).tagName)) return;
      const to = order[order.indexOf(id ?? '') + (e.key === 'j' ? 1 : -1)];
      if (to) { go(`/app/inbox/${to}`); requestAnimationFrame(() => document.querySelector('.mail[aria-current]')?.scrollIntoView({ block: 'nearest' })); }
    };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  });

  return (
    <div className={`inbox ${current ? 'has-mail' : ''}`}>
      <nav className="queue" aria-label="Emails">
        {groups.map((g) => <section key={g.tone}>
          <h2><span className={`dot ${g.tone}`} />{g.title}<span>{g.items.length}</span></h2>
          <ul>{g.items.map((e) => <li key={e.email.id}><Link className="mail" to={`/app/inbox/${e.email.id}`} aria-current={e.email.id === id ? 'true' : undefined}>
            <span className="mail-top"><strong>{shortCompany(companyOf(e))}</strong><time>{clock(e.email.date)}</time></span>
            <span className="mail-subject">{e.email.subject}</span>
            {(e.requests.length > 1 || statusOf(e.requests[0]).label !== g.title) && <span className="chips">{e.requests.map((r) => <Chip key={r.index} e={e} i={r.index} />)}</span>}
          </Link></li>)}</ul>
        </section>)}
        <p className="keys">Press <kbd>J</kbd> and <kbd>K</kbd> to move through the emails.</p>
      </nav>
      {current && <Detail key={current.email.id} e={current} />}
    </div>
  );
}

const Chip = ({ e, i }: { e: EmailView; i: number }) => { const s = statusOf(e.requests[i]); return <span className={`chip ${s.tone}`}>{e.requests.length > 1 && `Truck ${i + 1}: `}{s.label}</span>; };

function Detail({ e }: { e: EmailView }) {
  const [point, setPoint] = useState<Field<unknown> | null>(null);
  const mail = e.email;
  return (
    <div className="detail">
      <Link className="back" to="/app/inbox"><Icon name="back" size={18} />All emails</Link>
      <header className="detail-head"><h1>{mail.subject}</h1><p>{companyOf(e)}, received {clock(mail.date)}</p></header>
      <div className="split">
        <article className="letter" aria-label="Original email">
          <dl><dt>From</dt><dd>{mail.from}</dd><dt>To</dt><dd>{mail.to}</dd></dl>
          <Body text={mail.body} mark={point && point.source !== 'attachment' ? point.quote : null} old={point?.source === 'quoted_older_message'} />
          {mail.attachments.map((a) => <figure key={a.name} className={point?.source === 'attachment' ? 'lit' : ''}><figcaption><Icon name="clip" size={17} />{a.name}</figcaption><img src={a.path} alt="Packing slip: 12 pallets, gross 6,480 kg, keep upright and dry" width="560" height="380" /></figure>)}
        </article>
        <div className="work">{e.requests.map((r) => <RequestCard key={r.index} e={e} r={r} onPoint={setPoint} />)}</div>
      </div>
    </div>
  );
}

/** The email with the pointed-at words highlighted, and quoted history set back. */
function Body({ text, mark, old }: { text: string; mark: string | null; old: boolean }) {
  const lines = useMemo(() => text.split(/(?<=\n)/), [text]);
  const at = mark ? (old ? text.lastIndexOf(mark) : text.indexOf(mark)) : -1;
  let pos = 0;
  return <pre>{lines.map((l, i) => {
    const start = pos; pos += l.length;
    const a = at - start, b = a + (mark?.length ?? 0), hit = at >= 0 && b > 0 && a < l.length;
    return <span key={i} className={l.startsWith('>') ? 'quoted' : undefined}>{hit ? <>{l.slice(0, Math.max(a, 0))}<mark>{l.slice(Math.max(a, 0), b)}</mark>{l.slice(b)}</> : l}</span>;
  })}</pre>;
}
