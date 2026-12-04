import { useState } from 'react';
import { api } from '../api';
import { useApp } from '../context';
import { Modal, Field } from './ui';
import { REPORT_REASONS } from '../lib';

export default function ReportModal({ targetId, targetName, bookingId, onClose, onDone }) {
  const { toast } = useApp();
  const [reason, setReason] = useState('no_show');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post('/complaints', { target_id: targetId, booking_id: bookingId, reason, details });
      toast('Report submitted. It counts towards their trust score.', 'success');
      onDone?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`Report ${targetName}`} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <p className="muted small">Reports lower the trust score. When 3 different people report a helper, the profile is paused automatically.</p>
        <Field label="What happened?">
          <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
            {REPORT_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Details (optional)">
          <textarea className="input" rows={3} maxLength={500} value={details} onChange={(e) => setDetails(e.target.value)} />
        </Field>
        {error && <div className="alert alert-red">{error}</div>}
        <div className="row gap end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-danger" disabled={busy}>{busy ? 'Submitting...' : 'Submit report'}</button>
        </div>
      </form>
    </Modal>
  );
}
