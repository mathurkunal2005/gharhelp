import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useLoad } from '../context';
import { Spinner, ErrorBox } from '../components/ui';
import { DAYS, addDays, dateStr, fmtMin, fmtMonth, today } from '../lib';
import { gcalLink } from '../lib2';

export default function Calendar() {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [sel, setSel] = useState(today());
  const first = new Date(month + '-01T00:00:00');
  const start = addDays(dateStr(first), -first.getDay());
  const last = dateStr(new Date(first.getFullYear(), first.getMonth() + 1, 0));
  const end = addDays(last, 6 - new Date(last + 'T00:00:00').getDay());
  const { data, error, loading, reload } = useLoad(() => api.get(`/schedule?from=${start}&to=${end}`), [start, end]);
  const shift = (n) => { const d = new Date(first.getFullYear(), first.getMonth() + n, 1); setMonth(dateStr(d).slice(0, 7)); };
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const by = {};
  (data?.visits || []).forEach((v) => { (by[v.date] = by[v.date] || []).push(v); });
  const cells = [];
  for (let d = start; d <= end; d = addDays(d, 1)) cells.push(d);
  const dayVisits = by[sel] || [];
  return (
    <div className="stack-lg">
      <div className="row between wrap"><h1 style={{ margin: 0 }}>Calendar</h1>
        <div className="row gap"><button className="btn btn-sm" onClick={() => shift(-1)} aria-label="Previous month">‹</button><b>{fmtMonth(month)}</b><button className="btn btn-sm" onClick={() => shift(1)} aria-label="Next month">›</button></div></div>
      {loading && !data ? <Spinner /> : (
        <div className="card cal">
          <div className="cal-grid cal-head">{DAYS.map((d) => <div key={d}>{d}</div>)}</div>
          <div className="cal-grid">
            {cells.map((d) => {
              const n = (by[d] || []).length;
              return (
                <button key={d} type="button" className={`cal-cell ${d.slice(0, 7) !== month ? 'out' : ''} ${d === today() ? 'today' : ''} ${d === sel ? 'sel' : ''}`} onClick={() => setSel(d)}>
                  <span>{Number(d.slice(8))}</span>{n > 0 && <i className="cal-dot">{n}</i>}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="card stack">
        <h3 style={{ margin: 0 }}>{new Date(sel + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
        {dayVisits.length === 0 ? <div className="muted small">Nothing scheduled.</div> : dayVisits.map((v) => (
          <div key={v.id} className="row between wrap gap cal-item">
            <Link to={`/bookings/${v.booking_id}`}><b>{fmtMin(v.start_min)} – {fmtMin(v.end_min)}</b> · {v.service} · {v.other_name}</Link>
            <a className="btn btn-sm" target="_blank" rel="noreferrer" href={gcalLink(v, `${v.service} with ${v.other_name}`, v.locality)}>Add to Google Calendar</a>
          </div>
        ))}
      </div>
    </div>
  );
}
