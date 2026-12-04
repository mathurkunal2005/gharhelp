import FactCards from '../components/FactCards';
import Earnings from '../components/Earnings';
import Checklist from '../components/Checklist';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { Spinner, ErrorBox, Empty, Stars, TrustBadge, StatusBadge } from '../components/ui';
import { BookingCard } from './Bookings';
import { fmtDate, fmtMin, money, today, addDays } from '../lib';

export default function Dashboard() {
  const { me, user, toast, reloadMe } = useApp();
  const bookings = useLoad(() => api.get('/bookings'), []);
  const sched = useLoad(() => api.get(`/schedule?from=${today()}&to=${addDays(today(), 6)}`), []);
  const ledger = useLoad(() => api.get('/ledger'), []);
  if (bookings.loading && !bookings.data) return <Spinner />;
  if (bookings.error) return <ErrorBox message={bookings.error} onRetry={bookings.reload} />;

  const p = me.profile;
  const missing = [];
  if (!p.rate_per_visit) missing.push('your rate per visit');
  if (!me.services.length) missing.push('the services you offer');
  if (!me.availability.length) missing.push('your weekly availability');
  const pending = bookings.data.bookings.filter((b) => b.status === 'REQUESTED');
  const countered = bookings.data.bookings.filter((b) => b.status === 'COUNTERED');
  const visits = sched.data?.visits || [];
  const byDate = visits.reduce((m, v) => { (m[v.date] = m[v.date] || []).push(v); return m; }, {});
  const todays = byDate[today()] || [];

  const toggleActive = async () => {
    try { await api.put('/helper/profile', { active: !p.active }); await reloadMe(); toast(p.active ? 'You will not receive new requests' : 'You are visible again', 'success'); }
    catch (e) { toast(e.message, 'error'); }
  };
  const appeal = async () => {
    try { await api.post('/helper/appeal'); await reloadMe(); toast('Your profile is visible again', 'success'); }
    catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="stack-lg">
      <Checklist />
      <FactCards kind="helper" />
      <Earnings />
      <div className="row between wrap gap">
        <div>
          <h1 style={{ margin: 0 }}>Hello, {user.name.split(' ')[0]} 👋</h1>
          <div className="row gap wrap" style={{ marginTop: 6 }}><TrustBadge score={p.trust_score} big /><Stars value={p.rating_avg} count={p.rating_count} size={16} /></div>
        </div>
        <label className="switch" title="Turn off to stop receiving new requests">
          <input type="checkbox" checked={!!p.active} onChange={toggleActive} /> <span>{p.active ? 'Accepting requests' : 'Not accepting requests'}</span>
        </label>
      </div>

      {p.suspended ? (
        <div className="alert alert-red">
          <b>Your profile is paused.</b> Several customers reported you, so you are hidden from search. After the cooling-off period you can appeal.
          <div style={{ marginTop: 8 }}><button className="btn btn-sm" onClick={appeal}>Appeal and restore profile</button></div>
        </div>
      ) : missing.length > 0 && (
        <div className="alert alert-amber">Customers cannot find you yet. Please add {missing.join(', ')}. <Link to="/profile">Complete profile</Link></div>
      )}

      <div className="stat-cards">
        <div className="card"><div className="stat">{pending.length + countered.length}</div><div className="muted small">waiting for a reply</div></div>
        <div className="card"><div className="stat">{todays.length}</div><div className="muted small">visits today</div></div>
        <div className="card"><div className="stat">{ledger.data ? money(ledger.data.totals.earned) : '-'}</div><div className="muted small">earned this month</div></div>
        <div className="card"><div className="stat">{ledger.data ? money(Math.max(0, ledger.data.totals.due)) : '-'}</div><div className="muted small">still to receive</div></div>
      </div>

      <section className="stack">
        <h2>Needs your reply</h2>
        {pending.length === 0 ? <Empty icon="✅" title="No new requests">New requests appear here. You have 24 hours to reply to each one.</Empty>
          : pending.map((b) => <BookingCard key={b.id} b={b} />)}
        {countered.length > 0 && <><h3>Waiting for the customer</h3>{countered.map((b) => <BookingCard key={b.id} b={b} />)}</>}
      </section>

      <section className="stack">
        <div className="row between"><h2 style={{ margin: 0 }}>Your week</h2><Link to="/bookings" className="small">All bookings →</Link></div>
        {visits.length === 0 ? <Empty icon="📅" title="Nothing scheduled this week" /> : (
          <div className="card stack">
            {Object.entries(byDate).map(([date, vs]) => (
              <div key={date} className="day-row">
                <div className="day-label"><b>{fmtDate(date)}</b>{date === today() && <span className="tag tag-green">Today</span>}</div>
                <div className="stack tight">
                  {vs.map((v) => (
                    <Link key={v.id} to={`/bookings/${v.booking_id}`} className="visit-pill">
                      <span className="mono small">{fmtMin(v.start_min)}</span> <b>{v.service}</b> · {v.other_name} · {v.locality}
                      {v.status !== 'scheduled' && <StatusBadge kind="visit" status={v.status} />}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
