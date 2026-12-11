// ETA speed model.
//
// The road-routing engine (OSRM) has no live traffic and assumes 26-56 km/h on Vadodara roads, but real RoadFerry
// trips average ~19 km/h door to door (measured on 368 completed drop legs: median 19.4 km/h for 2-wheelers, 17.3 for
// 3-wheelers, 15.8 for rickshaws; p25-p75 = 14-25 km/h). So the route is used for DISTANCE only, and time comes from:
//   1. what this vehicle type really does in the city (below), blended with
//   2. how fast THIS driver is actually moving right now (measured from consecutive GPS fixes).

const KMH = (v) => v / 3.6;

// Typical city speed (m/s) by vehicle type — re-tune from completed orders when there is enough new data.
export function typicalSpeedMps(vehicleName) {
  const n = String(vehicleName || "").toLowerCase();
  if (/rickshaw/.test(n)) return KMH(16);
  if (/3\s*-?\s*wheel|three/.test(n)) return KMH(17);
  if (/scooter|2\s*-?\s*wheel|bike|two/.test(n)) return KMH(19.5);
  if (/ace|pickup|truck|tempo|mini|canter|eicher|bolero/.test(n)) return KMH(24); // few samples — conservative
  return KMH(19);
}

const toMs = (t) => {
  if (typeof t === "number") return t;
  const v = Date.parse(t);
  return Number.isFinite(v) ? v : NaN;
};

// Smoothed live speed (m/s) from consecutive fixes. Returns the previous value when the pair is unusable
// (too close in time, too far apart in time, or the driver is standing still — a red light must not zero the ETA).
export function nextLiveSpeed(prev, prevFix, fix, distanceM) {
  if (!prevFix || !fix) return prev ?? null;
  const dt = (toMs(fix.timestamp) - toMs(prevFix.timestamp)) / 1000;
  if (!Number.isFinite(dt) || dt < 1.5 || dt > 90) return prev ?? null;
  const v = distanceM / dt;
  if (!Number.isFinite(v) || v < 0.8 || v > 25) return prev ?? null; // standing still or a GPS jump
  return prev == null ? v : 0.7 * prev + 0.3 * v;
}

// Speed used for the ETA: half live, half typical once we've seen the driver move, else typical. Always plausible.
export function etaSpeedMps(liveMps, typicalMps) {
  const v = liveMps == null ? typicalMps : 0.5 * liveMps + 0.5 * typicalMps;
  return Math.min(KMH(45), Math.max(KMH(9), v));
}
