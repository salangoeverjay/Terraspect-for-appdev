import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Static files skip the proxy: Next assets, images, the MapLibre worker and the map data in /data
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|maplibre-gl-worker.mjs|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|geojson|json|kml)$).*)",
  ],
};
