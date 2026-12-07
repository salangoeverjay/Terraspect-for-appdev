import * as maplibregl from "maplibre-gl";

/**
 * MapLibre for every TerraSpec map. The worker is served from public/ (copied there by
 * scripts/copy-maplibre-worker.mjs) because bundlers move maplibre-gl.mjs into hashed chunks,
 * so the worker URL is set once here, before any map is created.
 */
if (typeof window !== "undefined") {
  maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");
}

export { maplibregl };
