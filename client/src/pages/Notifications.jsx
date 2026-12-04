import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { Spinner, ErrorBox, Empty } from '../components/ui';
import { timeAgo } from '../lib';

const ICON = { booking_request: '📩', booking_accepted: '✅', booking_declined: '❌', booking_countered: '🔁', booking_cancelled: '🚫', booking_expired: '⌛', booking_completed: '🏁', attendance: '🗓', payment: '💰', review: '⭐', reminder: '⏰', sos: '🚨', suspended: '⚠️', welcome: '👋', appeal: '🔓' };

export default function Notifications() {
  const nav = useNavigate();
  const { setUnread, refreshUnread } = useApp();
  const { data, error, loading, reload } = useLoad(() => api.get('/notifications'), []);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const open = async (n) => {
    if (!n.read) { await api.post(`/notifications/${n.id}/read`); refreshUnread(); }
    if (n.link) nav(n.link); else reload();
  };
  const readAll = async () => { await api.post('/notifications/read-all'); setUnread(0); reload(); };
  return (
    <div className="stack-lg">
      <div className="row between wrap"><h1 style={{ margin: 0 }}>Alerts</h1>{data.unread > 0 && <button className="btn btn-sm" onClick={readAll}>Mark all as read</button>}</div>
      {data.notifications.length === 0 ? <Empty icon="🔔" title="No alerts yet">Booking updates, reminders and payment confirmations show up here.</Empty> : (
        <div className="card list">
          {data.notifications.map((n) => (
            <button key={n.id} className={`notif ${n.read ? '' : 'unread'}`} onClick={() => open(n)}>
              <span className="notif-icon">{ICON[n.type] || '🔔'}</span>
              <span className="grow"><b>{n.title}</b>{n.body && <span className="muted"> - {n.body}</span>}</span>
              <span className="muted small nowrap">{timeAgo(n.created_at)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
