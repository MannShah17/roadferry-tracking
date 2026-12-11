import { useCallback, useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { loadBrandStyle } from "../utils/mapStyle";
import {
  bearingBetween,
  easeOutCubic,
  haversineMeters,
  lerpAngle,
  lerpLatLng,
  pathBounds,
  pointAtDistance,
  projectOnPath,
  sliceCoords,
} from "../utils/geo";
import { isTwoWheeler } from "../utils/vehicle";
import { createDropEl, createEtaEl, createPickupEl, createVehicleEl, setEtaContent } from "./mapMarkers";
import { NavigationIcon } from "./Icons";
import { typicalSpeedMps, nextLiveSpeed, etaSpeedMps } from "../utils/eta";

const EMPTY = { type: "FeatureCollection", features: [] };
const lineFeature = (coords) => ({
  type: "Feature",
  properties: {},
  geometry: { type: "LineString", coordinates: coords },
});

const FOLLOW_VIEW = { zoom: 16.2, pitch: 58 };
const OVERVIEW_PITCH = 38;
const SNAP_METERS = 80;
const MIN_GLIDE_MS = 1500;
const MAX_GLIDE_MS = 6000;

// Marching-dash frames that make the route look like it is flowing forward.
const DASH_FRAMES = [
  [0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
  [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5],
];

const padding = () => ({ top: 110, bottom: 70, left: 50, right: 50 });

function addRouteLayers(map) {
  const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol" && l.layout?.["text-field"])?.id;
  const sources = ["trip-done", "trip-remaining", "approach"];
  sources.forEach((id) => map.addSource(id, { type: "geojson", data: EMPTY }));

  const round = { "line-cap": "round", "line-join": "round" };
  const add = (layer) => map.addLayer({ ...layer, layout: { ...round, ...(layer.layout || {}) } }, firstLabel);

  add({ id: "trip-done-line", type: "line", source: "trip-done", paint: { "line-color": "#9aa5b4", "line-width": 5, "line-opacity": 0.55 } });
  add({ id: "trip-glow", type: "line", source: "trip-remaining", paint: { "line-color": "#1B2E4B", "line-width": 16, "line-blur": 12, "line-opacity": 0.28 } });
  add({ id: "trip-casing", type: "line", source: "trip-remaining", paint: { "line-color": "#ffffff", "line-width": 10 } });
  add({ id: "trip-line", type: "line", source: "trip-remaining", paint: { "line-color": "#1B2E4B", "line-width": 6 } });
  add({ id: "trip-flow", type: "line", source: "trip-remaining", paint: { "line-color": "#ffffff", "line-width": 2.2, "line-opacity": 0.85, "line-dasharray": DASH_FRAMES[0] } });

  add({ id: "approach-glow", type: "line", source: "approach", paint: { "line-color": "#FF6B2B", "line-width": 14, "line-blur": 10, "line-opacity": 0.3 } });
  add({ id: "approach-casing", type: "line", source: "approach", paint: { "line-color": "#ffffff", "line-width": 9 } });
  add({ id: "approach-line", type: "line", source: "approach", paint: { "line-color": "#FF6B2B", "line-width": 5.5 } });
}

export default function MapCanvas({ pickup, drop, vehicleName, fix, phase, tripRoute, approachRoute, onMetrics }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState("overview"); // overview | follow | free
  const modeRef = useRef("overview");

  // Latest props for use inside rAF callbacks / map events.
  const latest = useRef({});
  latest.current = { pickup, drop, tripRoute, approachRoute, phase, onMetrics, vehicleName };

  const rt = useRef({
    vehicle: null, eta: null, pickupMarker: null, dropMarker: null,
    pos: null, bearing: 0, camBearing: 0, s: null, route: null,
    glideFrame: null, drawFrame: null, flowFrame: null,
    lastFixAt: 0, lastFix: null, lastProgressAt: 0, drawn: false, flying: false,
    autoFollowed: false, metricsKey: "", fitted: false,
  }).current;

  const changeMode = useCallback((next) => {
    modeRef.current = next;
    setMode(next);
  }, []);

  // ---- route + progress rendering ------------------------------------------
  const updateRoutes = useCallback((sActive) => {
    const map = mapRef.current;
    if (!map) return;
    const { tripRoute: trip, approachRoute: appr, phase: ph } = latest.current;
    const pickupPhase = ph === "pickup";
    const set = (id, data) => map.getSource(id)?.setData(data);

    if (trip && rt.drawn) {
      const total = trip.cum[trip.cum.length - 1];
      const sTrip = !pickupPhase && sActive != null ? sActive : 0;
      set("trip-done", sTrip > 5 ? lineFeature(sliceCoords(trip.path, trip.cum, 0, sTrip)) : EMPTY);
      set("trip-remaining", lineFeature(sliceCoords(trip.path, trip.cum, sTrip, total)));
    }
    if (pickupPhase && appr) {
      const total = appr.cum[appr.cum.length - 1];
      set("approach", lineFeature(sliceCoords(appr.path, appr.cum, sActive ?? 0, total)));
    } else {
      set("approach", EMPTY);
    }
  }, [rt]);

  const computeMetrics = useCallback(() => {
    const { tripRoute: trip, approachRoute: appr, phase: ph, pickup: pk, drop: dp, onMetrics: cb } = latest.current;
    if (!rt.pos) return;
    const pickupPhase = ph === "pickup";
    const route = pickupPhase ? appr : trip;

    let remainingM;
    if (route && rt.route === route && rt.s != null) {
      remainingM = Math.max(0, route.cum[route.cum.length - 1] - rt.s); // real road distance left on the route
    } else {
      remainingM = haversineMeters(rt.pos, pickupPhase ? pk : dp) * 1.3;
    }
    // Time = distance / realistic speed: this vehicle type's real city speed, blended with how fast the driver is
    // actually moving right now (see utils/eta.js — the routing engine's own speeds are ~2x too optimistic here).
    const secPerMeter = 1 / etaSpeedMps(rt.liveSpeed ?? null, typicalSpeedMps(latest.current.vehicleName));

    const etaSec = remainingM * secPerMeter;
    const etaMin = remainingM < 40 ? 0 : Math.max(1, Math.round(etaSec / 60));
    const totalTrip = trip ? trip.cum[trip.cum.length - 1] : null;
    const progress = !pickupPhase && trip && rt.route === trip && rt.s != null && totalTrip ? Math.min(1, rt.s / totalTrip) : null;

    if (rt.eta) setEtaContent(rt.eta.getElement(), etaMin);

    const key = `${ph}:${etaMin}:${Math.round(remainingM / 50)}:${progress != null ? Math.round(progress * 100) : "-"}`;
    if (key !== rt.metricsKey) {
      rt.metricsKey = key;
      cb?.({ phase: ph, remainingM, etaMin, arrivalTs: Date.now() + etaSec * 1000, progress });
    }
  }, [rt]);

  // ---- camera ---------------------------------------------------------------
  const enterFollow = useCallback(() => {
    const map = mapRef.current;
    if (!map || !rt.pos) return;
    changeMode("follow");
    rt.camBearing = rt.bearing;
    rt.flying = true;
    map.flyTo({
      center: [rt.pos.lng, rt.pos.lat],
      zoom: FOLLOW_VIEW.zoom,
      pitch: FOLLOW_VIEW.pitch,
      bearing: rt.bearing,
      duration: 2200,
      essential: true,
    });
    // Registered *after* flyTo: starting it stops any running animation, which
    // fires that animation's moveend synchronously and must not clear the flag.
    map.once("moveend", () => {
      rt.flying = false;
    });
  }, [rt, changeMode]);

  const enterOverview = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const { tripRoute: trip, pickup: pk, drop: dp } = latest.current;
    changeMode("overview");
    const pts = trip ? [...trip.path] : [pk, dp];
    if (rt.pos) pts.push(rt.pos);
    map.fitBounds(pathBounds(pts), { padding: padding(), pitch: OVERVIEW_PITCH, bearing: 0, duration: 1400, essential: true });
  }, [rt, changeMode]);

  const toggle3d = () => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ pitch: map.getPitch() > 10 ? 0 : FOLLOW_VIEW.pitch, duration: 700 });
  };

  // ---- map init -------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    let resizeObserver;
    let map;

    (async () => {
      const style = await loadBrandStyle();
      if (cancelled || !containerRef.current) return;
      const { pickup: pk, drop: dp } = latest.current;

      map = new maplibregl.Map({
        container: containerRef.current,
        style,
        center: [pk.lng, pk.lat],
        zoom: 12,
        pitch: 0,
        maxPitch: 75,
        attributionControl: false,
        fadeDuration: 150,
        canvasContextAttributes: { antialias: true },
      });
      map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");

      map.on("load", () => {
        if (cancelled) return;
        addRouteLayers(map);
        try {
          map.setSky({
            "sky-color": "#cfe3f7",
            "horizon-color": "#f4f6f9",
            "fog-color": "#f4f6f9",
            "sky-horizon-blend": 0.6,
            "horizon-fog-blend": 0.8,
            "fog-ground-blend": 0.9,
          });
        } catch {
          // sky is a visual nicety only
        }
        map.fitBounds(pathBounds([pk, dp]), { padding: padding(), duration: 0 });

        let frame = 0;
        let last = 0;
        const tick = (ts) => {
          if (ts - last > 90) {
            last = ts;
            frame = (frame + 1) % DASH_FRAMES.length;
            if (map.getLayer("trip-flow")) map.setPaintProperty("trip-flow", "line-dasharray", DASH_FRAMES[frame]);
          }
          rt.flowFrame = requestAnimationFrame(tick);
        };
        rt.flowFrame = requestAnimationFrame(tick);

        mapRef.current = map;
        setReady(true);
      });

      const userMoved = (e) => {
        if (e.originalEvent && modeRef.current === "follow") changeMode("free");
      };
      map.on("dragstart", userMoved);
      map.on("rotatestart", userMoved);
      map.on("pitchstart", userMoved);

      resizeObserver = new ResizeObserver(() => map.resize());
      resizeObserver.observe(containerRef.current);
    })();

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      cancelAnimationFrame(rt.flowFrame);
      cancelAnimationFrame(rt.glideFrame);
      cancelAnimationFrame(rt.drawFrame);
      map?.remove();
      mapRef.current = null;
      Object.assign(rt, {
        vehicle: null, eta: null, pickupMarker: null, dropMarker: null,
        pos: null, s: null, route: null, drawn: false, fitted: false,
        autoFollowed: false, metricsKey: "", lastFixAt: 0, lastFix: null, flying: false,
      });
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- pickup / drop pins ---------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (pickup) {
      if (!rt.pickupMarker) {
        rt.pickupMarker = new maplibregl.Marker({ element: createPickupEl(), anchor: "center", pitchAlignment: "viewport" });
        rt.pickupMarker.setLngLat([pickup.lng, pickup.lat]).addTo(map);
      } else rt.pickupMarker.setLngLat([pickup.lng, pickup.lat]);
    }
    if (drop) {
      if (!rt.dropMarker) {
        rt.dropMarker = new maplibregl.Marker({ element: createDropEl(), anchor: "bottom", pitchAlignment: "viewport" });
        rt.dropMarker.setLngLat([drop.lng, drop.lat]).addTo(map);
      } else rt.dropMarker.setLngLat([drop.lng, drop.lat]);
    }
  }, [ready, pickup, drop, rt]);

  // ---- route draw-in + first camera move -----------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !tripRoute) return;

    if (rt.drawn) {
      updateRoutes(rt.s);
      return;
    }

    const total = tripRoute.cum[tripRoute.cum.length - 1];
    const start = performance.now();
    const DRAW_MS = 1400;
    const draw = (now) => {
      const t = Math.min((now - start) / DRAW_MS, 1);
      const upTo = total * easeOutCubic(t);
      map.getSource("trip-remaining")?.setData(lineFeature(sliceCoords(tripRoute.path, tripRoute.cum, 0, Math.max(upTo, 1))));
      if (t < 1) {
        rt.drawFrame = requestAnimationFrame(draw);
      } else {
        rt.drawn = true;
        updateRoutes(rt.s);
      }
    };
    rt.drawFrame = requestAnimationFrame(draw);

    if (!rt.fitted && modeRef.current === "overview" && !rt.pos) {
      rt.fitted = true;
      map.fitBounds(pathBounds(tripRoute.path), { padding: padding(), pitch: OVERVIEW_PITCH, bearing: -12, duration: 1800 });
    }
    return () => cancelAnimationFrame(rt.drawFrame);
  }, [ready, tripRoute, rt, updateRoutes]);

  // Approach route / phase changes need a re-render of the line sources.
  useEffect(() => {
    if (ready) updateRoutes(rt.s);
  }, [ready, approachRoute, phase, rt, updateRoutes]);

  // ---- live vehicle ---------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !fix) return;

    const active = phase === "pickup" ? approachRoute : tripRoute;

    if (!rt.vehicle) {
      rt.vehicle = new maplibregl.Marker({
        element: createVehicleEl(isTwoWheeler(vehicleName)),
        anchor: "center",
        rotationAlignment: "map",
        pitchAlignment: "map",
      })
        .setLngLat([fix.lng, fix.lat])
        .addTo(map);
      rt.eta = new maplibregl.Marker({
        element: createEtaEl(),
        anchor: "bottom",
        offset: [0, -34],
        pitchAlignment: "viewport",
        rotationAlignment: "viewport",
      })
        .setLngLat([fix.lng, fix.lat])
        .addTo(map);
      rt.pos = { lat: fix.lat, lng: fix.lng };
    }

    const prevPos = rt.pos;
    const prevBearing = rt.bearing;

    // Where along the active road is the driver now (and were we before)?
    let sFrom = null;
    let sTo = null;
    if (active) {
      const projNew = projectOnPath(active.path, active.cum, fix);
      if (projNew && projNew.offMeters < SNAP_METERS) {
        sTo = projNew.along;
        if (rt.route === active && rt.s != null) {
          sFrom = rt.s;
        } else {
          const projOld = projectOnPath(active.path, active.cum, prevPos);
          sFrom = projOld && projOld.offMeters < SNAP_METERS ? projOld.along : sTo;
        }
        sTo = Math.max(sTo, sFrom);
      }
    }
    const onPath = sFrom != null && sTo != null;
    rt.route = active;
    if (!onPath) rt.s = null;

    // Glide for roughly as long as the gap between GPS fixes so motion never
    // stops-and-starts. Re-runs caused by a route/phase change reuse the same fix.
    const now0 = performance.now();
    const isNewFix = rt.lastFix !== fix;
    const glideMs = isNewFix && rt.lastFixAt ? Math.min(MAX_GLIDE_MS, Math.max(MIN_GLIDE_MS, now0 - rt.lastFixAt)) : 0;
    if (isNewFix) {
      rt.liveSpeed = nextLiveSpeed(rt.liveSpeed ?? null, rt.lastFix, fix, rt.lastFix ? haversineMeters(rt.lastFix, fix) : 0);
      rt.lastFix = fix;
      rt.lastFixAt = now0;
    }
    const hopMeters = haversineMeters(prevPos, fix);
    const stationary = hopMeters < 1 && (!onPath || sTo - sFrom < 1);
    const straightBearing = hopMeters > 3 ? bearingBetween(prevPos, fix) : null;

    cancelAnimationFrame(rt.glideFrame);

    const apply = (pos, brg, s, now) => {
      rt.pos = pos;
      if (s != null) rt.s = s;
      const lngLat = [pos.lng, pos.lat];
      rt.vehicle.setLngLat(lngLat);
      rt.eta.setLngLat(lngLat);
      if (brg != null) {
        rt.bearing = lerpAngle(rt.bearing, brg, 0.22);
        rt.vehicle.setRotation(rt.bearing);
      }
      if (modeRef.current === "follow" && !rt.flying) {
        rt.camBearing = lerpAngle(rt.camBearing, rt.bearing, 0.035);
        map.jumpTo({ center: lngLat, bearing: rt.camBearing });
      }
      if (now - rt.lastProgressAt > 120) {
        rt.lastProgressAt = now;
        updateRoutes(rt.s);
      }
    };

    if (glideMs === 0 || stationary) {
      const brg = onPath ? pointAtDistance(active.path, active.cum, sTo).bearing : straightBearing;
      apply({ lat: fix.lat, lng: fix.lng }, brg ?? prevBearing, onPath ? sTo : null, performance.now());
      if (brg != null) {
        rt.bearing = brg;
        rt.vehicle.setRotation(brg);
      }
      computeMetrics();
    } else {
      const startAt = performance.now();
      const step = (now) => {
        const t = Math.min((now - startAt) / glideMs, 1);
        if (onPath) {
          const s = sFrom + (sTo - sFrom) * t;
          const r = pointAtDistance(active.path, active.cum, s);
          apply(r.pos, r.bearing, s, now);
        } else {
          apply(lerpLatLng(prevPos, fix, t), straightBearing, null, now);
        }
        if (t < 1) {
          rt.glideFrame = requestAnimationFrame(step);
        } else {
          computeMetrics();
        }
      };
      rt.glideFrame = requestAnimationFrame(step);
      computeMetrics();
    }

    if (!rt.autoFollowed && modeRef.current === "overview") {
      rt.autoFollowed = true;
      rt.camBearing = rt.bearing;
      enterFollow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fix, tripRoute, approachRoute, phase]);

  return (
    <div className="map-canvas">
      <div ref={containerRef} className="map-gl" />

      <div className="map-fabs">
        <button className="map-fab" onClick={toggle3d} aria-label="Toggle 3D view">
          <span className="map-fab-text">3D</span>
        </button>
        <button
          className={`map-fab ${mode === "overview" ? "active" : ""}`}
          onClick={enterOverview}
          aria-label="Show whole route"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
          </svg>
        </button>
        <button
          className={`map-fab ${mode === "follow" ? "active" : ""}`}
          onClick={enterFollow}
          disabled={!fix}
          aria-label="Follow vehicle"
        >
          <NavigationIcon size={18} />
        </button>
      </div>
    </div>
  );
}
