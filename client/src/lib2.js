// Calendar helpers: Google Calendar link and .ics file for visits.
const p2 = (n) => String(n).padStart(2, '0');
const stamp = (date, min) => `${date.replace(/-/g, '')}T${p2(Math.floor(min / 60))}${p2(min % 60)}00`;
export function gcalLink(v, title, where) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${stamp(v.date, v.start_min)}/${stamp(v.date, v.end_min)}`, details: 'Booked on GharHelp', location: where || '', ctz: 'Asia/Kolkata' });
  return `https://calendar.google.com/calendar/render?${q}`;
}
export function mapsLink(text) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${text}, Jaipur`)}`;
}
const esc = (s) => String(s || '').replace(/[\;,]/g, (m) => '\\' + m).replace(/\n/g, '\\n');
export function icsFile(visits, title, where) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GharHelp//EN'];
  visits.forEach((v) => lines.push('BEGIN:VEVENT', `UID:gharhelp-visit-${v.id}@gharhelp`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART;TZID=Asia/Kolkata:${stamp(v.date, v.start_min)}`, `DTEND;TZID=Asia/Kolkata:${stamp(v.date, v.end_min)}`, `SUMMARY:${esc(title)}`, `LOCATION:${esc(where)}`, 'END:VEVENT'));
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
export function download(name, text, type = 'text/calendar') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
