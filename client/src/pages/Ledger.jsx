import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { Spinner, ErrorBox, Empty } from '../components/ui';
import { money, today, fmtMonth } from '../lib';

export default function Ledger() {
  const { user } = useApp();
  const [period, setPeriod] = useState(today().slice(0, 7));
  const { data, error, loading, reload } = useLoad(() => api.get(`/ledger?period=${period}`), [period]);
  const isHelper = user.role === 'helper';
  return (
    <div className="stack-lg">
      <div className="row between wrap gap">
        <h1 style={{ margin: 0 }}>{isHelper ? 'Earnings' : 'Payments'}</h1>
        <input className="input input-sm" type="month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} />
      </div>
      {loading && !data ? <Spinner /> : error ? <ErrorBox message={error} onRetry={reload} /> : (
        <>
          <div className="stat-cards">
            <div className="card"><div className="stat">{money(data.totals.earned)}</div><div className="muted small">{isHelper ? 'earned' : 'work done'} in {fmtMonth(period)}</div></div>
            <div className="card"><div className="stat">{money(data.totals.advances)}</div><div className="muted small">advances</div></div>
            <div className="card"><div className="stat">{money(data.totals.paid)}</div><div className="muted small">salary paid</div></div>
            <div className="card"><div className="stat">{money(Math.max(0, data.totals.due))}</div><div className="muted small">{isHelper ? 'still to receive' : 'still to pay'}</div></div>
          </div>
          {data.items.length === 0 ? <Empty icon="🧾" title="Nothing for this month">Visits and payments for {fmtMonth(period)} will show up here.</Empty> : (
            <div className="card table-wrap">
              <table className="table">
                <thead><tr><th>{isHelper ? 'Customer' : 'Helper'}</th><th>Service</th><th>Visits</th><th>Earned</th><th>Advances</th><th>Paid</th><th>Due</th><th /></tr></thead>
                <tbody>
                  {data.items.map((i) => (
                    <tr key={i.booking_id}>
                      <td>{i.other_name}</td><td>{i.service}</td>
                      <td>{i.present}{i.disputed ? <span className="muted small"> (+{i.disputed} disputed)</span> : ''}</td>
                      <td>{money(i.earned)}</td><td>{money(i.advances)}</td><td>{money(i.salaryPaid)}</td>
                      <td><b style={{ color: i.due > 0 ? 'var(--red-d)' : 'inherit' }}>{money(Math.max(0, i.due))}</b></td>
                      <td className="right"><Link to={`/bookings/${i.booking_id}`} className="btn btn-sm">Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted small">Only visits marked present and not disputed are counted. Payments are records of cash or UPI paid directly, since GharHelp does not handle money.</p>
        </>
      )}
    </div>
  );
}
