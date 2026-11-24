import { haversineMeters, straightLinePath } from "../utils/geo";

// Road routes come from the RoadFerry backend (cached, OSRM-backed) — no Google
// Directions. If the backend is unreachable we ask OSRM directly, and if even
// that fails we draw a straight line so tracking never breaks.

const API_BASE = (import.meta.env.VITE_API_URL || import.meta.env.VITE_SOCKET_URL || "https://api.roadferry.in").replace(/\/$/, "");
const OSRM_BASE = (import.meta.env.VITE_OSRM_URL || "https://router.project-osrm.org").replace(/\/$/, "");

const sessionCache = new Map();

const toPath = (coords) => coords.map(([lng, lat]) => ({ lat, lng }));

async function viaBackend({ orderId, leg, from, signal }) {
  const qs = leg === "approach" ? `?leg=approach&from=${from.lat},${from.lng}` : "";
  const res = await fetch(`${API_BASE}/api/tracking/route/${encodeURIComponent(orderId)}${qs}`, { signal });
  if (!res.ok) throw new Error(`backend route HTTP ${res.status}`);
  const json = await res.json();
  if (!json.success || !json.coordinates?.length) throw new Error("backend route empty");
  return { path: toPath(json.coordinates), distance_m: json.distance_m, duration_s: json.duration_s, source: "backend" };
}

async function viaOsrm({ from, to, signal }) {
  const url = `${OSRM_BASE}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
  const json = await res.json();
  const route = json.routes?.[0];
  if (json.code !== "Ok" || !route) throw new Error("OSRM no route");
  return {
    path: toPath(route.geometry.coordinates),
    distance_m: Math.round(route.distance),
    duration_s: Math.round(route.duration),
    source: "osrm",
  };
}

function straightLineRoute(from, to) {
  const distance_m = Math.round(haversineMeters(from, to));
  return { path: straightLinePath(from, to), distance_m, duration_s: Math.round(distance_m / 6.9), source: "straight" };
}

// leg: "trip" (pickup -> drop) or "approach" (driver -> pickup).
export async function fetchRoute({ orderId, leg = "trip", from, to, signal }) {
  const key = `${orderId || "-"}:${leg}:${from.lat.toFixed(3)},${from.lng.toFixed(3)}:${to.lat.toFixed(3)},${to.lng.toFixed(3)}`;
  if (sessionCache.has(key)) return sessionCache.get(key);

  let route = null;
  if (orderId) {
    try {
      route = await viaBackend({ orderId, leg, from, signal });
    } catch (err) {
      if (err.name === "AbortError") throw err;
      console.warn("Backend route unavailable, trying OSRM directly:", err.message);
    }
  }
  if (!route) {
    try {
      route = await viaOsrm({ from, to, signal });
    } catch (err) {
      if (err.name === "AbortError") throw err;
      console.warn("OSRM unavailable, using straight line:", err.message);
      return straightLineRoute(from, to);
    }
  }
  sessionCache.set(key, route);
  return route;
}
