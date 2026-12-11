// The customer app appends ", <city>, <pincode>" to a location's text every time the pin is confirmed, so stored
// addresses can read "…, Vadodara, 390001, Vadodara, 390001". Show each comma-separated part once (first kept).
export function dedupeAddress(text) {
  if (typeof text !== "string" || !text.includes(",")) return text;
  const seen = new Set();
  const out = [];
  for (const raw of text.split(",")) {
    const part = raw.trim();
    if (!part) continue;
    const key = part.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(part);
  }
  return out.join(", ");
}
