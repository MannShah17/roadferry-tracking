import { dedupeAddress } from "./address";

// Maps the raw order_details Firestore document (backend's storage schema)
// into the flat shape the tracking UI components expect. Kept separate from
// the REST API's own formatting so this stays in sync with what's actually
// stored, independent of any one controller's response shape.

function formatAddress(loc) {
  if (!loc) return null;
  // area already ends with ", <city>, <pincode>" (often repeated), and city/pincode are appended again here — dedupe the whole line
  return dedupeAddress([loc.flat_name, loc.area, loc.city, loc.pincode].filter(Boolean).join(", "));
}

// Some orders store the vehicle type's Firestore doc id (e.g. "vjOMj99dZ0ccqVMQrWFM")
// in vehicle_details.vehicle_type instead of its name. A real name has a space or
// is short/lower-case-friendly; an id is a 20-char alphanumeric token. Never show an id.
function looksLikeId(v) {
  return typeof v === "string" && /^[A-Za-z0-9]{18,}$/.test(v.trim());
}

function pickVehicleName(vehicle, raw) {
  const candidates = [raw.vehicle_type, vehicle.vehicle_type];
  return candidates.find((c) => typeof c === "string" && c.trim() && !looksLikeId(c)) || null;
}

export function normalizeOrder(id, raw) {
  const pickup = raw.pickup_location || {};
  const drop = raw.drop_location || {};
  const driver = raw.driver_details || null;
  const vehicle = raw.vehicle_details || {};

  return {
    id,
    status: raw.status || "",
    orderId: raw.order_id || id,
    vehicle: {
      name: pickVehicleName(vehicle, raw),
      number: vehicle.vehicle_number || null,
    },
    driver_info:
      driver && (driver.first_name || driver.phone || driver.phone_number)
        ? {
            name: `${driver.first_name || ""} ${driver.last_name || ""}`.trim() || null,
            phone: driver.phone || driver.phone_number || null,
          }
        : null,
    pickup: {
      address: formatAddress(pickup),
      latitude: pickup.coordinate?.latitude || null,
      longitude: pickup.coordinate?.longitude || null,
    },
    drop: {
      address: formatAddress(drop),
      latitude: drop.coordinate?.latitude || null,
      longitude: drop.coordinate?.longitude || null,
    },
    total_distance: raw.distance ? `${raw.distance} km` : null,
  };
}
