import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useApp, useLoad } from '../context';
import { timeAgo } from '../lib';

export default function Chat({ bookingId, otherName }) {
  const { user, toast } = useApp();
  const { data, reload } = useLoad(() => api.get(`/bookings/${bookingId}/messages`), [bookingId]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const msgs = data?.messages || [];
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [msgs.length]);

  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    try { await api.post(`/bookings/${bookingId}/messages`, { body }); setText(''); await reload(true); }
    catch (err) { toast(err.message, 'error'); } finally { setBusy(false); }
  };

  return (
    <div className="card stack chat">
      <h3 style={{ margin: 0 }}>Chat with {otherName}</h3>
      <div className="chat-log" aria-live="polite">
        {msgs.length === 0 && <div className="muted small center">No messages yet. Say hello, or confirm the timing.</div>}
        {msgs.map((m) => (
          <div key={m.id} className={`bubble ${m.sender_id === user.id ? 'me' : 'them'}`}>
            <div>{m.body}</div>
            <div className="bubble-t">{timeAgo(m.created_at)}</div>
          </div>
        ))}
        <div ref={end} />
      </div>
      {data?.can_send ? (
        <form className="chat-form" onSubmit={send}>
          <input className="input" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="Type a message" aria-label="Message" />
          <button className="btn btn-primary" disabled={busy || !text.trim()}>Send</button>
        </form>
      ) : <div className="muted small">Chat is closed because this booking has ended.</div>}
    </div>
  );
}
