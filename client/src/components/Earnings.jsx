import { api } from '../api';
import { useLoad } from '../context';
import { useT } from '../i18n';
import { money, fmtMonth } from '../lib';

export default function Earnings() {
  const { t } = useT();
  const { data } = useLoad(() => api.get('/earnings?months=6'), []);
  if (!data) return <div className="card"><div className="skel" style={{ height: 140 }} /></div>;
  const max = Math.max(1, ...data.months.map((m) => m.amount));
  const total = data.months.reduce((a, m) => a + m.amount, 0);
  return (
    <div className="card stack">
      <div className="row between wrap"><h3 style={{ margin: 0 }}>{t('Earnings, last 6 months')}</h3><b className="price">{money(total)}</b></div>
      <div className="bars" role="img" aria-label="Monthly earnings bar chart">
        {data.months.map((m) => (
          <div key={m.period} className="bar-col">
            <span className="bar-val">{m.amount ? money(m.amount) : ''}</span>
            <span className="bar-fill" style={{ height: `${Math.max(4, (m.amount / max) * 100)}%` }} />
            <span className="bar-lbl">{fmtMonth(m.period).split(' ')[0].slice(0, 3)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
