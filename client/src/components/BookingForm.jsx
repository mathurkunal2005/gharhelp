import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../context';
import { useT } from '../i18n';
import { Modal, Field, Chip } from './ui';
import { DAYS, addDays, today, toInputTime, fromInputTime, money, fmtMin, DAYS_LONG } from '../lib';

const DURATIONS = [30, 45, 60, 90, 120, 180, 240, 360, 480];

export default function BookingForm({ helper, onClose, initial }) {
  const { user, meta, toast } = useApp();
  const { t } = useT();
  const nav = useNavigate();
  const tomorrow = addDays(today(), 1);
  const [f, setF] = useState({
    service: helper.services[0], type: 'one_time', start_date: tomorrow, end_date: addDays(tomorrow, 29),
    dows: [1, 2, 3, 4, 5, 6], time: '09:00', duration_min: 60,
    address: user.address || '', locality: user.locality || '', notes: '', ...(initial || {}),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const weekly = () => setF((s) => ({ ...s, type: 'recurring', dows: [new Date(s.start_date + 'T00:00:00').getDay()], end_date: addDays(s.start_date, 28) }));

  const visits = useMemo(() => {
    if (f.type === 'one_time') return 1;
    let n = 0;
    for (let d = f.start_date; d <= f.end_date && n < 1000; d = addDays(d, 1)) {
      if (f.dows.includes(new Date(d + 'T00:00:00').getDay())) n++;
    }
    return n;
  }, [f.type, f.start_date, f.end_date, f.dows]);

  const availText = useMemo(() => helper.availability.map((a) => `${DAYS[a.dow]} ${fmtMin(a.start_min)}-${fmtMin(a.end_min)}`).join('  ·  '), [helper]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = {
        helper_id: helper.id, service: f.service, type: f.type, start_date: f.start_date,
        start_min: fromInputTime(f.time), duration_min: Number(f.duration_min), address: f.address, locality: f.locality, notes: f.notes,
      };
      if (f.type === 'recurring') { body.end_date = f.end_date; body.dows = f.dows; }
      const r = await api.post('/bookings', body);
      toast('Request sent. You will be notified when they reply.', 'success');
      onClose();
      nav(`/bookings/${r.booking.id}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Book ${helper.name}`} onClose={onClose} wide>
      <form onSubmit={submit} className="stack">
        <div className="alert alert-grey small">Available: {availText}</div>
        <div className="grid2">
          <Field label="Service">
            <select className="input" value={f.service} onChange={(e) => set('service', e.target.value)}>
              {helper.services.map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="How often?">
            <div className="seg">
              <button type="button" className={f.type === 'one_time' ? 'on' : ''} onClick={() => set('type', 'one_time')}>One time</button>
              <button type="button" className={f.type === 'recurring' ? 'on' : ''} onClick={() => set('type', 'recurring')}>Recurring</button>
            </div>
          </Field>
        </div>
        {f.type === 'one_time' && <div><button type="button" className="chip" onClick={weekly}>↻ {t('Repeat weekly for a month')}</button></div>}
        <div className="grid2">
          <Field label={f.type === 'recurring' ? 'Start date' : 'Date'}>
            <input className="input" type="date" min={today()} value={f.start_date} onChange={(e) => set('start_date', e.target.value)} required />
          </Field>
          {f.type === 'recurring' && (
            <Field label="Until">
              <input className="input" type="date" min={f.start_date} value={f.end_date} onChange={(e) => set('end_date', e.target.value)} required />
            </Field>
          )}
        </div>
        {f.type === 'recurring' && (
          <Field label="Which days?">
            <div className="chips">
              {DAYS.map((d, i) => (
                <Chip key={d} active={f.dows.includes(i)} onClick={() => set('dows', f.dows.includes(i) ? f.dows.filter((x) => x !== i) : [...f.dows, i])}>{d}</Chip>
              ))}
            </div>
          </Field>
        )}
        <div className="grid2">
          <Field label="Start time"><input className="input" type="time" value={f.time} onChange={(e) => set('time', e.target.value)} required /></Field>
          <Field label="Duration">
            <select className="input" value={f.duration_min} onChange={(e) => set('duration_min', e.target.value)}>
              {DURATIONS.map((d) => <option key={d} value={d}>{d >= 60 ? `${d / 60} hr` : `${d} min`}</option>)}
            </select>
          </Field>
        </div>
        {!user.locality && (
          <Field label="Your locality">
            <select className="input" value={f.locality} onChange={(e) => set('locality', e.target.value)} required>
              <option value="">Select...</option>
              {Object.keys(meta.localities).map((l) => <option key={l}>{l}</option>)}
            </select>
          </Field>
        )}
        <Field label="Address where help is needed" hint="Shared with the helper only after they accept.">
          <input className="input" value={f.address} onChange={(e) => set('address', e.target.value)} required minLength={5} placeholder="House no., street, area" />
        </Field>
        <Field label="Notes for the helper (optional)">
          <textarea className="input" rows={2} maxLength={300} value={f.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Tasks, menu, pets, anything useful" />
        </Field>
        <div className="summary">
          <span>{visits} visit{visits === 1 ? '' : 's'} × {money(helper.rate_per_visit)}</span>
          <b>≈ {money(visits * helper.rate_per_visit)}</b>
        </div>
        <p className="muted small">
          {f.type === 'recurring' ? `${f.dows.map((d) => DAYS_LONG[d].slice(0, 3)).join(', ')} · ` : ''}
          You pay the helper directly (cash or UPI). GharHelp only records it. The helper has 24 hours to reply.
        </p>
        {error && <div className="alert alert-red">{error}</div>}
        <div className="row gap end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || (f.type === 'recurring' && !f.dows.length)}>{busy ? 'Sending...' : 'Send request'}</button>
        </div>
      </form>
    </Modal>
  );
}
