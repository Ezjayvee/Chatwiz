"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { Map as LeafletMap, LayerGroup } from "leaflet";
import { displayDate } from "../lib/community";
import { clusterPoints } from "../lib/map-clusters";

export type Position = {
  memberId: string; handle: string; name: string; latitude: number; longitude: number;
  capturedAt: string; accuracy: number; expiresAt: string;
};
export default function MemberMap({ points, selected }: { points: Position[]; selected?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [layers, setLayers] = useState<{ map: LeafletMap; markers: LayerGroup; L: typeof import("leaflet") }>();
  const [error, setError] = useState(false);
  const initial = useRef(true);
  const previousSelection = useRef<string | undefined>(undefined);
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
    const position = (point: Position) => L.latLng(point.latitude, point.longitude);
    const focus = points.find(point => point.memberId === selected);
    const newSelection = focus && previousSelection.current !== selected;
    previousSelection.current = focus?.memberId;
    const bounds = L.latLngBounds(points.map(position));
    if (newSelection) map.setView(position(focus), 15, { animate: false });
    else if (initial.current && bounds.isValid()) {
      map.fitBounds(bounds, { maxZoom: 14, padding: [30, 30] });
    }
    initial.current = false;

    function draw(openSelected = false) {
      markers.clearLayers();
      const groups = clusterPoints(points, point => map.project(position(point)));
      for (const group of groups) {
        const active = group.find(point => point.memberId === selected);
        const point = active ?? group[0];
        const location = position(point);
        const clustered = group.length > 1;
        const popup = document.createElement("div");
        popup.className = "position-popup";
        for (const row of group) {
          const label = document.createElement("p");
          label.textContent = row.name + " · " + displayDate(row.capturedAt) + " · ±" + Math.ceil(row.accuracy) + " m";
          popup.append(label);
        }
        if (clustered && map.getZoom() < map.getMaxZoom()) {
          const zoom = document.createElement("button");
          zoom.textContent = "Zoom in";
          zoom.onclick = () => map.setView(location, Math.min(map.getMaxZoom(), map.getZoom() + 2));
          popup.append(zoom);
        }
        if (!clustered || active) {
          L.circle(location, { radius: point.accuracy, color: "var(--map-marker)", weight: 1, interactive: false }).addTo(markers);
        }
        const title = clustered ? group.length + " sharing members" : point.name;
        const icon = L.divIcon({
          className: "position-marker", iconSize: [44, 44], html: clustered ? String(group.length) : ""
        });
        const marker = L.marker(location, { icon, title, alt: title }).bindPopup(popup).addTo(markers);
        marker.getElement()?.setAttribute("aria-label", title);
        if (active && openSelected) marker.openPopup();
      }
    }
    const redraw = () => draw();
    map.on("zoomend", redraw);
    draw(!!newSelection);
    return () => { map.off("zoomend", redraw); };
  }, [layers, points, selected]);
  return <>
    <div ref={container} className="nearby-map" role="region" aria-label="Map of sharing members" />
    {error && <p role="status">Map imagery unavailable. Shared positions are listed below.</p>}
  </>;
}
