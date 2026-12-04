import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { Spinner, ErrorBox, Empty, Avatar, Stars, TrustBadge } from '../components/ui';
import { money } from '../lib';

export default function Favorites() {
  const { user, toast } = useApp();
  const { data, error, loading, reload } = useLoad(() => api.get('/favorites'), []);
  if (user.role === 'helper') return <Empty icon="🙂" title="Trusted helpers are for customers" />;
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const remove = async (id) => {
    try { await api.del(`/favorites/${id}`); reload(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="stack-lg">
      <div><h1>Trusted helpers</h1><p className="muted">Your shortlist. Book them again in a few taps.</p></div>
      {data.helpers.length === 0 ? <Empty icon="♡" title="No trusted helpers yet">Tap the heart on a helper to save them here.</Empty> : (
        <div className="cards">
          {data.helpers.map((h) => (
            <div key={h.id} className="card helper-card">
              <div className="row gap"><Avatar name={h.name} /><div className="grow"><Link to={`/helpers/${h.id}`} className="title">{h.name}</Link><div className="small muted">{h.locality}</div></div></div>
              <div className="chips tight">{h.services.map((s) => <span key={s} className="tag">{s}</span>)}</div>
              <div className="row between wrap"><TrustBadge score={h.trust_score} /><Stars value={h.rating_avg} count={h.rating_count} /></div>
              {h.suspended && <div className="alert alert-amber small">Currently paused</div>}
              <div className="row between"><b className="price">{money(h.rate_per_visit)}<span className="muted small"> / visit</span></b>
                <span className="row gap"><button className="btn btn-sm" onClick={() => remove(h.id)}>Remove</button><Link to={`/helpers/${h.id}`} className="btn btn-primary btn-sm">Book</Link></span></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
