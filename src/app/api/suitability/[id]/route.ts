import type { NextRequest } from "next/server";
import { show } from "@/lib/suitability/controller";
import { publicRoute } from "@/lib/suitability/server";

/** GET /api/suitability/{id}: one stored analysis; a non-numeric id is a 404 like Laravel's whereNumber. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Laravel's $request->path() for the web route: the path without the /api prefix or leading slash
  const path = request.nextUrl.pathname.replace(/^\/api\//, "").replace(/\/+$/, "");

  return publicRoute((ctx) => show(ctx, id, path));
}
