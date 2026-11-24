// DOM builders for the map markers. MapLibre markers take plain elements, so
// these return HTMLElements styled by the .rf-* rules in App.css.

const el = (tag, className, html) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html != null) node.innerHTML = html;
  return node;
};

// MapLibre positions a marker by writing an inline `transform` on its element,
// so CSS animations/transforms must live on an inner node, never the root.
const wrap = (inner) => {
  const root = document.createElement("div");
  root.appendChild(inner);
  return root;
};

const TWO_WHEELER_SVG = `
<svg width="26" height="26" viewBox="0 0 24 24" fill="none">
  <path d="M12 2c-1.1 0-2 .9-2 2 0 .74.4 1.38 1 1.72V8H9.5L8 11H6c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3c0-.35-.06-.69-.17-1H9l1.5-3h3l1.5 3h-.83c-.11.31-.17.65-.17 1 0 1.66 1.34 3 3 3s3-1.34 3-3-1.34-3-3-3h-1.5L13 8h-.5V5.72c.6-.34 1-.98 1-1.72 0-1.1-.9-2-2-2Z" fill="#FF6B2B"/>
  <circle cx="6" cy="14" r="1.6" fill="#fff"/><circle cx="18" cy="14" r="1.6" fill="#fff"/>
</svg>`;

const TRUCK_SVG = `
<svg width="26" height="26" viewBox="0 0 24 24" fill="none">
  <rect x="7" y="2" width="10" height="13" rx="2" fill="#FF6B2B"/>
  <rect x="8.3" y="4" width="7.4" height="5.5" rx="1" fill="#fff" fill-opacity="0.45"/>
  <path d="M9 15h6l2.2 4.2c.3.6-.1 1.3-.8 1.3H7.6c-.7 0-1.1-.7-.8-1.3L9 15Z" fill="#FF6B2B"/>
  <circle cx="8.5" cy="20" r="1.6" fill="#1B2E4B"/><circle cx="15.5" cy="20" r="1.6" fill="#1B2E4B"/>
</svg>`;

export function createPickupEl() {
  const root = el("div", "rf-pickup");
  root.append(el("span", "rf-tag", "Pickup"), el("span", "rf-ripple"), el("span", "rf-dot"));
  return wrap(root);
}

export function createDropEl() {
  const root = el("div", "rf-drop");
  root.append(
    el("span", "rf-tag rf-tag-drop", "Drop"),
    el(
      "span",
      "rf-pin",
      `<svg width="34" height="44" viewBox="0 0 34 44" fill="none">
        <path d="M17 42C17 42 3 28 3 17a14 14 0 1 1 28 0c0 11-14 25-14 25z" fill="#FF6B2B" stroke="#fff" stroke-width="3"/>
        <circle cx="17" cy="17" r="5.5" fill="#fff"/>
      </svg>`,
    ),
    el("span", "rf-pin-shadow"),
  );
  return wrap(root);
}

export function createVehicleEl(twoWheeler) {
  const root = el("div", "rf-vehicle");
  root.append(
    el("span", "rf-v-pulse"),
    el("span", "rf-v-pulse rf-v-pulse-2"),
    el("span", "rf-v-cone"),
    el("span", "rf-v-body", twoWheeler ? TWO_WHEELER_SVG : TRUCK_SVG),
  );
  return wrap(root);
}

export function createEtaEl() {
  const root = el("div", "rf-eta");
  root.innerHTML = `<b class="rf-eta-num">--</b><small class="rf-eta-unit">min</small>`;
  return wrap(root);
}

export function setEtaContent(root, etaMin) {
  const num = root.querySelector(".rf-eta-num");
  const unit = root.querySelector(".rf-eta-unit");
  if (etaMin == null) {
    num.textContent = "--";
    unit.textContent = "min";
  } else if (etaMin <= 0) {
    num.textContent = "Here";
    unit.textContent = "";
  } else if (etaMin >= 90) {
    num.textContent = (etaMin / 60).toFixed(1);
    unit.textContent = "hr";
  } else {
    num.textContent = String(etaMin);
    unit.textContent = "min";
  }
}
