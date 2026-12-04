import { useParams, useSearchParams, Link } from 'react-router-dom';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { Spinner, ErrorBox } from '../components/ui';
import { fmtDate, fmtMin, fmtMonth, money, scheduleText } from '../lib';

export default function Receipt() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const { user } = useApp();
  const q = sp.get('period') ? `?period=${sp.get('period')}` : '';
  const { data, error, loading, reload } = useLoad(() => api.get(`/bookings/${id}${q}`), [id, q]);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const { booking: b, visits, payments, statement: s } = data;
  const period = sp.get('period') || (visits[0] ? visits[0].date.slice(0, 7) : '');
  const vs = visits.filter((v) => v.date.slice(0, 7) === period);
  const ps = payments.filter((p) => p.period === period && p.status !== 'disputed');
  return (
    <div className="stack-lg">
      <div className="row between no-print"><Link to={`/bookings/${id}`} className="small">← Back to booking</Link><div className="row gap"><a className="btn" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`GharHelp receipt for ${fmtMonth(period)}\n${b.service}: ${b.helper.name}\nVisits counted: ${s.present} x ${money(s.rate)} = ${money(s.earned)}\nAdvances: ${money(s.advances)}, salary paid: ${money(s.salaryPaid)}\n${s.due < 0 ? 'Paid extra' : 'Balance due'}: ${money(Math.abs(s.due))}`)}`}>Share on WhatsApp</a><button className="btn btn-primary" onClick={() => window.print()}>Print / Save as PDF</button></div></div>
      <div className="card receipt stack">
        <div className="row between wrap"><div><h1 style={{ margin: 0 }}>GharHelp</h1><div className="muted small">Monthly receipt · {fmtMonth(period)}</div></div><div className="right small muted">Booking #{b.id}<br />Generated for {user.name}</div></div>
        <dl className="facts">
          <div><dt>Customer</dt><dd>{b.customer.name}</dd></div>
          <div><dt>Helper</dt><dd>{b.helper.name}</dd></div>
          <div><dt>Service</dt><dd>{b.service} · {scheduleText(b)}</dd></div>
          <div><dt>Rate</dt><dd>{money(b.rate)} per visit</dd></div>
        </dl>
        <h4 style={{ margin: 0 }}>Visits</h4>
        <table className="table"><thead><tr><th>Date</th><th>Time</th><th>Status</th></tr></thead>
          <tbody>{vs.map((v) => <tr key={v.id}><td>{fmtDate(v.date)}</td><td>{fmtMin(v.start_min)} – {fmtMin(v.end_min)}</td><td>{v.status}</td></tr>)}</tbody></table>
        <h4 style={{ margin: 0 }}>Payments recorded</h4>
        {ps.length === 0 ? <div className="muted small">No payments recorded for this month.</div> : (
          <table className="table"><thead><tr><th>Type</th><th>How</th><th>Status</th><th className="right">Amount</th></tr></thead>
            <tbody>{ps.map((p) => <tr key={p.id}><td>{p.type === 'advance' ? 'Advance' : 'Salary'}</td><td>{p.method.toUpperCase()}</td><td>{p.status === 'paid' ? 'awaiting confirmation' : p.status}</td><td className="right">{money(p.amount)}</td></tr>)}</tbody></table>
        )}
        <div className="receipt-sum">
          <div><span>Visits counted</span><b>{s.present}</b></div>
          <div><span>Earned ({s.present} × {money(s.rate)})</span><b>{money(s.earned)}</b></div>
          <div><span>Advances</span><b>{money(s.advances)}</b></div>
          <div><span>Salary paid</span><b>{money(s.salaryPaid)}</b></div>
          <div className="tot"><span>{s.due < 0 ? 'Paid extra' : 'Balance due'}</span><b>{money(Math.abs(s.due))}</b></div>
        </div>
        <div className="muted small">This is a record kept by GharHelp from entries made by both parties. GharHelp does not process or hold any money.</div>
      </div>
    </div>
  );
}
