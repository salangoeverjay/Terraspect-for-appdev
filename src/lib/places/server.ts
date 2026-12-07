import "server-only";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createPlacesSource, type PlacesSource } from "./data";
import type { JsonResult } from "./result";

/** The places reads through the server Supabase client (anon key + the visitor's cookies; RLS decides). */
export async function placesSource(): Promise<PlacesSource> {
  return createPlacesSource(await createClient());
}

/** A JsonResult as a route response. */
export function respond(result: JsonResult): NextResponse {
  return NextResponse.json(result.body, { status: result.status });
}

/**
 * Runs a route body; an unexpected error becomes Laravel's production 500 (`{"message":"Server Error"}`)
 * after being logged, instead of Next.js's HTML error page.
 */
export async function handle(run: () => Promise<JsonResult | NextResponse>): Promise<NextResponse> {
  try {
    const result = await run();

    return result instanceof NextResponse ? result : respond(result);
  } catch (error) {
    console.error(error);

    return NextResponse.json({ message: "Server Error" }, { status: 500 });
  }
}
