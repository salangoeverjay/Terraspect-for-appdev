import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ReforestationHttpError, ReforestationService } from "./service";

/** Laravel's `whereNumber('id')`: a non-numeric id never reaches the controller (404). */
export function parseZoneId(raw: string): number | null {
  const id = /^\d+$/.test(raw) ? Number(raw) : NaN;

  return Number.isSafeInteger(id) ? id : null;
}

export function routeNotFound(path: string): NextResponse {
  return NextResponse.json({ message: `The route ${path} could not be found.` }, { status: 404 });
}

/**
 * Runs a handler with a per-request service; ReforestationHttpError becomes Laravel's `{"message"}` body,
 * and any other error is logged and becomes Laravel's production 500 (`{"message":"Server Error"}`)
 * instead of Next.js's HTML error page.
 */
export async function respond(run: (service: ReforestationService) => Promise<unknown>): Promise<NextResponse> {
  try {
    return NextResponse.json(await run(new ReforestationService(await createClient())));
  } catch (error) {
    if (error instanceof ReforestationHttpError) {
      return NextResponse.json({ message: error.message }, { status: error.status });
    }
    console.error(error);

    return NextResponse.json({ message: "Server Error" }, { status: 500 });
  }
}
