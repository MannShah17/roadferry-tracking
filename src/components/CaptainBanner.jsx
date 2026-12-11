import { TruckIcon } from "./Icons";
import { getStepIndex } from "../utils/status";

// The friendly "Captain" strip over the map. Wording follows the trip stage; before the first GPS fix arrives it
// says we're locating the Captain (instead of a bare "waiting for location").
function copyFor(step, name, hasFix) {
  const who = name ? `Captain ${name}` : "Your Captain";
  if (step <= 1) return { title: "Your RoadFerry Captain is on the way", sub: hasFix ? `${who} is heading to the pickup point` : "Locating your Captain…" };
  if (step === 2) return { title: "Your RoadFerry Captain is on the way", sub: hasFix ? `${who} is heading to the pickup point` : "Locating your Captain…" };
  if (step === 3) return { title: "Your Captain has reached the pickup", sub: "Loading your goods" };
  if (step === 4) return { title: "Your goods are on the way", sub: hasFix ? `${who} is delivering your order` : "Locating your Captain…" };
  return { title: "Your Captain has arrived", sub: "At the drop location" };
}

export default function CaptainBanner({ status, driverName, hasFix }) {
  const first = String(driverName || "").trim().split(/\s+/)[0];
  const { title, sub } = copyFor(getStepIndex(status), first ? first[0].toUpperCase() + first.slice(1).toLowerCase() : "", hasFix);
  return (
    <div className="captain-banner" role="status" aria-live="polite">
      <span className="captain-icon">
        <TruckIcon size={20} />
      </span>
      <span className="captain-text">
        <strong>{title}</strong>
        <small>
          {!hasFix && <span className="spinner-sm" />}
          {sub}
        </small>
      </span>
    </div>
  );
}
