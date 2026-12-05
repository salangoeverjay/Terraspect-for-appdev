"use client";

import * as maplibregl from "maplibre-gl";
import type { MapLayerMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { SUITABILITY_CLASSES } from "@/lib/suitability";

export type MapBarangay = { mapName: string; name: string; percent: number; level: string; color: string; rank: number };

const BASEMAP = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const PANABO_CENTER: [number, number] = [125.64, 7.33];

/** Barangay choropleth: each polygon is coloured by its suitability class for the chosen land use. */
export function SuitabilityMap({ barangays, landUseLabel }: { barangays: MapBarangay[]; landUseLabel: string }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selectedName, setSelectedName] = useState<string | null>(null);

  const byName = useMemo(() => new Map(barangays.map((b) => [b.mapName, b])), [barangays]);
  const selected = selectedName ? (byName.get(selectedName) ?? null) : null;

  // Create the map and the barangay layers once.
  useEffect(() => {
    if (!container.current) {
      return;
    }
    // The worker is copied into public/ by scripts/copy-maplibre-worker.mjs.
    maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
    const instance = new maplibregl.Map({
      container: container.current,
      style: BASEMAP,
      center: PANABO_CENTER,
      zoom: 10.6,
      attributionControl: { compact: true },
    });
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.current = instance;

    instance.on("load", async () => {
      try {
        const response = await fetch("/panabo_barangays.geojson");
        const geojson = await response.json();
        instance.addSource("barangays", { type: "geojson", data: geojson, promoteId: "name" });
        instance.addLayer({
          id: "barangay-fill",
          type: "fill",
          source: "barangays",
          paint: { "fill-color": ["coalesce", ["feature-state", "color"], "#d1d5db"], "fill-opacity": 0.72 },
        });
        instance.addLayer({
          id: "barangay-line",
          type: "line",
          source: "barangays",
          paint: { "line-color": "#ffffff", "line-width": ["case", ["boolean", ["feature-state", "selected"], false], 3, 1] },
        });
        setReady(true);
      } catch {
        setFailed(true);
      }
    });

    instance.on("click", "barangay-fill", (event: MapLayerMouseEvent) => {
      setSelectedName((event.features?.[0]?.properties?.name as string | undefined) ?? null);
    });
    instance.on("mouseenter", "barangay-fill", () => (instance.getCanvas().style.cursor = "pointer"));
    instance.on("mouseleave", "barangay-fill", () => (instance.getCanvas().style.cursor = ""));

    return () => {
      map.current = null;
      instance.remove();
    };
  }, []);

  // Recolour whenever the results change, and outline the selected barangay.
  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) {
      return;
    }
    instance.removeFeatureState({ source: "barangays" });
    for (const b of barangays) {
      instance.setFeatureState({ source: "barangays", id: b.mapName }, { color: b.color, selected: b.mapName === selectedName });
    }
  }, [ready, barangays, selectedName]);

  return (
    <div className="relative h-[70vh] min-h-[420px] overflow-hidden rounded-xl border border-line">
      <div ref={container} className="h-full w-full" aria-label={`Map of ${landUseLabel} suitability by barangay`} />
      {failed && (
        <p className="absolute inset-x-4 top-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">The barangay boundaries could not be loaded.</p>
      )}
      <div className="absolute bottom-3 left-3 rounded-lg bg-white/95 p-3 text-xs shadow">
        <p className="mb-1.5 font-semibold">{landUseLabel} suitability</p>
        {SUITABILITY_CLASSES.map((c) => (
          <p key={c.level} className="flex items-center gap-2 py-0.5">
            <span className="h-3 w-3 rounded-sm" style={{ background: c.color }} aria-hidden />
            {c.level}
          </p>
        ))}
        <p className="flex items-center gap-2 py-0.5">
          <span className="h-3 w-3 rounded-sm bg-gray-300" aria-hidden />
          Not assessed
        </p>
      </div>
      {selectedName && (
        <div className="absolute right-3 top-14 w-60 rounded-lg bg-white p-4 text-sm shadow-lg">
          <button type="button" onClick={() => setSelectedName(null)} className="absolute right-2 top-1.5 text-lg text-muted" aria-label="Close">
            ×
          </button>
          {selected ? (
            <>
              <p className="text-xs text-muted">Rank {selected.rank}</p>
              <p className="font-semibold">{selected.name}</p>
              <p className="mt-2 text-2xl font-semibold">{selected.percent.toFixed(1)}%</p>
              <p className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: selected.color }} aria-hidden />
                {selected.level}
              </p>
            </>
          ) : (
            <>
              <p className="font-semibold">{selectedName}</p>
              <p className="mt-1 text-muted">Not assessed for {landUseLabel.toLowerCase()} use.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
