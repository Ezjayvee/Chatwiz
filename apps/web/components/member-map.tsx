"use client";
import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, LayerGroup } from "leaflet";
import { displayDate } from "../lib/community";

export type Position = {
  memberId: string; handle: string; name: string; latitude: number; longitude: number;
  capturedAt: string; accuracy: number; expiresAt: string;
};
export default function MemberMap({ points, selected }: { points: Position[]; selected?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [layers, setLayers] = useState<{ map: LeafletMap; markers: LayerGroup; L: typeof import("leaflet") }>();
  const [error, setError] = useState(false);
  const initial = useRef(true);
  useEffect(() => {
    let active = true;
    let map: LeafletMap | undefined;
    void import("leaflet").then(module => {
      if (!active || !container.current) return;
      const L = module.default ?? module;
      map = L.map(container.current, { scrollWheelZoom: false, maxZoom: 19 }).setView([12.5, 122], 5);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, referrerPolicy: "strict-origin-when-cross-origin",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).addTo(map).on("tileerror", () => setError(true)).on("tileload", () => setError(false));
      setLayers({ L, map, markers: L.layerGroup().addTo(map) });
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; map?.remove(); };
  }, []);

  useEffect(() => {
    if (!layers) return;
    const { L, map, markers } = layers;
    markers.clearLayers();
    const bounds = L.latLngBounds([]);
    for (const point of points) {
      const location = L.latLng(point.latitude, point.longitude);
      bounds.extend(location);
      const label = document.createElement("span");
      label.textContent = point.name + " · " + displayDate(point.capturedAt) + " · ±" + Math.ceil(point.accuracy) + " m";
      L.circle(location, { radius: point.accuracy, color: "#165c4a", weight: 1, interactive: false }).addTo(markers);
      const marker = L.circleMarker(location, { radius: 8, color: "#fff", weight: 2, fillColor: "#165c4a", fillOpacity: 1 })
        .bindPopup(label).addTo(markers);
      if (selected === point.memberId) {
        map.setView(location, 15);
        marker.openPopup();
      }
    }
    if (!selected && initial.current && bounds.isValid()) {
      map.fitBounds(bounds, { maxZoom: 14, padding: [30, 30] });
      initial.current = false;
    }
  }, [layers, points, selected]);
  return <>
    <div ref={container} className="nearby-map" role="region" aria-label="Map of sharing members" />
    {error && <p role="status">Map imagery unavailable. Shared positions are listed below.</p>}
  </>;
}
