import { useEffect, useRef, useState } from "react";
import { fetchRoute } from "../services/routeService";
import { buildCumulative, haversineMeters, projectOnPath } from "../utils/geo";

const OFF_ROUTE_METERS = 150;
const REFETCH_MIN_MS = 30000;
const ARRIVED_METERS = 60;

const withCum = (route) => (route ? { ...route, cum: buildCumulative(route.path) } : null);

// Resolves the road geometry for an order:
//   tripRoute     pickup -> drop (fetched once)
//   approachRoute driver -> pickup (only while heading to pickup; re-fetched if
//                 the driver strays off it)
export function useRoute({ orderId, pickup, drop, fix, phase }) {
  const [tripRoute, setTripRoute] = useState(null);
  const [approachRoute, setApproachRoute] = useState(null);
  const approachMetaRef = useRef({ at: 0, loading: false });

  const pickupKey = pickup ? `${pickup.lat},${pickup.lng}` : null;
  const dropKey = drop ? `${drop.lat},${drop.lng}` : null;

  useEffect(() => {
    if (!pickup || !drop) return;
    const ctrl = new AbortController();
    fetchRoute({ orderId, leg: "trip", from: pickup, to: drop, signal: ctrl.signal })
      .then((r) => setTripRoute(withCum(r)))
      .catch(() => {});
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, pickupKey, dropKey]);

  useEffect(() => {
    if (phase !== "pickup") {
      setApproachRoute(null);
      approachMetaRef.current = { at: 0, loading: false };
      return;
    }
    if (!fix || !pickup) return;

    if (haversineMeters(fix, pickup) < ARRIVED_METERS) {
      setApproachRoute(null);
      return;
    }

    const meta = approachMetaRef.current;
    if (meta.loading) return;

    if (approachRoute) {
      const proj = projectOnPath(approachRoute.path, approachRoute.cum, fix);
      const offRoute = proj && proj.offMeters > OFF_ROUTE_METERS;
      if (!offRoute || Date.now() - meta.at < REFETCH_MIN_MS) return;
    }

    meta.loading = true;
    meta.at = Date.now();
    fetchRoute({ orderId, leg: "approach", from: fix, to: pickup })
      .then((r) => setApproachRoute(withCum(r)))
      .catch(() => {})
      .finally(() => {
        meta.loading = false;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, phase, fix, pickupKey]);

  return { tripRoute, approachRoute };
}
