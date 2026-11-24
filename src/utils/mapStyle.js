// RoadFerry brand map: OpenFreeMap's "liberty" vector style (free, no API key)
// re-coloured into a calm, low-noise light theme so the route + vehicle are the
// focus. Applied to the style JSON *before* the map is created, so there is
// never a flash of the default colours.

export const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

const C = {
  land: "#f4f6f9",
  park: "#e3efe6",
  water: "#cde4f7",
  building: "#e8ebf0",
  buildingEdge: "#dce0e7",
  building3d: "#dde2ea",
  road: "#ffffff",
  roadCasing: "#dde2ea",
  highway: "#ffd8c2",
  highwayCasing: "#f3ae88",
  path: "#e6eaf0",
  rail: "#cfd5de",
  label: "#5d6b7e",
  halo: "#ffffff",
};

const HIDDEN = [/^poi_/, /^airport$/, /^road_shield/, /^highway-shield/, /^road_one_way/, /^aeroway/, /^boundary_(3|disputed)/];

function mergePaint(layer, props) {
  layer.paint = { ...(layer.paint || {}), ...props };
}

function brandLayer(layer) {
  const id = layer.id;

  if (HIDDEN.some((re) => re.test(id))) {
    layer.layout = { ...(layer.layout || {}), visibility: "none" };
    return;
  }
  if (id === "natural_earth") {
    layer.layout = { ...(layer.layout || {}), visibility: "none" };
    return;
  }

  if (layer.type === "background") {
    mergePaint(layer, { "background-color": C.land });
    return;
  }

  if (id === "water") {
    mergePaint(layer, { "fill-color": C.water });
    return;
  }
  if (id.startsWith("waterway")) {
    if (layer.type === "line") mergePaint(layer, { "line-color": C.water });
    return;
  }
  if (id === "building") {
    mergePaint(layer, { "fill-color": C.building, "fill-outline-color": C.buildingEdge });
    return;
  }
  if (id === "building-3d") {
    mergePaint(layer, { "fill-extrusion-color": C.building3d, "fill-extrusion-opacity": 0.9 });
    return;
  }

  if (/^(park|landcover_(wood|grass|wetland)|landuse_(pitch|track|cemetery))/.test(id)) {
    if (layer.type === "fill") mergePaint(layer, { "fill-color": C.park });
    if (layer.type === "line") mergePaint(layer, { "line-color": C.park });
    return;
  }
  if (/^(landuse_|landcover_)/.test(id) && layer.type === "fill") {
    mergePaint(layer, { "fill-color": C.land });
    return;
  }

  if (layer.type === "line" && /^(road|bridge|tunnel)_/.test(id)) {
    const isCasing = id.endsWith("_casing");
    const isMajor = /motorway|trunk_primary/.test(id);
    if (/rail|transit/.test(id)) {
      mergePaint(layer, { "line-color": C.rail });
    } else if (/path|pedestrian/.test(id)) {
      mergePaint(layer, { "line-color": C.path });
    } else if (isMajor) {
      mergePaint(layer, { "line-color": isCasing ? C.highwayCasing : C.highway });
    } else {
      mergePaint(layer, { "line-color": isCasing ? C.roadCasing : C.road });
    }
    return;
  }

  if (layer.type === "symbol" && layer.layout && layer.layout["text-field"]) {
    mergePaint(layer, { "text-color": C.label, "text-halo-color": C.halo });
  }
}

export async function loadBrandStyle() {
  try {
    const response = await fetch(STYLE_URL);
    if (!response.ok) throw new Error(`style HTTP ${response.status}`);
    const style = await response.json();
    style.layers.forEach(brandLayer);
    return style;
  } catch (err) {
    console.warn("Brand style failed to load, using default style:", err);
    return STYLE_URL;
  }
}
