import { NextResponse } from "next/server";
import { getSessionInfo } from "@/lib/server/auth";

/** GET /api/me: the signed-in user and role, or { user: null, role: "public" } (replaces Laravel's /api/lgu/me). */
export async function GET() {
  return NextResponse.json(await getSessionInfo(), { headers: { "Cache-Control": "no-store" } });
}
