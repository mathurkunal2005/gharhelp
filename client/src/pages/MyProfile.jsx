import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../context';
import { Field, Chip, TrustBadge } from '../components/ui';
import DaysOff from '../components/DaysOff';
import { DAYS_LONG, toInputTime, fromInputTime } from '../lib';

export default function MyProfile() {
  const { me, user, meta, toast, reloadMe } = useApp();
  const p = me.profile;
  const [f, setF] = useState({
    bio: p.bio || '', rate_per_visit: p.rate_per_visit || '', experience_years: p.experience_years || 0,
    locality: user.locality || '', upi_id: p.upi_id || '', areas: p.areas, services: me.services,
  });
  const [avail, setAvail] = useState(() => {
    const m = {};
    me.availability.forEach((a) => { m[a.dow] = { on: true, start: toInputTime(a.start_min), end: toInputTime(a.end_min) }; });
    for (let d = 0; d < 7; d++) if (!m[d]) m[d] = { on: false, start: '08:00', end: '18:00' };
    return m;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const toggle = (k, v) => set(k, f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v]);

  const save = async (e) => {
    e.preventDefault();
    setError('');
    const availability = Object.entries(avail).filter(([, a]) => a.on).map(([d, a]) => ({ dow: Number(d), start_min: fromInputTime(a.start), end_min: fromInputTime(a.end) }));
    if (availability.some((a) => a.start_min >= a.end_min)) return setError('For each working day, the end time must be after the start time.');
    setBusy(true);
    try {
      await api.put('/helper/profile', {
        bio: f.bio, rate_per_visit: Number(f.rate_per_visit), experience_years: Number(f.experience_years),
        locality: f.locality, upi_id: f.upi_id.trim(), areas: f.areas, services: f.services, availability,
      });
      await reloadMe();
      toast('Profile saved', 'success');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  const upload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('id', file);
    try { await api.upload('/helper/id', fd); await reloadMe(); toast('ID uploaded', 'success'); }
    catch (err) { toast(err.message, 'error'); }
    e.target.value = '';
  };

  return (
    <form onSubmit={save} className="stack-lg">
      <div className="row between wrap gap">
        <div><h1 style={{ margin: 0 }}>My profile</h1><p className="muted" style={{ margin: 0 }}>This is what customers see when they search.</p></div>
        <div className="row gap"><TrustBadge score={p.trust_score} big /><Link to={`/helpers/${user.id}`} className="btn">Preview public profile</Link></div>
      </div>

      <div className="card stack">
        <h3>About you</h3>
        <Field label="Short description" hint={`${f.bio.length}/500`}><textarea className="input" rows={3} maxLength={500} value={f.bio} onChange={(e) => set('bio', e.target.value)} placeholder="Your experience, what you are good at, languages you speak" /></Field>
        <div className="grid3">
          <Field label="Rate per visit (₹)"><input className="input" type="number" min="10" max="20000" value={f.rate_per_visit} onChange={(e) => set('rate_per_visit', e.target.value)} required /></Field>
          <Field label="UPI ID (optional)" hint="Customers see it only after you accept their booking"><input className="input" maxLength={70} value={f.upi_id} onChange={(e) => set('upi_id', e.target.value)} placeholder="name@bank" /></Field>
          <Field label="Years of experience"><input className="input" type="number" min="0" max="60" value={f.experience_years} onChange={(e) => set('experience_years', e.target.value)} /></Field>
          <Field label="Your home locality"><select className="input" value={f.locality} onChange={(e) => set('locality', e.target.value)}>
            <option value="">Select...</option>{Object.keys(meta.localities).map((l) => <option key={l}>{l}</option>)}</select></Field>
        </div>
      </div>

      <div className="card stack">
        <h3>What you offer</h3>
        <Field label="Services"><div className="chips">{meta.services.map((s) => <Chip key={s} active={f.services.includes(s)} onClick={() => toggle('services', s)}>{s}</Chip>)}</div></Field>
        <Field label="Localities you work in" hint="Customers in these areas will find you first"><div className="chips">{Object.keys(meta.localities).map((l) => <Chip key={l} active={f.areas.includes(l)} onClick={() => toggle('areas', l)}>{l}</Chip>)}</div></Field>
      </div>

      <div className="card stack">
        <h3>Weekly availability</h3>
        <p className="muted small" style={{ margin: 0 }}>Customers can only request times inside these windows. You still accept or decline each request yourself.</p>
        {DAYS_LONG.map((name, d) => (
          <div key={d} className="avail-row">
            <label className="switch"><input type="checkbox" checked={avail[d].on} onChange={(e) => setAvail({ ...avail, [d]: { ...avail[d], on: e.target.checked } })} /> <span>{name}</span></label>
            {avail[d].on ? (
              <span className="row gap">
                <input className="input input-sm" type="time" value={avail[d].start} onChange={(e) => setAvail({ ...avail, [d]: { ...avail[d], start: e.target.value } })} />
                <span>to</span>
                <input className="input input-sm" type="time" value={avail[d].end} onChange={(e) => setAvail({ ...avail, [d]: { ...avail[d], end: e.target.value } })} />
              </span>
            ) : <span className="muted small">Day off</span>}
          </div>
        ))}
      </div>

      <div className="card stack">
        <h3>ID document</h3>
        <p className="muted small" style={{ margin: 0 }}>Uploading an ID (Aadhaar, voter ID, etc.) adds an "ID submitted" badge to your profile. It is stored privately and never shown to customers. GharHelp does not check it.</p>
        <div className="row gap wrap">
          {p.id_submitted ? <span className="tag tag-green">✔ ID submitted</span> : <span className="tag">No ID uploaded</span>}
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={upload} hidden />
          <button type="button" className="btn btn-sm" onClick={() => fileRef.current.click()}>{p.id_submitted ? 'Replace' : 'Upload'} ID</button>
        </div>
      </div>

      <DaysOff />

      {error && <div className="alert alert-red">{error}</div>}
      <div><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save profile'}</button></div>
    </form>
  );
}
