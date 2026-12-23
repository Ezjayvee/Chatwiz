"use client";
import "leaflet/dist/leaflet.css";

import { useEffect, useRef, useState } from "react";
import type { Circle, CircleMarker, Map as LeafletMap } from "leaflet";
import { coarsePoint, type GpsFix } from "../lib/location";

export default function NearbyMap({ fix, radiusKm }: { fix?: GpsFix; radiusKm: number }) {
  const container = useRef<HTMLDivElement>(null);
  const layers = useRef<{ map: LeafletMap; location: CircleMarker; accuracy: Circle; radius: Circle }>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const point = fix ? coarsePoint(fix) : undefined;
  const latCell = point?.latCell;
  const lonCell = point?.lonCell;

  useEffect(() => {
    let mounted = true;
    void import("leaflet").then(module => {
      if (!mounted || !container.current) return;
      const L = module.default ?? module;
      const map = L.map(container.current, { scrollWheelZoom: false, maxZoom: 19 });
      map.setView([12.5, 122], 5);
      const center: [number, number] = [0, 0];
      const radius = L.circle(center, { radius: 0, color: "#165c4a", fillOpacity: 0.08, interactive: false });
      const accuracy = L.circle(center, { radius: 0, color: "#1464bd", weight: 1, fillOpacity: 0.18, interactive: false });
      const location = L.circleMarker(center, { radius: 8, color: "white", weight: 3, fillColor: "#1464bd", fillOpacity: 1 })
        .bindTooltip("Your location");
      layers.current = { map, location, accuracy, radius };
      const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, referrerPolicy: "strict-origin-when-cross-origin",
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).addTo(map);
      tiles.on("tileerror", () => setError("Map imagery is temporarily unavailable. The Nearby feed still works."));
      tiles.on("tileload", () => setError(""));
      setReady(true);
    }).catch(() => {
      if (mounted) setError("The map could not be loaded. The Nearby feed still works.");
    });
    return () => {
      mounted = false;
      layers.current?.map.remove();
      layers.current = null;
    };
  }, []);

  useEffect(() => {
    const mapLayers = layers.current;
    if (!ready || !mapLayers) return;
    if (latCell === undefined || lonCell === undefined) {
      mapLayers.radius.remove();
      mapLayers.accuracy.remove();
      mapLayers.location.remove();
      mapLayers.map.setView([12.5, 122], 5);
      return;
    }
    mapLayers.radius.setLatLng([(latCell + 0.5) / 10, (lonCell + 0.5) / 10]).setRadius(radiusKm * 1000);
    mapLayers.radius.addTo(mapLayers.map);
    const bounds = mapLayers.radius.getLatLng().toBounds(radiusKm * 2000).extend([latCell / 10, lonCell / 10])
      .extend([(latCell + 1) / 10, (lonCell + 1) / 10]);
    mapLayers.map.fitBounds(bounds, { padding: [20, 20], maxZoom: 12 });
  }, [ready, latCell, lonCell, radiusKm]);

  useEffect(() => {
    if (!ready || !layers.current || !fix) return;
    const position: [number, number] = [fix.latitude, fix.longitude];
    layers.current.accuracy.setLatLng(position).setRadius(fix.accuracy).addTo(layers.current.map);
    layers.current.location.setLatLng(position).addTo(layers.current.map);
  }, [ready, fix]);

  return <section className="stack">
    <div className="nearby-map" ref={container} role="region" aria-label="Nearby map" />
    <p className="muted">{fix ? "Blue dot shows your device position. Green circle shows the approximate search area."
      : "Use + and − or pinch to zoom. Enable location to see your position on the map."}</p>
    {error && <p className="muted" role="status">{error}</p>}
  </section>;
}
