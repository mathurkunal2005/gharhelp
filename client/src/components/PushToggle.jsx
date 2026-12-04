import { useEffect, useState } from 'react';
import { api } from '../api';
import { useApp } from '../context';

const toKey = (b64) => { const p = '='.repeat((4 - (b64.length % 4)) % 4); const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...raw].map((c) => c.charCodeAt(0))); };
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export default function PushToggle() {
  const { toast } = useApp();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!supported()) return;
    navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => setOn(!!s && Notification.permission === 'granted')).catch(() => {});
  }, []);
  if (!supported()) return <div className="card"><h3>Phone alerts</h3><p className="muted small" style={{ margin: 0 }}>This browser does not support alerts. On iPhone, install the app to the home screen first (iOS 16.4+).</p></div>;
  const enable = async () => {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Alerts are blocked. Allow notifications for this site in your browser settings.');
      const reg = await navigator.serviceWorker.ready;
      const { key } = await api.get('/push/key');
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(key) });
      await api.post('/push/subscribe', sub.toJSON());
      setOn(true); toast('Phone alerts are on', 'success');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  const disable = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) { await api.post('/push/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
      setOn(false); toast('Phone alerts are off', 'success');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="card stack">
      <h3>Phone alerts</h3>
      <p className="muted small" style={{ margin: 0 }}>Get a notification for new requests, replies and chat messages, even when the app is closed.</p>
      <div><button type="button" className={on ? 'btn' : 'btn btn-primary'} disabled={busy} onClick={on ? disable : enable}>{on ? 'Turn off alerts' : 'Turn on alerts'}</button></div>
    </div>
  );
}
