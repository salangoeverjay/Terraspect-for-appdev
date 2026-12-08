// Laravel's JSON answers for the admin and report routes: 404s, server errors and the request body.
import { cleanInput } from "./validation";

/** The Laravel model names in "No query results for model [App\Models\X] id". */
export type LaravelModel = "ZoneUnit" | "EnvironmentalRestriction" | "MangroveSpecies" | "User" | "Report";

/** findOrFail()'s 404: {"message": "No query results for model [App\\Models\\ZoneUnit] 99"}. */
export function modelNotFound(model: LaravelModel, id: number | string): Response {
  return Response.json({ message: `No query results for model [App\\Models\\${model}] ${id}` }, { status: 404 });
}

/** A path that matches no route (e.g. a non-numeric id where Laravel has whereNumber('id')). */
export function routeNotFound(request: Request): Response {
  const path = new URL(request.url).pathname.replace(/^\/+/, "");
  return Response.json({ message: `The route ${path} could not be found.` }, { status: 404 });
}

/** Laravel's production answer to an unexpected error. */
export function serverError(): Response {
  return Response.json({ message: "Server Error" }, { status: 500 });
}

/** Runs a route's work, turning an unexpected error (e.g. a database failure) into a 500. */
export async function respond(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    console.error(error);
    return serverError();
  }
}

/** The JSON body, trimmed and with empty strings as null like Laravel's middleware; {} when absent or invalid. */
export async function readInput(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.trim() === "") {
    return {};
  }
  try {
    return cleanInput(JSON.parse(text));
  } catch {
    return {};
  }
}

/** A route id that Laravel's whereNumber('id') accepts, as an integer; null when the route would not match. */
export function numericRouteId(id: string): number | null {
  if (!/^[0-9]+$/.test(id)) {
    return null;
  }
  const value = Number(id);
  return Number.isSafeInteger(value) ? value : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** User ids are Supabase Auth UUIDs (Laravel had integers). */
export function isUuid(id: string): boolean {
  return UUID.test(id);
}

/** Throws a database error so respond() answers 500; returns the data otherwise. */
export function unwrap<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) {
    throw new Error(result.error.message);
  }
  return result.data;
}

/** The timestamp Laravel writes into created_at / updated_at. */
export function nowTimestamp(): string {
  return new Date().toISOString();
}
