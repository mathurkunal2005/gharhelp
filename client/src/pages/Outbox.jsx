import { api } from '../api';
import { useLoad } from '../context';
import { Spinner, ErrorBox, Empty } from '../components/ui';
import { timeAgo } from '../lib';

export default function Outbox() {
  const { data, error, loading, reload } = useLoad(() => api.get('/outbox'), []);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  return (
    <div className="stack-lg">
      <div><h1>Demo SMS and email log</h1>
        <p className="muted">GharHelp does not send real SMS in this demo. Everything it would have sent (booking updates, payment alerts, SOS to your emergency contact) is recorded here instead. Real email is sent only if SMTP settings are configured on the server.</p></div>
      {data.messages.length === 0 ? <Empty icon="💬" title="Nothing sent yet" /> : (
        <div className="card table-wrap"><table className="table">
          <thead><tr><th>When</th><th>Channel</th><th>To</th><th>Message</th></tr></thead>
          <tbody>{data.messages.map((m) => (
            <tr key={m.id}><td className="small nowrap">{timeAgo(m.created_at)}</td><td><span className="tag">{m.channel.toUpperCase()}</span></td><td className="mono small">{m.to_addr}</td><td>{m.body}</td></tr>
          ))}</tbody></table></div>
      )}
    </div>
  );
}
