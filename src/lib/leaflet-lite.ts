/**
 * Leaflet as this app uses it: self-hosted under /public/vendor (no CDN, no npm package), loaded only
 * when a map opens, and typed here for the handful of calls the maps make. The address picker and the
 * rider preview map carry their own older copies of this loader; they all share `window.L`.
 */
export type LLatLng = { lat: number; lng: number };
export type LEvent = { latlng: LLatLng; originalEvent?: Event };
export type LLayer = {
  addTo: (m: LMap | LLayer) => LLayer; remove: () => void;
  on: (e: string, f: (ev: LEvent) => void) => LLayer;
  setLatLngs?: (c: [number, number][]) => void; getLatLng?: () => LLatLng; setStyle?: (o: object) => void;
  bindTooltip?: (text: string, o?: object) => LLayer; bringToFront?: () => void; clearLayers?: () => void;
};
export type LMap = {
  attributionControl?: { setPrefix: (p: string) => void };
  setView: (c: [number, number], z?: number, o?: object) => LMap; fitBounds: (b: unknown, o?: object) => void;
  getCenter: () => LLatLng; getZoom: () => number; invalidateSize: () => void; remove: () => void;
  on: (e: string, f: (ev: LEvent) => void) => LMap; off: (e: string) => LMap;
  scrollWheelZoom: { enable: () => void; disable: () => void };
  latLngToContainerPoint: (c: [number, number] | LLatLng) => { x: number; y: number };
};
export type Leaflet = {
  map: (el: HTMLElement, o?: object) => LMap;
  tileLayer: (url: string, o?: object) => LLayer;
  polygon: (c: [number, number][], o?: object) => LLayer;
  polyline: (c: [number, number][], o?: object) => LLayer;
  circle: (c: [number, number], o: { radius: number } & object) => LLayer;
  circleMarker: (c: [number, number], o?: object) => LLayer;
  marker: (c: [number, number], o?: object) => LLayer;
  layerGroup: () => LLayer;
  divIcon: (o: object) => unknown;
  latLngBounds: (c: [number, number][]) => unknown;
};

const LEAFLET = "/vendor/leaflet-1.9.4";
let loading: Promise<Leaflet> | null = null;
export function loadLeaflet(): Promise<Leaflet> {
  const w = window as unknown as { L?: Leaflet };
  if (w.L) return Promise.resolve(w.L);
  loading ??= new Promise((resolve, reject) => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = `${LEAFLET}/leaflet.css`; document.head.appendChild(css);
    const js = document.createElement("script"); js.src = `${LEAFLET}/leaflet.js`; js.async = true;
    js.onload = () => (w.L ? resolve(w.L) : reject(new Error("Map failed to load")));
    js.onerror = () => { loading = null; reject(new Error("Map failed to load")); };
    document.head.appendChild(js);
  });
  return loading;
}

export const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';
