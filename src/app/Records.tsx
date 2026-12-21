import { EXISTING_BOOKINGS } from '../demo/data.js';
import { Link } from '../router.js';
import { cityOf, day, kg, localTime, shortCompany } from './status.js';
import { useDesk } from './useDesk.js';

export function Bookings() {
  const { desk } = useDesk();
  const old = new Set(EXISTING_BOOKINGS.map((b) => b.booking_id));
  const list = [...desk.bookings].sort((a, b) => a.pickup.date.localeCompare(b.pickup.date) || a.booking_id.localeCompare(b.booking_id));
  const name = new Map(desk.emails().flatMap((e) => e.requests.map((r) => [r.matched_account?.account_id, r.matched_account?.company_name] as const)));
  const fresh = list.length - old.size;
  return (
    <div className="page">
      <header className="page-head"><h1>Bookings</h1><p>{list.length} trucks in Haulbook. {fresh ? `${fresh} booked by you this morning.` : 'You have not booked any yet.'}</p></header>
      <div className="sheet scroll"><table className="records">
        <thead><tr><th>Pickup</th><th>Route</th><th>Customer</th><th>Cargo</th><th className="num">Pallets</th><th className="num">Weight</th><th>Booking</th></tr></thead>
        <tbody>{list.map((b) => <tr key={b.booking_id}>
          <td>{day(b.pickup.date)}</td><td><strong>{cityOf(b.pickup.address)} to {cityOf(b.delivery.address)}</strong></td><td>{shortCompany(b.company_name ?? name.get(b.account_id) ?? b.account_id)}</td><td>{b.cargo.description}</td>
          <td className="num">{b.cargo.pallets}</td><td className="num">{kg(b.cargo.weight_kg)}</td><td>{old.has(b.booking_id) ? b.booking_id : <span className="chip green">{b.booking_id}</span>}</td></tr>)}</tbody>
      </table></div>
    </div>
  );
}

export function Activity() {
  const { desk } = useDesk();
  return <div className="page"><header className="page-head"><h1>Activity</h1><p>Every action and every booking result, newest first. {desk.audit.length} so far.</p></header><div className="sheet"><ActivityList /></div></div>;
}

export function ActivityList({ limit }: { limit?: number }) {
  const { desk } = useDesk();
  const items = [...desk.audit].reverse().slice(0, limit);
  return <ol className="activity">{items.map((a, i) => {
    const e = a.email_id ? desk.email(a.email_id) : null;
    return <li key={i}><time dateTime={a.at}>{localTime(a.at)}</time><div><strong>{a.action}</strong>{a.detail && <p>{a.detail}</p>}</div>{e && <Link to={`/app/inbox/${e.email.id}`}>{e.email.subject}</Link>}</li>;
  })}</ol>;
}
