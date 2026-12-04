// Small helpers shared by all pages.
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n) => String(n).padStart(2, '0');
export const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => dateStr(new Date());
export const addDays = (s, n) => {
  const d = new Date(s + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return dateStr(d);
};

export const fmtMin = (m) => {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(mm)} ${ap}`;
};
export const toInputTime = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export const fromInputTime = (s) => {
  const [h, m] = (s || '0:0').split(':').map(Number);
  return h * 60 + m;
};
export const fmtDate = (s, withYear = false) =>
  new Date(s + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
export const fmtMonth = (p) => new Date(p + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
export const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
export const fmtDuration = (min) => (min % 60 === 0 ? `${min / 60} hr` : `${(min / 60).toFixed(1)} hr`);
export const timeAgo = (iso) => {
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

export const STATUS = {
  REQUESTED: { label: 'Awaiting reply', tone: 'amber' },
  COUNTERED: { label: 'Counter-offer', tone: 'blue' },
  ACCEPTED: { label: 'Accepted', tone: 'green' },
  ACTIVE: { label: 'Active', tone: 'green' },
  COMPLETED: { label: 'Completed', tone: 'grey' },
  DECLINED: { label: 'Declined', tone: 'red' },
  EXPIRED: { label: 'Expired', tone: 'grey' },
  CANCELLED: { label: 'Cancelled', tone: 'red' },
};
export const VISIT_STATUS = {
  scheduled: { label: 'Scheduled', tone: 'blue' },
  present: { label: 'Present', tone: 'green' },
  absent: { label: 'Absent', tone: 'red' },
  leave: { label: 'On leave', tone: 'amber' },
  cancelled: { label: 'Cancelled', tone: 'grey' },
};

export const scheduleText = (b) => {
  if (b.type === 'one_time') return `${fmtDate(b.start_date)}, ${fmtMin(b.start_min)} (${fmtDuration(b.duration_min)})`;
  const days = b.dows.length === 7 ? 'Every day' : b.dows.map((d) => DAYS[d]).join(', ');
  return `${days} at ${fmtMin(b.start_min)} (${fmtDuration(b.duration_min)}), ${fmtDate(b.start_date)} to ${fmtDate(b.end_date)}`;
};

export const REPORT_REASONS = [
  ['no_show', 'Did not turn up'],
  ['rude_behaviour', 'Rude behaviour'],
  ['theft_or_damage', 'Theft or damage'],
  ['unsafe', 'I felt unsafe'],
  ['fraud', 'Fraud or cheating'],
  ['other', 'Something else'],
];
