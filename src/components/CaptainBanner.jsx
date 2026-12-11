import { TruckIcon } from "./Icons";
import { getStepIndex } from "../utils/status";

// A small, quiet one-line pill over the map. Wording follows the trip stage; before the first GPS fix arrives it
// says we're locating the Captain.
function lineFor(step, name, hasFix) {
  const who = name ? `Captain ${name}` : "Your Captain";
  if (!hasFix && step !== 3) return "Locating your Captain…";
  if (step <= 2) return `${who} is on the way`;
  if (step === 3) return `${name ? `Captain ${name}` : "Your Captain"} reached the pickup`;
  if (step === 4) return "Your goods are on the way";
  return `${who} has arrived`;
}

export default function CaptainBanner({ status, driverName, hasFix }) {
  const first = String(driverName || "").trim().split(/\s+/)[0];
  const name = first ? first[0].toUpperCase() + first.slice(1).toLowerCase() : "";
  const step = getStepIndex(status);
  return (
    <div className="captain-pill" role="status" aria-live="polite">
      <span className="captain-pill-icon">
        {hasFix || step === 3 ? <TruckIcon size={13} /> : <span className="spinner-sm" />}
      </span>
      <span className="captain-pill-text">{lineFor(step, name, hasFix)}</span>
    </div>
  );
}
