// Copies MapLibre's web worker into public/ so the browser can load it from a fixed URL.
// Bundlers move maplibre-gl.mjs into hashed chunks, so the worker can't be found next to it.
// Runs before `next dev` and `next build` (see package.json).
import { copyFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const distDir = path.dirname(require.resolve("maplibre-gl/package.json"));
const source = path.join(distDir, "dist", "maplibre-gl-worker.mjs");
const target = path.join(process.cwd(), "public", "maplibre-gl-worker.mjs");

copyFileSync(source, target);
console.log(`Copied MapLibre worker to ${path.relative(process.cwd(), target)}`);
