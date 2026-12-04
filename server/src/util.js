// Shared helpers: dates, times, constants, errors.

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

// Approximate coordinates for demo localities of Jaipur (used for distance ranking).
const LOCALITIES = {
  'Malviya Nagar': { lat: 26.8553, lng: 75.814 },
  'Vaishali Nagar': { lat: 26.9124, lng: 75.7435 },
  'Mansarovar': { lat: 26.849, lng: 75.765 },
  'C-Scheme': { lat: 26.905, lng: 75.8 },
  'Jagatpura': { lat: 26.829, lng: 75.86 },
  'Sodala': { lat: 26.9125, lng: 75.774 },
  'Raja Park': { lat: 26.902, lng: 75.826 },
  'Bani Park': { lat: 26.934, lng: 75.79 },
  'Vidhyadhar Nagar': { lat: 26.966, lng: 75.78 },
  'Jhotwara': { lat: 26.951, lng: 75.744 },
  'Tonk Road': { lat: 26.8745, lng: 75.7915 },
  'Pratap Nagar': { lat: 26.7965, lng: 75.8225 },
};

const SERVICES = [
  'Maid',
  'Cook',
  'Driver',
  'Babysitter',
  'Elder care',
  'Cleaner',
  'Gardener',
  'Plumber',
  'Electrician',
  'Tutor',
];

const pad = (n) => String(n).padStart(2, '0');
const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => dateStr(new Date());
const nowMin = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};
const parseDate = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const isValidDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && dateStr(parseDate(s)) === s;
const addDays = (s, n) => {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return dateStr(d);
};
const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);
const dowOf = (s) => parseDate(s).getDay(); // 0 = Sunday
const fmtMin = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
const monthOf = (s) => s.slice(0, 7);

// All visit slots a booking produces.
function slotsFor(b) {
  const dows = Array.isArray(b.dows) ? b.dows : JSON.parse(b.dows || '[]');
  const end_min = b.start_min + b.duration_min;
  if (b.type === 'one_time') {
    return [{ date: b.start_date, start_min: b.start_min, end_min }];
  }
  const out = [];
  const total = daysBetween(b.start_date, b.end_date);
  for (let i = 0; i <= total; i++) {
    const date = addDays(b.start_date, i);
    if (dows.includes(dowOf(date))) out.push({ date, start_min: b.start_min, end_min });
  }
  return out;
}

function haversineKm(a, b) {
  const R = 6371;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function need(cond, message, status = 400) {
  if (!cond) throw new HttpError(status, message);
}

module.exports = {
  HttpError,
  LOCALITIES,
  SERVICES,
  dateStr,
  todayStr,
  nowMin,
  parseDate,
  isValidDate,
  addDays,
  daysBetween,
  dowOf,
  fmtMin,
  monthOf,
  slotsFor,
  haversineKm,
  need,
};
