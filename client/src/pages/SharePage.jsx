import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Stepper } from '../components/Live';
import Icon from '../components/Icon';
import { fmtDate, fmtMin } from '../lib';

export default function SharePage() {
  const { token } = useParams();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    const load = () => fetch(`/api/share/${token}`).then(async (r) => {
      const j = await r.json();
      if (off) return;
      if (!r.ok) setErr(j.error || 'This link is not valid'); else { setD(j); setErr(''); }
    }).catch(() => {});
    load();
    const id = setInterval(load, 15000);
    return () => { off = true; clearInterval(id); };
  }, [token]);
  const todays = d?.visits.find((v) => v.date === d.today);
  const nextV = d?.visits.find((v) => v.date >= d.today);
  const v = todays || nextV;
  return (
    <div className="share-wrap">
      <div className="share-card card">
        <div className="auth-brand" style={{ color: 'var(--primary)', marginBottom: 14 }}><span className="logo"><Icon name="home" size={17} /></span><span>GharHelp</span></div>
        {err && <div className="alert alert-red">{err}</div>}
        {!d && !err && <div className="skel" style={{ height: 120 }} />}
        {d && (
          <div className="stack">
            <div className="label">{d.customer_first} shared a booking with you</div>
            <h2 style={{ margin: 0 }}>{d.service} · {d.helper.name}</h2>
            <div className="muted small">{d.locality} · Trust score {d.helper.trust_score}{d.helper.rating_avg ? ` · ${Number(d.helper.rating_avg).toFixed(1)} stars` : ''}</div>
            {v ? (
              <>
                <div className="live-line">{fmtDate(v.date)}, {fmtMin(v.start_min)}</div>
                {v.date === d.today ? <Stepper live={v.live} /> : <div className="muted small">Live status shows on the day of the visit.</div>}
              </>
            ) : <div className="muted">No upcoming visits.</div>}
            <div className="muted small">Updates every few seconds. Phone numbers and addresses are never shown here.</div>
          </div>
        )}
      </div>
    </div>
  );
}
