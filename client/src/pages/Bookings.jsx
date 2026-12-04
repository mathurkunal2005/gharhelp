import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { Spinner, ErrorBox, Empty, StatusBadge, Avatar } from '../components/ui';
import { scheduleText, money } from '../lib';

const TABS = [['pending', 'Pending'], ['active', 'Active'], ['past', 'Past']];

export function BookingCard({ b }) {
  const other = b.role === 'customer' ? b.helper : b.customer;
  const needsMe = b.actions.some((a) => ['accept', 'accept_counter'].includes(a));
  return (
    <Link to={`/bookings/${b.id}`} className={`card booking-card ${needsMe ? 'needs-me' : ''}`}>
      <div className="row gap">
        <Avatar name={other.name} />
        <div className="grow">
          <div className="row between wrap">
            <b>{b.service} · {other.name}</b>
            <StatusBadge status={b.status} />
          </div>
          <div className="small muted">{scheduleText(b)}</div>
          <div className="small muted">
            {b.type === 'recurring' ? `${b.counts.total} visits` : '1 visit'} · {money(b.rate)}/visit
            {b.counts.present > 0 && ` · ${b.counts.present} done`}
            {b.next_visit && ` · next ${b.next_visit.date}`}
          </div>
          {needsMe && <div className="small" style={{ color: 'var(--amber-d)', marginTop: 4 }}>
            {b.actions.includes('accept') ? '⏳ Waiting for your reply' : '⏳ A counter-offer needs your answer'}
          </div>}
        </div>
      </div>
    </Link>
  );
}

export default function Bookings() {
  const { user } = useApp();
  const [tab, setTab] = useState('pending');
  const { data, error, loading, reload } = useLoad(() => api.get('/bookings'), []);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const groups = {
    pending: data.bookings.filter((b) => ['REQUESTED', 'COUNTERED'].includes(b.status)),
    active: data.bookings.filter((b) => ['ACCEPTED', 'ACTIVE'].includes(b.status)),
    past: data.bookings.filter((b) => ['COMPLETED', 'DECLINED', 'EXPIRED', 'CANCELLED'].includes(b.status)),
  };
  return (
    <div className="stack-lg">
      <div className="row between wrap"><h1 style={{ margin: 0 }}>{user.role === 'helper' ? 'Requests & jobs' : 'My bookings'}</h1><Link to="/calendar" className="btn btn-sm">Calendar view</Link></div>
      <div className="tabs">
        {TABS.map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l} <span className="count-pill">{groups[k].length}</span></button>
        ))}
      </div>
      {groups[tab].length === 0 ? (
        <Empty icon={tab === 'pending' ? '⏳' : tab === 'active' ? '📅' : '🗂'} title={`No ${tab} bookings`}>
          {user.role === 'customer' ? <>Find a helper on the <Link to="/">search page</Link>.</> : 'New requests from customers will show up here.'}
        </Empty>
      ) : (
        <div className="stack">{groups[tab].map((b) => <BookingCard key={b.id} b={b} />)}</div>
      )}
    </div>
  );
}
