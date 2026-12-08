import "server-only";
import { NextResponse } from "next/server";
import { createSupabaseCoreData } from "@/lib/core/supabase-data";
import { requireRole, type RoleContext } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";
import type { ApiResult, SuitabilityContext } from "./controller";
import { createSupabaseSuitabilityStore } from "./store";

/** Laravel's `role:admin,planner` middleware on the staff routes. */
export const STAFF_ROLES = ["admin", "planner"] as const;

function contextFor(supabase: RoleContext["supabase"], userId: string | null = null): SuitabilityContext {
  return { core: createSupabaseCoreData(supabase), store: createSupabaseSuitabilityStore(supabase), userId };
}

function respond(result: ApiResult): NextResponse {
  return NextResponse.json(result.body, { status: result.status });
}

/** Laravel's response to an unexpected exception outside debug mode. */
function serverError(error: unknown): NextResponse {
  console.error(error);

  return NextResponse.json({ message: "Server Error" }, { status: 500 });
}

/** Runs a public handler with the visitor's Supabase client (anon key + cookies; RLS decides). */
export async function publicRoute(handler: (ctx: SuitabilityContext) => Promise<ApiResult>): Promise<NextResponse> {
  try {
    return respond(await handler(contextFor(await createClient())));
  } catch (error) {
    return serverError(error);
  }
}

/** Runs a staff handler: 401/403 from requireRole, else the handler with a client acting as the user. */
export async function staffRoute(handler: (ctx: SuitabilityContext) => Promise<ApiResult>): Promise<NextResponse> {
  const auth = await requireRole([...STAFF_ROLES]);
  if (auth instanceof Response) {
    return auth;
  }

  try {
    return respond(await handler(contextFor(auth.supabase, auth.user.id)));
  } catch (error) {
    return serverError(error);
  }
}
