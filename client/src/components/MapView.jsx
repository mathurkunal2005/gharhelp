import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { money } from '../lib';

// OpenStreetMap + Leaflet: free, no API key. Helpers are grouped by locality (exact home addresses are never shown).
export default function MapView({ helpers, localities, onOpen }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);

  useEffect(() => {
    map.current = L.map(el.current, { scrollWheelZoom: false }).setView([26.9124, 75.7873], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    if (!map.current) return;
    layer.current.clearLayers();
    const groups = {};
    helpers.forEach((h) => { (groups[h.locality] = groups[h.locality] || []).push(h); });
    const pts = [];
    Object.entries(groups).forEach(([loc, list]) => {
      const c = localities[loc];
      if (!c) return;
      pts.push([c.lat, c.lng]);
      const icon = L.divIcon({ className: 'gh-pin-wrap', html: `<div class="gh-pin">${list.length}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] });
      const box = document.createElement('div');
      box.className = 'gh-pop';
      const title = document.createElement('b');
      title.textContent = `${loc} · ${list.length} helper${list.length === 1 ? '' : 's'}`;
      box.appendChild(title);
      list.slice(0, 6).forEach((h) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'gh-pop-row';
        row.textContent = `${h.name} · ${money(h.rate_per_visit)} · ${h.rating_avg != null ? '★' + Number(h.rating_avg).toFixed(1) : 'New'}`;
        row.onclick = () => onOpen(h.id);
        box.appendChild(row);
      });
      if (list.length > 6) { const more = document.createElement('div'); more.className = 'small muted'; more.textContent = `+${list.length - 6} more in the list view`; box.appendChild(more); }
      L.marker([c.lat, c.lng], { icon }).bindPopup(box).addTo(layer.current);
    });
    if (pts.length) map.current.fitBounds(pts, { padding: [40, 40], maxZoom: 14 });
  }, [helpers, localities, onOpen]);

  return <div ref={el} className="map-box" role="region" aria-label="Map of helpers by locality" />;
}
