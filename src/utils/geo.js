// Geometry helpers for road-following marker animation and route progress.
// All paths are arrays of { lat, lng }.

export function toRad(deg) {
  return (deg * Math.PI) / 180;
}

export function toDeg(rad) {
  return (rad * 180) / Math.PI;
}

export function haversineMeters(a, b) {
  const R = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Bearing in degrees (0 = north, 90 = east) from point a to point b.
export function bearingBetween(a, b) {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

// Moves angle `a` toward `b` along the shortest arc (t in 0..1).
export function lerpAngle(a, b, t) {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}

export function lerpLatLng(a, b, t) {
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
}

export function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

export function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

// Straight-line path between two points — last-resort fallback when no road
// routing service is reachable, so tracking still works (just not road-snapped).
export function straightLinePath(a, b, steps = 80) {
  const pts = [];
  for (let i = 0; i <= steps; i++) pts.push(lerpLatLng(a, b, i / steps));
  return pts;
}

// Cumulative distance (metres) at every vertex of the path.
export function buildCumulative(path) {
  const cum = new Array(path.length);
  cum[0] = 0;
  for (let i = 1; i < path.length; i++) {
    cum[i] = cum[i - 1] + haversineMeters(path[i - 1], path[i]);
  }
  return cum;
}

// Projects `point` onto the nearest segment of the path. Returns the distance
// along the path (metres) of the projected point plus how far off-route it is.
export function projectOnPath(path, cum, point) {
  if (!path || path.length < 2) return null;
  const kLat = 111320;
  const kLng = 111320 * Math.cos(toRad(point.lat));
  let best = { offMeters: Infinity, along: 0 };

  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const ax = (a.lng - point.lng) * kLng;
    const ay = (a.lat - point.lat) * kLat;
    const bx = (b.lng - point.lng) * kLng;
    const by = (b.lat - point.lat) * kLat;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const px = ax + dx * t;
    const py = ay + dy * t;
    const off = Math.sqrt(px * px + py * py);
    if (off < best.offMeters) {
      best = { offMeters: off, along: cum[i] + (cum[i + 1] - cum[i]) * t };
    }
  }
  return best;
}

// Point at `s` metres along the path, plus the local direction of travel.
export function pointAtDistance(path, cum, s) {
  const total = cum[cum.length - 1];
  const d = Math.max(0, Math.min(total, s));
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const segLen = cum[hi] - cum[lo];
  const t = segLen === 0 ? 0 : (d - cum[lo]) / segLen;
  const pos = lerpLatLng(path[lo], path[hi], t);

  // Look a few metres ahead so the heading doesn't flick at every vertex.
  const ahead = d + 12 <= total ? pointAtDistanceRaw(path, cum, d + 12) : path[path.length - 1];
  const bearing = haversineMeters(pos, ahead) > 0.5 ? bearingBetween(pos, ahead) : null;
  return { pos, bearing };
}

function pointAtDistanceRaw(path, cum, d) {
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const segLen = cum[hi] - cum[lo];
  const t = segLen === 0 ? 0 : (d - cum[lo]) / segLen;
  return lerpLatLng(path[lo], path[hi], t);
}

// Sub-path from distance `from` to `to` (metres) as [lng, lat] coordinates.
export function sliceCoords(path, cum, from, to) {
  const total = cum[cum.length - 1];
  const start = Math.max(0, Math.min(total, from));
  const end = Math.max(start, Math.min(total, to));
  const out = [];
  const s = pointAtDistanceRaw(path, cum, start);
  out.push([s.lng, s.lat]);
  for (let i = 0; i < path.length; i++) {
    if (cum[i] > start && cum[i] < end) out.push([path[i].lng, path[i].lat]);
  }
  const e = pointAtDistanceRaw(path, cum, end);
  out.push([e.lng, e.lat]);
  return out;
}

export function pathBounds(path) {
  let minLat = Infinity;
  let minLng = Infinity;
  let maxLat = -Infinity;
  let maxLng = -Infinity;
  for (const p of path) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lng < minLng) minLng = p.lng;
    if (p.lng > maxLng) maxLng = p.lng;
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}
