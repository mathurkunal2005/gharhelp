import { useState } from 'react';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { fmtDate, today } from '../lib';

export default function DaysOff() {
  const { toast } = useApp();
  const { data, reload } = useLoad(() => api.get('/helper/leaves'), []);
  const [d, setD] = useState('');
  const dates = data?.dates || [];
  const save = async (next) => {
    try { await api.put('/helper/leaves', { dates: next }); await reload(true); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="card stack">
      <h3>Days off</h3>
      <p className="muted small" style={{ margin: 0 }}>Customers see these dates on your profile and cannot book you on them. Existing bookings are not changed, so mark leave on those visits yourself.</p>
      <div className="row gap wrap">
        <input type="date" className="input" style={{ maxWidth: 200 }} min={today()} value={d} onChange={(e) => setD(e.target.value)} aria-label="Date off" />
        <button type="button" className="btn" disabled={!d || dates.includes(d)} onClick={() => { save([...dates, d]); setD(''); }}>Add day off</button>
      </div>
      {dates.length > 0 && <div className="chips tight">{dates.map((x) => <span key={x} className="tag">{fmtDate(x)} <button type="button" className="x" onClick={() => save(dates.filter((y) => y !== x))} aria-label={`Remove ${x}`}>×</button></span>)}</div>}
    </div>
  );
}
