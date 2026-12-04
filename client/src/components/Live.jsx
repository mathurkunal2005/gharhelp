import { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../context';
import { Modal } from './ui';
import { useT } from '../i18n';

export const LIVE_STEPS = [['on_the_way', 'On the way'], ['arrived', 'Arrived'], ['working', 'Working'], ['done', 'Done']];
const RANK = { on_the_way: 1, arrived: 2, working: 3, done: 4 };
const NEXT = { null: ['on_the_way', "I'm on the way"], on_the_way: ['arrived', "I've arrived"], arrived: ['working', 'Start work'], working: ['done', 'Finish work'] };

export function Stepper({ live }) {
  const { t } = useT();
  const cur = RANK[live] || 0;
  return (
    <ol className="stepper">
      {LIVE_STEPS.map(([k, label], i) => (
        <li key={k} className={i + 1 < cur ? 'done' : i + 1 === cur ? 'now' : ''}>
          <span className="dot" />
          <span className="lbl">{t(label)}</span>
        </li>
      ))}
    </ol>
  );
}

function ArrivalCode({ visit, role, run }) {
  const { toast } = useApp();
  const [code, setCode] = useState(null);
  const [entry, setEntry] = useState('');
  const [busy, setBusy] = useState(false);
  if (visit.status === 'present') return <div className="small muted">✓ Attendance recorded{visit.note === 'Arrival code verified' ? ' with the arrival code' : ''}.</div>;
  if (role === 'customer') {
    const reveal = async () => { try { setCode((await api.get(`/visits/${visit.id}/arrival-code`)).code); } catch (e) { toast(e.message, 'error'); } };
    return code ? (
      <div className="arrive-box"><div className="small muted">Tell the helper this code when they arrive</div><div className="arrive-code">{code}</div></div>
    ) : <button className="btn btn-sm" onClick={reveal}>🔑 Show arrival code</button>;
  }
  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await run(() => api.post(`/visits/${visit.id}/arrive`, { code: entry }), 'Arrival confirmed'); setEntry(''); }
    catch { /* run shows the error */ } finally { setBusy(false); }
  };
  return (
    <form className="arrive-form" onSubmit={verify}>
      <input className="input" inputMode="numeric" maxLength={4} placeholder="4-digit code from customer" value={entry} onChange={(e) => setEntry(e.target.value.replace(/\D/g, ''))} aria-label="Arrival code" />
      <button className="btn btn-primary" disabled={busy || entry.length !== 4}>Verify arrival</button>
    </form>
  );
}

export function LiveCard({ visit, role, helperName, run }) {
  const { t } = useT();
  const next = NEXT[visit.live || 'null'];
  const first = (helperName || '').split(' ')[0];
  const sentence = {
    on_the_way: 'is on the way', arrived: 'has arrived', working: 'has started work', done: 'has finished the work',
  }[visit.live];
  return (
    <div className="card live-card">
      <div className="row between wrap gap">
        <div>
          <div className="label">{t('Live status')}</div>
          <div className="live-line">{visit.live ? (role === 'customer' ? `${first} ${t(sentence)}` : t(LIVE_STEPS.find(([k]) => k === visit.live)[1])) : t('Waiting to start')}</div>
        </div>
        {role === 'helper' && next && (
          <button className="btn btn-accent" onClick={() => run(() => api.post(`/visits/${visit.id}/live`, { state: next[0] }), null)}>{t(next[1])}</button>
        )}
      </div>
      <Stepper live={visit.live} />
      <ArrivalCode visit={visit} role={role} run={run} />
    </div>
  );
}

export function ShareModal({ bookingId, onClose }) {
  const { toast } = useApp();
  const { t } = useT();
  const [token, setToken] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let off = false;
    api.post(`/bookings/${bookingId}/share`, {}).then((r) => { if (!off) setToken(r.token); }).catch((e) => { if (!off) setError(e.message); });
    return () => { off = true; };
  }, [bookingId]);
  const url = token ? `${window.location.origin}/share/${token}` : '';
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast(t('Link copied'), 'success'); } catch { toast(url, 'info'); }
  };
  const stop = async () => {
    try { await api.del(`/bookings/${bookingId}/share`); toast('Sharing stopped', 'success'); onClose(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <Modal title={t('Share with family')} onClose={onClose}>
      <div className="stack">
        <p className="muted small">Anyone with this link can see the helper's name, trust score, visit time and live status. They cannot see phone numbers or your address. You can stop sharing any time.</p>
        {error && <div className="alert alert-red">{error}</div>}
        {token && <input className="input" readOnly value={url} onFocus={(e) => e.target.select()} />}
        <div className="row gap wrap end">
          <button className="btn btn-danger-o" onClick={stop} disabled={!token}>{t('Stop sharing')}</button>
          {token && <a className="btn" href={`https://wa.me/?text=${encodeURIComponent('Follow my GharHelp booking live: ' + url)}`} target="_blank" rel="noreferrer">{t('Send on WhatsApp')}</a>}
          <button className="btn btn-primary" onClick={copy} disabled={!token}>{t('Copy link')}</button>
        </div>
      </div>
    </Modal>
  );
}
