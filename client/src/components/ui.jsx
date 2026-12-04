import { useEffect } from 'react';
import { STATUS, VISIT_STATUS } from '../lib';

export function Spinner({ label = 'Loading...' }) {
  return (
    <div className="skel-wrap" role="status" aria-label={label}>
      <div className="skel" style={{ height: 28, width: '45%' }} />
      <div className="skel" style={{ height: 14, width: '70%' }} />
      <div className="skel-cards">
        {[0, 1, 2].map((i) => <div key={i} className="skel" style={{ height: 150 }} />)}
      </div>
    </div>
  );
}
export function ErrorBox({ message, onRetry }) {
  return (
    <div className="alert alert-red">
      {message}
      {onRetry && <button className="btn btn-sm" onClick={onRetry} style={{ marginLeft: 12 }}>Retry</button>}
    </div>
  );
}
export function Empty({ icon = '📭', title, children }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      {children && <p className="muted">{children}</p>}
    </div>
  );
}

export function Stars({ value, count, size = 14 }) {
  if (value === null || value === undefined) return <span className="muted small">No reviews yet</span>;
  return (
    <span className="stars" title={`${value} out of 5`}>
      <span style={{ fontSize: size }}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={i <= Math.round(value) ? 'star on' : 'star'}>★</span>
        ))}
      </span>
      <span className="small"> {value}{count !== undefined && <span className="muted"> ({count})</span>}</span>
    </span>
  );
}

export function StarPicker({ value, onChange }) {
  return (
    <span className="star-picker">
      {[1, 2, 3, 4, 5].map((i) => (
        <button type="button" key={i} className={i <= value ? 'star on' : 'star'} onClick={() => onChange(i)} aria-label={`${i} stars`}>★</button>
      ))}
    </span>
  );
}

export function TrustBadge({ score, big }) {
  const tone = score >= 80 ? 'green' : score >= 60 ? 'amber' : 'red';
  return (
    <span className={`trust trust-${tone} ${big ? 'trust-big' : ''}`} title="Trust score (0-100): ratings, completion, response and attendance">
      🛡 {Math.round(score)}
    </span>
  );
}

export function StatusBadge({ status, kind = 'booking' }) {
  const s = (kind === 'visit' ? VISIT_STATUS : STATUS)[status] || { label: status, tone: 'grey' };
  return <span className={`badge badge-${s.tone}`}>{s.label}</span>;
}

export function Avatar({ name, size = 44 }) {
  const initials = (name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const hue = [...(name || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38, background: `hsl(${hue} 45% 88%)`, color: `hsl(${hue} 55% 28%)` }}>{initials}</span>;
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function Chip({ active, onClick, children, disabled }) {
  return (
    <button type="button" className={`chip ${active ? 'chip-on' : ''}`} onClick={onClick} disabled={disabled}>{children}</button>
  );
}

export function Toasts({ toasts }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => <div key={t.id} className={`toast toast-${t.tone}`}>{t.message}</div>)}
    </div>
  );
}
