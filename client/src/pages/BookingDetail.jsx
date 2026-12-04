import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { Spinner, ErrorBox, StatusBadge, Avatar, Modal, Field, Chip, Stars, StarPicker, TrustBadge } from '../components/ui';
import ReportModal from '../components/ReportModal';
import BookingForm from '../components/BookingForm';
import { LiveCard, ShareModal } from '../components/Live';
import Chat from '../components/Chat';
import { gcalLink, icsFile, mapsLink, download } from '../lib2';
import { useT } from '../i18n';
import { DAYS, scheduleText, fmtDate, fmtMin, fmtMonth, money, today, addDays, toInputTime, fromInputTime, fmtDuration, timeAgo } from '../lib';

const tagList = (v) => { try { return JSON.parse(v || '[]'); } catch { return []; } };
const DURATIONS = [30, 45, 60, 90, 120, 180, 240, 360, 480];
const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

// ------------------------------------------------------------------ small modals
function ReasonModal({ title, label, confirmText, danger, onClose, onSubmit, required }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await onSubmit(reason); onClose(); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <Field label={label}><textarea className="input" rows={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} required={required} autoFocus /></Field>
        {error && <div className="alert alert-red">{error}</div>}
        <div className="row gap end">
          <button type="button" className="btn" onClick={onClose}>Back</button>
          <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>{busy ? 'Please wait...' : confirmText}</button>
        </div>
      </form>
    </Modal>
  );
}

function CounterModal({ b, onClose, onSubmit }) {
  const [f, setF] = useState({ start_date: b.start_date, end_date: b.end_date, dows: b.dows, time: toInputTime(b.start_min), duration_min: b.duration_min });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { start_date: f.start_date, start_min: fromInputTime(f.time), duration_min: Number(f.duration_min) };
      if (b.type === 'recurring') { body.end_date = f.end_date; body.dows = f.dows; }
      await onSubmit(body);
      onClose();
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Modal title="Suggest a different time" onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <p className="muted small">Requested: {scheduleText(b)}. Change what does not suit you. The customer can accept or decline your suggestion.</p>
        <div className="grid2">
          <Field label={b.type === 'recurring' ? 'Start date' : 'Date'}><input className="input" type="date" min={today()} value={f.start_date} onChange={(e) => set('start_date', e.target.value)} required /></Field>
          {b.type === 'recurring' && <Field label="Until"><input className="input" type="date" min={f.start_date} value={f.end_date} onChange={(e) => set('end_date', e.target.value)} required /></Field>}
        </div>
        {b.type === 'recurring' && (
          <Field label="Days"><div className="chips">{DAYS.map((d, i) => (
            <Chip key={d} active={f.dows.includes(i)} onClick={() => set('dows', f.dows.includes(i) ? f.dows.filter((x) => x !== i) : [...f.dows, i])}>{d}</Chip>
          ))}</div></Field>
        )}
        <div className="grid2">
          <Field label="Start time"><input className="input" type="time" value={f.time} onChange={(e) => set('time', e.target.value)} required /></Field>
          <Field label="Duration"><select className="input" value={f.duration_min} onChange={(e) => set('duration_min', e.target.value)}>{DURATIONS.map((d) => <option key={d} value={d}>{fmtDuration(d)}</option>)}</select></Field>
        </div>
        {error && <div className="alert alert-red">{error}</div>}
        <div className="row gap end">
          <button type="button" className="btn" onClick={onClose}>Back</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Sending...' : 'Send suggestion'}</button>
        </div>
      </form>
    </Modal>
  );
}

function SosModal({ bookingId, onClose }) {
  const { toast } = useApp();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/sos', { booking_id: bookingId, message });
      toast(`SOS sent. ${r.alerted} has been alerted.`, 'success');
      onClose();
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Modal title="Send an SOS alert" onClose={onClose}>
      <div className="stack">
        <p>This sends an alert message with your name and phone to your emergency contact. <b>If you are in danger, call 112 right away.</b></p>
        <Field label="What is happening? (optional)"><textarea className="input" rows={2} maxLength={200} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
        {error && <div className="alert alert-red">{error} {error.includes('emergency contact') && <Link to="/account">Add one now</Link>}</div>}
        <div className="row gap end">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-danger" onClick={send} disabled={busy}>{busy ? 'Sending...' : 'Send SOS'}</button>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ visits table
function VisitsTable({ visits, role, run }) {
  const [showAll, setShowAll] = useState(false);
  const t = today();
  const nm = nowMinutes();
  const past = visits.filter((v) => v.date < t || (v.date === t && v.start_min <= nm));
  const upcoming = visits.filter((v) => !past.includes(v));
  const shown = showAll ? visits : [...past.slice(-8), ...upcoming.slice(0, 6)];
  const hidden = visits.length - shown.length;
  return (
    <div className="card stack">
      <div className="row between wrap">
        <h3 style={{ margin: 0 }}>Visits & attendance</h3>
        <span className="muted small">Mark what happened. The other person can confirm or dispute it, and disputed visits are not counted in the payment.</span>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Date</th><th>Time</th><th>Status</th><th>Check</th><th /></tr></thead>
          <tbody>
            {shown.map((v) => {
              const started = v.date < t || (v.date === t && v.start_min <= nm);
              const markedByMe = v.marked_by === role;
              const canJudge = v.status === 'scheduled' && started;
              const canLeave = v.status === 'scheduled' && (v.date >= t);
              const needsMyConfirm = v.marked_by && !markedByMe && v.confirm_state === 0 && ['present', 'absent', 'leave'].includes(v.status);
              return (
                <tr key={v.id} className={v.status === 'cancelled' ? 'dim' : ''}>
                  <td>{fmtDate(v.date)}</td>
                  <td className="nowrap">{fmtMin(v.start_min)}</td>
                  <td><StatusBadge kind="visit" status={v.status} /></td>
                  <td className="small">
                    {v.marked_by && v.confirm_state === 1 && <span style={{ color: 'var(--green-d)' }}>✔ Confirmed</span>}
                    {v.marked_by && v.confirm_state === -1 && <span style={{ color: 'var(--red-d)' }}>✖ Disputed</span>}
                    {v.marked_by && v.confirm_state === 0 && <span className="muted">Marked by {markedByMe ? 'you' : v.marked_by}, awaiting {markedByMe ? 'other side' : 'you'}</span>}
                  </td>
                  <td className="right nowrap">
                    {canJudge && <><button className="btn btn-sm btn-ok" onClick={() => run(() => api.post(`/visits/${v.id}/mark`, { status: 'present' }), 'Marked present')}>Present</button>{' '}
                      <button className="btn btn-sm" onClick={() => run(() => api.post(`/visits/${v.id}/mark`, { status: 'absent' }), 'Marked absent')}>Absent</button>{' '}</>}
                    {canLeave && <button className="btn btn-sm" onClick={() => run(() => api.post(`/visits/${v.id}/mark`, { status: 'leave' }), 'Marked on leave')}>Leave</button>}
                    {needsMyConfirm && <><button className="btn btn-sm btn-ok" onClick={() => run(() => api.post(`/visits/${v.id}/confirm`, { confirm: true }), 'Confirmed')}>Confirm</button>{' '}
                      <button className="btn btn-sm btn-danger-o" onClick={() => run(() => api.post(`/visits/${v.id}/confirm`, { confirm: false }), 'Disputed')}>Dispute</button></>}
                    {markedByMe && ['present', 'absent', 'leave'].includes(v.status) && v.confirm_state !== 1 &&
                      <button className="linklike small" onClick={() => run(() => api.post(`/visits/${v.id}/mark`, { status: 'scheduled' }), 'Reset')}>Undo</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(hidden > 0 || showAll) && <button className="linklike" onClick={() => setShowAll((s) => !s)}>{showAll ? 'Show fewer' : `Show all ${visits.length} visits`}</button>}
    </div>
  );
}

// ------------------------------------------------------------------ payments
function Payments({ b, payments, statement, periods, period, setPeriod, role, run }) {
  const [form, setForm] = useState({ type: 'salary', amount: '', method: 'cash', note: '' });
  const [error, setError] = useState('');
  const canPay = b.actions.includes('pay');
  const record = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await run(() => api.post(`/bookings/${b.id}/payments`, { ...form, amount: Number(form.amount), period }), 'Payment recorded');
      setForm((f) => ({ ...f, amount: '', note: '' }));
    } catch (err) { setError(err.message); }
  };
  const s = statement;
  return (
    <div className="card stack">
      <div className="row between wrap">
        <h3 style={{ margin: 0 }}>Monthly statement</h3>
        <div className="row gap">
          <Link className="btn btn-sm" to={`/bookings/${b.id}/receipt?period=${period}`}>Receipt</Link>
          <select className="input input-sm" value={period} onChange={(e) => setPeriod(e.target.value)}>
            {periods.map((p) => <option key={p} value={p}>{fmtMonth(p)}</option>)}
          </select>
        </div>
      </div>
      <div className="stat-grid">
        <div><div className="stat">{s.present}</div><div className="muted small">visits counted</div></div>
        <div><div className="stat">{money(s.earned)}</div><div className="muted small">earned ({s.present} × {money(s.rate)})</div></div>
        <div><div className="stat">{money(s.advances)}</div><div className="muted small">advances given</div></div>
        <div><div className="stat">{money(s.salaryPaid)}</div><div className="muted small">salary paid</div></div>
        <div className={s.due > 0 ? 'stat-due' : ''}><div className="stat">{money(Math.max(0, s.due))}</div><div className="muted small">{s.due < 0 ? `paid ${money(-s.due)} extra` : 'still due'}</div></div>
      </div>
      <div className="small muted">
        Absent: {s.absent} · On leave: {s.leave} · Disputed (not counted): {s.disputed} · Still to happen: {s.scheduled}
      </div>

      {payments.filter((p) => p.period === period).length > 0 && (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>When</th><th>Type</th><th>Amount</th><th>How</th><th>Status</th><th /></tr></thead>
          <tbody>
            {payments.filter((p) => p.period === period).map((p) => (
              <tr key={p.id}>
                <td className="small">{timeAgo(p.created_at)}</td>
                <td>{p.type === 'advance' ? 'Advance' : 'Salary'}{p.note && <div className="small muted">{p.note}</div>}</td>
                <td><b>{money(p.amount)}</b></td>
                <td className="small">{p.method.toUpperCase()}</td>
                <td><span className={`badge badge-${p.status === 'confirmed' ? 'green' : p.status === 'disputed' ? 'red' : 'amber'}`}>{p.status === 'paid' ? 'Awaiting confirmation' : p.status}</span></td>
                <td className="right nowrap">
                  {role === 'helper' && p.status === 'paid' && <>
                    <button className="btn btn-sm btn-ok" onClick={() => run(() => api.post(`/payments/${p.id}/confirm`, { confirm: true }), 'Payment confirmed')}>I received it</button>{' '}
                    <button className="btn btn-sm btn-danger-o" onClick={() => run(() => api.post(`/payments/${p.id}/confirm`, { confirm: false }), 'Payment disputed')}>Dispute</button></>}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      {canPay && (
        <form onSubmit={record} className="pay-form">
          <h4 style={{ margin: 0 }}>Record a payment</h4>
          <div className="grid4">
            <Field label="Type"><select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value, amount: e.target.value === 'salary' && s.due > 0 ? String(s.due) : form.amount })}>
              <option value="salary">Salary</option><option value="advance">Advance</option></select></Field>
            <Field label="Amount (₹)"><input className="input" type="number" min="1" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder={s.due > 0 ? String(s.due) : ''} required /></Field>
            <Field label="Paid by"><select className="input" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}><option value="cash">Cash</option><option value="upi">UPI</option></select></Field>
            <Field label="Note"><input className="input" maxLength={200} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Optional" /></Field>
          </div>
          {form.method === 'upi' && role === 'customer' && (b.helper.upi_id && Number(form.amount) > 0 ? (
            <div className="alert alert-green row between wrap gap">
              <span className="small">Pay {money(form.amount)} to <b>{b.helper.upi_id}</b> in your UPI app, then press Record.</span>
              <a className="btn btn-sm btn-primary" href={`upi://pay?${new URLSearchParams({ pa: b.helper.upi_id, pn: b.helper.name, am: String(Number(form.amount)), cu: 'INR', tn: `GharHelp ${b.service} ${period}` })}`}>Pay with UPI app</a>
            </div>
          ) : <div className="small muted">{b.helper.upi_id ? 'Enter an amount to get a UPI pay button.' : 'This helper has not added a UPI ID yet. Ask them in chat.'}</div>)}
          {error && <div className="alert alert-red">{error}</div>}
          <div className="row between wrap">
            <span className="muted small">GharHelp only records this. You pay the helper directly. Salary for {fmtMonth(period)} cannot exceed what is due; extra money goes in as an advance.</span>
            <button className="btn btn-primary">Record</button>
          </div>
        </form>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ review
const TAGS = {
  customer: ['On time', 'Clean work', 'Polite', 'Trustworthy', 'Hard working', 'Flexible'],
  helper: ['Respectful', 'Pays on time', 'Clear instructions', 'Friendly'],
};
function ReviewBox({ b, run }) {
  const { t } = useT();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [tags, setTags] = useState([]);
  const other = b.role === 'customer' ? b.helper : b.customer;
  const toggle = (x) => setTags((s) => (s.includes(x) ? s.filter((y) => y !== x) : s.length < 4 ? [...s, x] : s));
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>Rate {other.name}</h3>
      <StarPicker value={rating} onChange={setRating} />
      <div><div className="label">{t('What went well?')}</div>
        <div className="chips tight">{TAGS[b.role].map((x) => <Chip key={x} active={tags.includes(x)} onClick={() => toggle(x)}>{t(x)}</Chip>)}</div></div>
      <textarea className="input" rows={2} maxLength={400} placeholder="Say a few words (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
      <div><button className="btn btn-primary" onClick={() => run(() => api.post(`/bookings/${b.id}/review`, { rating, comment, tags }), 'Thanks for the review')}>{t('Submit review')}</button></div>
    </div>
  );
}

// ------------------------------------------------------------------ page
export default function BookingDetail() {
  const { id } = useParams();
  const { toast, reloadMe } = useApp();
  const [period, setPeriod] = useState('');
  const { data, error, loading, reload } = useLoad(() => api.get(`/bookings/${id}${period ? `?period=${period}` : ''}`), [id, period]);
  const [modal, setModal] = useState(null);
  const [again, setAgain] = useState(null);
  const { t } = useT();
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const { booking: b, visits, payments, reviews, periods, statement } = data;
  const other = b.role === 'customer' ? b.helper : b.customer;
  const has = (a) => b.actions.includes(a);
  const curPeriod = period || statement.period;
  const periodList = periods.length ? periods : [statement.period];

  const run = async (fn, okMsg) => {
    try {
      const r = await fn();
      if (okMsg) toast(okMsg, 'success');
      if (r?.auto_declined?.length) toast(`${r.auto_declined.length} overlapping request(s) were declined automatically.`, 'info');
      reload();
      reloadMe();
      return r;
    } catch (e) {
      toast(e.message, 'error');
      throw e;
    }
  };
  const rebook = async () => {
    try {
      const r = await api.get(`/helpers/${b.helper.id}`);
      if (!r.helper.active) { toast('This helper is not taking requests right now', 'error'); return; }
      setAgain({ helper: r.helper, initial: { service: b.service, time: toInputTime(b.start_min), duration_min: b.duration_min, address: b.address || '', locality: b.locality || '', notes: b.notes || '', ...(b.type === 'recurring' ? { type: 'recurring', dows: b.dows } : {}) } });
    } catch (e) { toast(e.message, 'error'); }
  };
  const todayVisit = ['ACCEPTED', 'ACTIVE'].includes(b.status) ? visits.find((v) => v.date === today() && ['scheduled', 'present'].includes(v.status)) : null;
  const act = (path, body, msg) => run(() => api.post(`/bookings/${b.id}/${path}`, body || {}), msg).catch(() => {});

  return (
    <div className="stack-lg">
      <Link to="/bookings" className="small">← All bookings</Link>
      <div className="card stack">
        <div className="row gap wrap">
          <Avatar name={other.name} size={56} />
          <div className="grow">
            <div className="row gap wrap"><h1 style={{ margin: 0 }}>{b.service}</h1><StatusBadge status={b.status} /></div>
            <div className="muted">
              {b.role === 'customer' ? 'Helper' : 'Customer'}:{' '}
              {b.role === 'customer' ? <Link to={`/helpers/${other.id}`}>{other.name}</Link> : <b>{other.name}</b>}
              {b.role === 'customer' && <> <TrustBadge score={b.helper.trust_score} /></>}
              {b.role === 'helper' && b.customer.rating.avg !== null && <> <Stars value={b.customer.rating.avg} count={b.customer.rating.count} /></>}
            </div>
          </div>
          <div className="right"><div className="price big">{money(b.rate)}</div><div className="muted small">per visit</div></div>
        </div>
        <dl className="facts">
          <div><dt>Schedule</dt><dd>{scheduleText(b)}</dd></div>
          <div><dt>Visits</dt><dd>{b.type === 'recurring' ? `${b.counts.total || '?'} planned` : '1'}{b.counts.present ? ` · ${b.counts.present} done` : ''}</dd></div>
          <div><dt>Where</dt><dd>{b.address || `${b.locality} (full address shared after you accept)`}{' '}<a className="small" target="_blank" rel="noreferrer" href={mapsLink(b.address || b.locality)}>Open in Google Maps</a></dd></div>
          {other.phone && <div><dt>Phone</dt><dd><a href={`tel:${other.phone}`}>+91 {other.phone}</a></dd></div>}
          {b.notes && <div><dt>Notes</dt><dd>{b.notes}</dd></div>}
          {b.decline_reason && <div><dt>{b.status === 'CANCELLED' ? 'Cancel reason' : 'Reason'}</dt><dd>{b.decline_reason}{b.cancelled_by ? ` (cancelled by ${b.cancelled_by})` : ''}</dd></div>}
          {['REQUESTED', 'COUNTERED'].includes(b.status) && b.expires_at && <div><dt>Reply by</dt><dd>{new Date(b.expires_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</dd></div>}
        </dl>

        {b.status === 'COUNTERED' && b.counter && (
          <div className="alert alert-blue">
            <b>Counter-offer:</b> {scheduleText({ ...b, ...b.counter })}
            {b.role === 'customer' && has('accept_counter') && (
              <div className="row gap" style={{ marginTop: 10 }}>
                <button className="btn btn-primary btn-sm" onClick={() => act('accept-counter', {}, 'Booking confirmed')}>Accept new time</button>
                <button className="btn btn-sm" onClick={() => act('decline-counter', {}, 'Counter-offer declined')}>Decline</button>
              </div>
            )}
            {b.role === 'helper' && <div className="small">Waiting for the customer to answer.</div>}
          </div>
        )}
        {b.status === 'REQUESTED' && b.role === 'customer' && <div className="alert alert-amber">Waiting for {other.name} to reply (they have 24 hours).</div>}

        <div className="row gap wrap">
          {has('accept') && <button className="btn btn-primary" onClick={() => act('accept', {}, 'Request accepted')}>Accept</button>}
          {has('counter') && <button className="btn" onClick={() => setModal('counter')}>Suggest another time</button>}
          {has('decline') && <button className="btn btn-danger-o" onClick={() => setModal('decline')}>Decline</button>}
          {has('cancel') && <button className="btn btn-danger-o" onClick={() => setModal('cancel')}>Cancel {['REQUESTED', 'COUNTERED'].includes(b.status) ? 'request' : 'booking'}</button>}
          {['ACCEPTED', 'ACTIVE'].includes(b.status) && visits.some((v) => v.status === 'scheduled') && <button className="btn" onClick={() => download(`gharhelp-booking-${b.id}.ics`, icsFile(visits.filter((v) => v.status === 'scheduled'), `${b.service} with ${other.name}`, b.address || b.locality))}>Add to calendar</button>}
          {b.role === 'customer' && ['ACCEPTED', 'ACTIVE'].includes(b.status) && <button className="btn" onClick={() => setModal('share')}>{t('Share with family')}</button>}
          {b.role === 'customer' && ['COMPLETED', 'CANCELLED', 'DECLINED', 'EXPIRED'].includes(b.status) && <button className="btn btn-accent" onClick={rebook}>↻ {t('Book again')}</button>}
          {has('sos') && <button className="btn btn-danger" onClick={() => setModal('sos')}>🚨 SOS</button>}
          {['ACCEPTED', 'ACTIVE', 'COMPLETED', 'CANCELLED'].includes(b.status) && <button className="btn" onClick={() => setModal('report')}>Report {b.role === 'customer' ? 'helper' : 'customer'}</button>}
        </div>
      </div>

      {['ACCEPTED', 'ACTIVE'].includes(b.status) && <Chat bookingId={b.id} otherName={other.name} />}
      {todayVisit && <LiveCard visit={todayVisit} role={b.role} helperName={b.helper.name} run={(fn) => run(fn).catch(() => {})} />}
      {visits.length > 0 && <VisitsTable visits={visits} role={b.role} run={(fn, m) => run(fn, m).catch(() => {})} />}
      {visits.length > 0 && (
        <Payments b={b} payments={payments} statement={statement} periods={periodList} period={curPeriod} setPeriod={setPeriod} role={b.role}
          run={(fn, m) => run(fn, m)} />
      )}
      {has('review') && <ReviewBox b={b} run={(fn, m) => run(fn, m).catch(() => {})} />}
      {reviews.length > 0 && (
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Reviews for this booking</h3>
          {reviews.map((r) => (
            <div key={r.id} className="review"><div className="row between"><b>{r.reviewer_name}</b><Stars value={r.rating} /></div>{r.comment && <p>{r.comment}</p>}{tagList(r.tags).length > 0 && <div className="chips tight" style={{ marginTop: 6 }}>{tagList(r.tags).map((x) => <span key={x} className="tag tag-green">{x}</span>)}</div>}</div>
          ))}
        </div>
      )}

      {modal === 'decline' && <ReasonModal title="Decline this request" label="Reason (the customer will see it)" confirmText="Decline request" danger onClose={() => setModal(null)} onSubmit={(reason) => run(() => api.post(`/bookings/${b.id}/decline`, { reason }), 'Request declined')} />}
      {modal === 'cancel' && <ReasonModal title="Cancel this booking" label="Why are you cancelling?" confirmText="Cancel booking" danger onClose={() => setModal(null)} onSubmit={(reason) => run(() => api.post(`/bookings/${b.id}/cancel`, { reason }), 'Booking cancelled')} />}
      {modal === 'counter' && <CounterModal b={b} onClose={() => setModal(null)} onSubmit={(body) => run(() => api.post(`/bookings/${b.id}/counter`, body), 'Suggestion sent')} />}
      {modal === 'share' && <ShareModal bookingId={b.id} onClose={() => setModal(null)} />}
      {again && <BookingForm helper={again.helper} initial={again.initial} onClose={() => setAgain(null)} />}
      {modal === 'sos' && <SosModal bookingId={b.id} onClose={() => setModal(null)} />}
      {modal === 'report' && <ReportModal targetId={other.id} targetName={other.name} bookingId={b.id} onClose={() => setModal(null)} />}
    </div>
  );
}
