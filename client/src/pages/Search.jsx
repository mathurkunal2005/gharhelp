import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { Spinner, ErrorBox, Empty, Stars, TrustBadge, Avatar, Chip } from '../components/ui';
import { DAYS, fmtMin, money } from '../lib';

export default function Search() {
  const { user, meta, toast } = useApp();
  const [f, setF] = useState({ service: '', locality: user.locality || '', date: '', maxPrice: '', minRating: '', sort: 'best' });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '')).toString();
  const { data, error, loading, reload } = useLoad(() => api.get(`/helpers?${qs}`), [qs]);

  const toggleFav = async (h) => {
    try {
      if (h.favorite) await api.del(`/favorites/${h.id}`);
      else await api.post(`/favorites/${h.id}`);
      reload();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="stack-lg">
      <div>
        <h1>Find trusted help near you</h1>
        <p className="muted">Pick a service and your locality. Helpers are ranked by trust score, closeness and price.</p>
      </div>
      <div className="chips">
        <Chip active={f.service === ''} onClick={() => set('service', '')}>All services</Chip>
        {meta.services.map((s) => <Chip key={s} active={f.service === s} onClick={() => set('service', s)}>{s}</Chip>)}
      </div>
      <div className="card filters">
        <label>Locality
          <select className="input" value={f.locality} onChange={(e) => set('locality', e.target.value)}>
            <option value="">Anywhere</option>
            {Object.keys(meta.localities).map((l) => <option key={l}>{l}</option>)}
          </select>
        </label>
        <label>Needed on
          <input className="input" type="date" value={f.date} onChange={(e) => set('date', e.target.value)} />
        </label>
        <label>Max price / visit
          <input className="input" type="number" min="0" step="50" placeholder="Any" value={f.maxPrice} onChange={(e) => set('maxPrice', e.target.value)} />
        </label>
        <label>Min rating
          <select className="input" value={f.minRating} onChange={(e) => set('minRating', e.target.value)}>
            <option value="">Any</option><option value="3">3★ & up</option><option value="4">4★ & up</option><option value="4.5">4.5★ & up</option>
          </select>
        </label>
        <label>Sort by
          <select className="input" value={f.sort} onChange={(e) => set('sort', e.target.value)}>
            <option value="best">Best match</option><option value="trust">Trust score</option><option value="rating">Rating</option>
            <option value="price">Price: low to high</option><option value="distance">Closest</option>
          </select>
        </label>
      </div>

      {loading && !data ? <Spinner /> : error ? <ErrorBox message={error} onRetry={reload} /> : (
        <>
          <div className="muted small">{data.total} helper{data.total === 1 ? '' : 's'} found{data.locality ? ` near ${data.locality}` : ''}</div>
          {data.helpers.length === 0 ? (
            <Empty icon="🔍" title="No helpers match these filters">Try another locality, remove the date or price limit, or pick a different service.</Empty>
          ) : (
            <div className="cards">
              {data.helpers.map((h) => (
                <div key={h.id} className="card helper-card">
                  <div className="row gap">
                    <Avatar name={h.name} />
                    <div className="grow">
                      <Link to={`/helpers/${h.id}`} className="title">{h.name}</Link>
                      <div className="small muted">{h.locality}{h.distance_km !== null && data.locality ? ` · ${h.area_match && h.distance_km === 0 ? 'in your area' : `${h.distance_km} km away`}` : ''} · {h.experience_years} yr exp.</div>
                    </div>
                    <button className={`heart ${h.favorite ? 'on' : ''}`} onClick={() => toggleFav(h)} title={h.favorite ? 'Remove from trusted helpers' : 'Add to trusted helpers'} aria-label="Favourite">{h.favorite ? '♥' : '♡'}</button>
                  </div>
                  <div className="chips tight">{h.services.map((s) => <span key={s} className="tag">{s}</span>)}</div>
                  {h.bio && <p className="small clamp">{h.bio}</p>}
                  <div className="row between wrap">
                    <TrustBadge score={h.trust_score} />
                    <Stars value={h.rating_avg} count={h.rating_count} />
                    {h.id_submitted && <span className="tag tag-green" title="ID uploaded by the helper. GharHelp does not verify IDs.">ID submitted</span>}
                  </div>
                  <div className="small muted">
                    {h.availability.sort((a, b) => a.dow - b.dow).map((a) => DAYS[a.dow]).join(' ')} · {fmtMin(Math.min(...h.availability.map((a) => a.start_min)))} - {fmtMin(Math.max(...h.availability.map((a) => a.end_min)))}
                  </div>
                  <div className="row between">
                    <div><b className="price">{money(h.rate_per_visit)}</b> <span className="muted small">/ visit</span></div>
                    <Link to={`/helpers/${h.id}`} className="btn btn-primary btn-sm">View & book</Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
