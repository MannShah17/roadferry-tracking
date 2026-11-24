import { lazy, Suspense, useMemo, useState } from "react";

import { useMockOrder } from "../hooks/useMockOrder";
import { useMockLocation } from "../hooks/useMockLocation";
import { useRoute } from "../hooks/useRoute";
import { getStepIndex, isTerminal } from "../utils/status";

import LoadingScreen from "../components/LoadingScreen";
import TerminalScreen from "../components/TerminalScreen";
import BrandHeader from "../components/BrandHeader";
import TripInfoCard from "../components/TripInfoCard";
import TestControlPanel from "../components/TestControlPanel";

const MapCanvas = lazy(() => import("../components/MapCanvas"));

// Drives the exact same UI as the real /:orderId page but with a synthetic
// order + a simulated GPS feed — lets you preview every state (heading to
// pickup, at pickup, delivered, cancelled, etc.) without a live backend order.
export default function TestTrackingPage() {
  const { order, status, setStatus } = useMockOrder();
  const [playing, setPlaying] = useState(true);

  const pickup = useMemo(
    () => ({ lat: order.pickup.latitude, lng: order.pickup.longitude }),
    [order.pickup],
  );
  const drop = useMemo(
    () => ({ lat: order.drop.latitude, lng: order.drop.longitude }),
    [order.drop],
  );

  const [metrics, setMetrics] = useState(null);
  const phase = getStepIndex(status) <= 3 ? "pickup" : "drop";
  // Before pickup the simulated driver starts a few km away and drives to the
  // pickup (exercising the approach route); after pickup it drives pickup -> drop.
  const approachStart = useMemo(() => ({ lat: pickup.lat + 0.022, lng: pickup.lng - 0.027 }), [pickup]);
  const { tripRoute, approachRoute } = useRoute({
    orderId: null,
    pickup,
    drop,
    fix: phase === "pickup" ? approachStart : null,
    phase,
  });
  const mockPath = phase === "pickup" ? approachRoute?.path : tripRoute?.path;
  const { fix, finished, reset } = useMockLocation(mockPath, {
    playing: playing && !isTerminal(status),
  });

  const controlPanel = (
    <TestControlPanel
      status={status}
      setStatus={setStatus}
      playing={playing}
      setPlaying={setPlaying}
      finished={finished}
      onReset={reset}
    />
  );

  if (isTerminal(status)) {
    return (
      <div className="test-page-wrap">
        <TerminalScreen order={order} />
        {controlPanel}
      </div>
    );
  }

  return (
    <div className="test-page-wrap">
      <div className="tracking-page">
        <div className="map-area">
          <Suspense fallback={<LoadingScreen />}>
            <MapCanvas
              pickup={pickup}
              drop={drop}
              vehicleName={order.vehicle.name}
              fix={fix}
              phase={phase}
              tripRoute={tripRoute}
              approachRoute={approachRoute}
              onMetrics={setMetrics}
            />
          </Suspense>
          <BrandHeader connected={playing} />
          {!fix && (
            <div className="waiting-banner">
              <span className="spinner-sm" />
              Waiting for live location…
            </div>
          )}
        </div>

        <TripInfoCard order={order} lastFixTimestamp={fix?.timestamp} metrics={fix ? metrics : null} connected={playing} onShare={() => {}} />
      </div>

      {controlPanel}
    </div>
  );
}
