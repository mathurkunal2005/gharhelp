import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { lazy, Suspense, useCallback } from 'react';
const MapView = lazy(() => import('../components/MapView'));
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { Spinner, ErrorBox, Empty, Stars, TrustBadge, Avatar, Chip } from '../components/ui';
import { DAYS, fmtMin, money } from '../lib';
import Icon from '../components/Icon';
import FactCards from '../components/FactCards';
import { useT } from '../i18n';

export default function Search() {
  const { user, meta, toast } = useApp();
  const { t, lang } = useT();
  const [f, setF] = useState({ service: '', locality: user.locality || '', date: '', maxPrice: '', minRating: '', sort: 'best' });
  const [q, setQ] = useState('');
  const [view, setView] = useState('list');
  const nav = useNavigate();
  const openHelper = useCallback((id) => nav(`/helpers/${id}`), [nav]);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '')).toString();
  const { data, error, loading, reload } = useLoad(() => api.get(`/helpers?${qs}`), [qs]);

  const shown = (data?.helpers || []).filter((h) => !q.trim() || `${h.name} ${h.services.join(' ')} ${h.locality} ${h.bio || ''}`.toLowerCase().includes(q.trim().toLowerCase()));

  const toggleFav = async (h) => {
    try {
      if (h.favorite) await api.del(`/favorites/${h.id}`);
      else await api.post(`/favorites/${h.id}`);
      reload();
    } catch (e) { toast(e.message, 'error'); }
  };

  return (
    <div className="stack-lg">
      <section className="hero">
        <div className="hero-loc"><Icon name="pin" size={16} />
          <select value={f.locality} onChange={(e) => set('locality', e.target.value)} aria-label="Your locality">
            <option value="">{t('Anywhere in Jaipur')}</option>
            {Object.keys(meta.localities).map((l) => <option key={l}>{l}</option>)}
          </select>
        </div>
        <h1>{t('Trusted help,')}<br />{t('at your door')}</h1>
        <p>{t('Maids, cooks, drivers and more, checked and rated by your neighbours.')}</p>
        <label className="hero-search"><Icon name="search" size={18} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search maid, cook, driver...')} />
        </label>
      </section>
      <div className="cats">
        <button type="button" className={`cat ${f.service === '' ? 'cat-on' : ''}`} onClick={() => set('service', '')}><span className="cat-ic"><Icon name="grid" size={24} /></span>{t('All')}</button>
        {meta.services.map((s) => (
          <button type="button" key={s} className={`cat ${f.service === s ? 'cat-on' : ''}`} onClick={() => set('service', s)}><span className="cat-ic"><Icon name={s} size={24} /></span>{t(s)}</button>
        ))}
      </div>
      <FactCards kind="customer" />
      <div className="card filters">
        <label>{t('Locality')}
          <select className="input" value={f.locality} onChange={(e) => set('locality', e.target.value)}>
            <option value="">{t('Anywhere')}</option>
            {Object.keys(meta.localities).map((l) => <option key={l}>{l}</option>)}
          </select>
        </label>
        <label>{t('Needed on')}
          <input className="input" type="date" value={f.date} onChange={(e) => set('date', e.target.value)} />
        </label>
        <label>{t('Max price / visit')}
          <input className="input" type="number" min="0" step="50" placeholder="Any" value={f.maxPrice} onChange={(e) => set('maxPrice', e.target.value)} />
        </label>
        <label>{t('Min rating')}
          <select className="input" value={f.minRating} onChange={(e) => set('minRating', e.target.value)}>
            <option value="">{t('Any')}</option><option value="3">3★ & up</option><option value="4">4★ & up</option><option value="4.5">4.5★ & up</option>
          </select>
        </label>
        <label>{t('Sort by')}
          <select className="input" value={f.sort} onChange={(e) => set('sort', e.target.value)}>
            <option value="best">{t('Best match')}</option><option value="trust">{t('Trust score')}</option><option value="rating">{t('Rating')}</option>
            <option value="price">{t('Price: low to high')}</option><option value="distance">{t('Closest')}</option>
          </select>
        </label>
      </div>

      {loading && !data ? <Spinner /> : error ? <ErrorBox message={error} onRetry={reload} /> : (
        <>
          <div className="row between wrap"><div className="muted small">{shown.length} {lang === 'hi' ? t('helpers found') : `helper${shown.length === 1 ? '' : 's'} found`}{data.locality ? ` near ${data.locality}` : ''}</div>
            <div className="seg" role="tablist"><button type="button" className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>{t('List')}</button><button type="button" className={view === 'map' ? 'on' : ''} onClick={() => setView('map')}>{t('Map')}</button></div></div>
          {view === 'map' && shown.length > 0 && <Suspense fallback={<Spinner />}><MapView helpers={shown} localities={meta.localities} onOpen={openHelper} /></Suspense>}
          {shown.length === 0 ? (
            <Empty icon="🔍" title="No helpers match these filters">Try another locality, remove the date or price limit, or pick a different service.</Empty>
          ) : view === 'map' ? null : (
            <div className="cards">
              {shown.map((h) => (
                <div key={h.id} className="card helper-card">
                  <div className="hc-top"><span className="rate-pill"><Icon name="star" size={12} /> {h.rating_avg != null ? Number(h.rating_avg).toFixed(1) : 'New'}</span>{h.id_submitted && <span className="hc-ver" title="ID uploaded by the helper. GharHelp does not verify IDs."><Icon name="shield" size={13} /> {t('ID submitted')}</span>}</div>
                  <div className="row gap">
                    <Avatar name={h.name} />
                    <div className="grow">
                      <Link to={`/helpers/${h.id}`} className="title">{h.name}</Link>
                      <div className="small muted">{h.locality}{h.distance_km !== null && data.locality ? ` · ${h.area_match && h.distance_km === 0 ? 'in your area' : `${h.distance_km} km away`}` : ''} · {h.experience_years} yr exp.</div>
                    </div>
                    <button className={`heart ${h.favorite ? 'on' : ''}`} onClick={() => toggleFav(h)} title={h.favorite ? 'Remove from trusted helpers' : 'Add to trusted helpers'} aria-label="Favourite">{h.favorite ? '♥' : '♡'}</button>
                  </div>
                  <div className="chips tight">{h.services.map((s) => <span key={s} className="tag">{t(s)}</span>)}</div>
                  {h.bio && <p className="small clamp">{h.bio}</p>}
                  <div className="row between wrap">
                    <TrustBadge score={h.trust_score} />
                    <Stars value={h.rating_avg} count={h.rating_count} />
                  </div>
                  <div className="small muted">
                    {h.availability.sort((a, b) => a.dow - b.dow).map((a) => DAYS[a.dow]).join(' ')} · {fmtMin(Math.min(...h.availability.map((a) => a.start_min)))} - {fmtMin(Math.max(...h.availability.map((a) => a.end_min)))}
                  </div>
                  <div className="row between">
                    <div><b className="price">{money(h.rate_per_visit)}</b> <span className="muted small">{t('/ visit')}</span></div>
                    <Link to={`/helpers/${h.id}`} className="btn btn-primary btn-sm">{t('View & book')}</Link>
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
