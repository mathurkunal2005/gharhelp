import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { Field } from '../components/ui';
import PushToggle from '../components/PushToggle';

export default function Account() {
  const { user, meta, toast, reloadMe } = useApp();
  const [f, setF] = useState({
    name: user.name, email: user.email || '', locality: user.locality || '', address: user.address || '',
    emergency_name: user.emergency_name || '', emergency_phone: user.emergency_phone || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const blocks = useLoad(() => api.get('/blocks'), []);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await api.put('/me', f); await reloadMe(); toast('Saved', 'success'); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const unblock = async (id) => {
    try { await api.del(`/blocks/${id}`); blocks.reload(); toast('Unblocked', 'success'); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="stack-lg">
      <h1>Account</h1>
      <form onSubmit={save} className="card stack">
        <h3>Your details</h3>
        <div className="grid2">
          <Field label="Name"><input className="input" value={f.name} onChange={set('name')} required /></Field>
          <Field label="Mobile number"><input className="input" value={`+91 ${user.phone}`} disabled /></Field>
          <Field label="Email (optional)"><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="Locality"><select className="input" value={f.locality} onChange={set('locality')}><option value="">Select...</option>{Object.keys(meta.localities).map((l) => <option key={l}>{l}</option>)}</select></Field>
        </div>
        {user.role === 'customer' && <Field label="Home address" hint="Prefilled when you book. Only shared with a helper after they accept."><input className="input" value={f.address} onChange={set('address')} /></Field>}
        <h3>Emergency contact</h3>
        <p className="muted small" style={{ margin: 0 }}>The SOS button on a booking sends an alert message to this person.</p>
        <div className="grid2">
          <Field label="Contact name"><input className="input" value={f.emergency_name} onChange={set('emergency_name')} placeholder="e.g. Mom" /></Field>
          <Field label="Contact mobile"><input className="input" inputMode="numeric" value={f.emergency_phone} onChange={set('emergency_phone')} placeholder="10 digits" /></Field>
        </div>
        {error && <div className="alert alert-red">{error}</div>}
        <div><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</button></div>
      </form>

      <PushToggle />

      <div className="card stack">
        <h3>Blocked people</h3>
        {!blocks.data || blocks.data.blocks.length === 0 ? <p className="muted">You have not blocked anyone.</p> : blocks.data.blocks.map((b) => (
          <div key={b.id} className="row between"><span>{b.name} <span className="muted small">({b.role})</span></span><button className="btn btn-sm" onClick={() => unblock(b.id)}>Unblock</button></div>
        ))}
      </div>
      <p className="small"><Link to="/messages">View demo SMS and email log →</Link></p>
    </div>
  );
}
