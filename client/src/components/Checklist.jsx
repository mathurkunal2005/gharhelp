import { Link } from 'react-router-dom';
import { useApp } from '../context';

export default function Checklist() {
  const { me } = useApp();
  const p = me.profile;
  const areas = Array.isArray(p.areas) ? p.areas : [];
  const items = [
    ['Set your rate per visit', !!p.rate_per_visit],
    ['Pick the services you offer', me.services.length > 0],
    ['Add your weekly availability', me.availability.length > 0],
    ['Write a short bio', !!(p.bio && p.bio.trim().length >= 10)],
    ['Choose the areas you cover', areas.length > 0],
    ['Upload an ID (optional, builds trust)', !!p.id_submitted],
    ['Add your UPI ID so customers can pay you', !!p.upi_id],
  ];
  const done = items.filter((i) => i[1]).length;
  if (done === items.length) return null;
  const pct = Math.round((done / items.length) * 100);
  return (
    <div className="card stack checklist">
      <div className="row between wrap"><h3 style={{ margin: 0 }}>Get your profile ready</h3><b>{pct}%</b></div>
      <div className="pbar"><div style={{ width: `${pct}%` }} /></div>
      <ul className="checks">
        {items.map(([label, ok]) => <li key={label} className={ok ? 'ok' : ''}><span className="chk">{ok ? '✓' : ''}</span>{label}</li>)}
      </ul>
      <Link to="/profile" className="btn btn-primary btn-sm" style={{ alignSelf: 'flex-start' }}>Complete profile</Link>
    </div>
  );
}
