"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap } from "leaflet";

type Coordinates = { venueLat: number | null; venueLng: number | null };
export function VenueMap({ venueLat, venueLng, onChange }: Coordinates & { onChange?: (value: Coordinates) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);
  const [layer, setLayer] = useState<{ map: LeafletMap; L: typeof import("leaflet") }>();
  useEffect(() => {
    let active = true;
    let map: LeafletMap | undefined;
    void import("leaflet").then(module => {
      if (!container.current || !active) return;
      const L = module.default ?? module;
      map = L.map(container.current, { scrollWheelZoom: false }).setView([12.5, 122], 5);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, referrerPolicy: "strict-origin-when-cross-origin",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).addTo(map).on("tileerror", () => setError(true)).on("tileload", () => setError(false));
      if (onChange) map.on("click", ({ latlng }) => {
        const { lat, lng } = latlng.wrap();
        onChange({ venueLat: Number(lat.toFixed(6)), venueLng: Number(lng.toFixed(6)) });
      });
      setLayer({ L, map });
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; map?.remove(); };
  }, [onChange]);

  useEffect(() => {
    if (!layer || venueLat === null || venueLng === null) return;
    const point = layer.L.latLng(venueLat, venueLng);
    const marker = layer.L.circleMarker(point, {
      radius: 9, color: "#fff", weight: 3, fillColor: "var(--map-marker)", fillOpacity: 1
    }).addTo(layer.map);
    layer.map.setView(point, Math.max(15, layer.map.getZoom()));
    return () => { marker.remove(); };
  }, [layer, venueLat, venueLng]);

  return <>
    <div className="nearby-map" role="region" aria-label="Event venue map" ref={container} />
    {onChange && <button type="button" className="secondary" disabled={!layer} onClick={() => {
      if (!layer) return;
      const { lat, lng } = layer.map.getCenter().wrap();
      onChange({ venueLat: Number(lat.toFixed(6)), venueLng: Number(lng.toFixed(6)) });
    }}>Use map center</button>}
    {error && <p className="muted">Map tiles are unavailable.</p>}
    {venueLat !== null && venueLng !== null && <p className="muted" role="status">Venue coordinates · {venueLat}, {venueLng}</p>}
  </>;
}
