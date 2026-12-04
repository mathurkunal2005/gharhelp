import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { Spinner, ErrorBox, Stars, TrustBadge, Avatar, Empty } from '../components/ui';
import BookingForm from '../components/BookingForm';
import ReportModal from '../components/ReportModal';
import { DAYS_LONG, fmtMin, money, fmtDate } from '../lib';

const tagList = (v) => { try { return JSON.parse(v || '[]'); } catch { return []; } };

function Meter({ label, value }) {
  return (
    <div className="meter">
      <div className="row between small"><span>{label}</span><b>{value}%</b></div>
      <div className="bar"><div style={{ width: `${value}%` }} /></div>
    </div>
  );
}

export default function HelperProfile() {
  const { id } = useParams();
  const { user, toast } = useApp();
  const { data, error, loading, reload } = useLoad(() => api.get(`/helpers/${id}`), [id]);
  const [booking, setBooking] = useState(false);
  const [report, setReport] = useState(false);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} />;
  const { helper: h, rating, trust, stats, reviews, favorite, blocked } = data;
  const isSelf = user.id === h.id;
  const isCustomer = user.role === 'customer';

  const toggleFav = async () => {
    try {
      if (favorite) await api.del(`/favorites/${h.id}`); else await api.post(`/favorites/${h.id}`);
      reload();
    } catch (e) { toast(e.message, 'error'); }
  };
  const toggleBlock = async () => {
    if (!blocked && !window.confirm(`Block ${h.name}? They will disappear from your search and cannot be booked.`)) return;
    try {
      if (blocked) await api.del(`/blocks/${h.id}`); else await api.post(`/blocks/${h.id}`);
      toast(blocked ? 'Unblocked' : 'Blocked', 'success');
      reload();
    } catch (e) { toast(e.message, 'error'); }
  };
  const avail = [...h.availability].sort((a, b) => a.dow - b.dow);

  return (
    <div className="stack-lg">
      <Link to={isCustomer ? '/' : '/profile'} className="small">← Back</Link>
      {isSelf && <div className="alert alert-blue">This is how customers see your profile. <Link to="/profile">Edit profile</Link></div>}
      {h.suspended && <div className="alert alert-red">This profile is currently paused after multiple reports.</div>}
      <div className="card">
        <div className="row gap wrap">
          <Avatar name={h.name} size={72} />
          <div className="grow">
            <h1 style={{ margin: 0 }}>{h.name}</h1>
            <div className="muted">{h.locality} · {h.experience_years} years of experience · member since {fmtDate(h.member_since.slice(0, 10), true)}</div>
            <div className="row gap wrap" style={{ marginTop: 8 }}>
              <TrustBadge score={h.trust_score} big />
              <Stars value={rating.avg} count={rating.count} size={18} />
              {h.id_submitted ? <span className="tag tag-green" title="GharHelp does not verify IDs">ID submitted</span> : <span className="tag">No ID uploaded</span>}
            </div>
          </div>
          <div className="right">
            <div className="price big">{money(h.rate_per_visit)}</div>
            <div className="muted small">per visit</div>
          </div>
        </div>
        {isCustomer && !blocked && (
          <div className="row gap wrap" style={{ marginTop: 16 }}>
            <button className="btn btn-primary" onClick={() => setBooking(true)} disabled={!h.active}>{h.active ? 'Book this helper' : 'Not taking requests'}</button>
            <button className="btn" onClick={toggleFav}>{favorite ? '♥ In trusted helpers' : '♡ Add to trusted helpers'}</button>
            <button className="btn" onClick={() => setReport(true)}>Report</button>
            <button className="btn" onClick={toggleBlock}>Block</button>
          </div>
        )}
        {isCustomer && blocked && <div className="alert alert-amber" style={{ marginTop: 16 }}>You blocked this helper. <button className="linklike" onClick={toggleBlock}>Unblock</button></div>}
      </div>

      <div className="grid2 align-start">
        <div className="card stack">
          <h3>About</h3>
          <p>{h.bio || 'No description yet.'}</p>
          <div><div className="label">Services</div><div className="chips tight">{h.services.map((s) => <span key={s} className="tag">{s}</span>)}</div></div>
          <div><div className="label">Works in</div><div className="chips tight">{h.areas.length ? h.areas.map((a) => <span key={a} className="tag">{a}</span>) : <span className="muted small">{h.locality}</span>}</div></div>
          {h.days_off?.length > 0 && <div><div className="label">Days off</div><div className="chips tight">{h.days_off.slice(0, 12).map((d) => <span key={d} className="tag tag-amber">{fmtDate(d)}</span>)}</div></div>}
          <div>
            <div className="label">Weekly availability</div>
            <table className="mini"><tbody>
              {avail.map((a) => <tr key={a.dow}><td>{DAYS_LONG[a.dow]}</td><td>{fmtMin(a.start_min)} - {fmtMin(a.end_min)}</td></tr>)}
            </tbody></table>
          </div>
        </div>
        <div className="card stack">
          <h3>Why this trust score?</h3>
          <p className="muted small">Built from real activity: 50% ratings, 20% finished jobs, 20% reply rate, 10% attendance, minus penalties for reports.</p>
          <Meter label="Completes accepted jobs" value={trust.completion} />
          <Meter label="Replies to requests" value={trust.response} />
          <Meter label="Turns up for visits" value={trust.attendance} />
          <div className="small muted">{stats.jobs} jobs · {stats.visits_done} visits completed{trust.reports ? ` · ${trust.reports} open report(s)` : ''}</div>
        </div>
      </div>

      <div className="card stack">
        <h3>Reviews ({rating.count})</h3>
        {reviews.length === 0 ? <Empty icon="⭐" title="No reviews yet">Reviews appear after the first completed job.</Empty> : reviews.map((r) => (
          <div key={r.id} className="review">
            <div className="row between"><b>{r.reviewer_name}</b><Stars value={r.rating} /></div>
            <div className="small muted">{r.service} · {fmtDate(r.created_at.slice(0, 10))}</div>
            {r.comment && <p>{r.comment}</p>}
            {tagList(r.tags).length > 0 && <div className="chips tight" style={{ marginTop: 6 }}>{tagList(r.tags).map((x) => <span key={x} className="tag tag-green">{x}</span>)}</div>}
          </div>
        ))}
      </div>

      {booking && <BookingForm helper={h} onClose={() => setBooking(false)} />}
      {report && <ReportModal targetId={h.id} targetName={h.name} onClose={() => setReport(false)} onDone={reload} />}
    </div>
  );
}
