/** A JSON response as data (status + body), so the domain code is testable without HTTP. */
export type JsonResult<T = unknown> = { status: number; body: T };

export const ok = <T>(body: T): JsonResult<T> => ({ status: 200, body });

/**
 * Laravel's 404 for a URL no route matches (e.g. a non-numeric id on a `whereNumber` route):
 * `{"message": "The route barangays/abc/profile could not be found."}`. `laravelPath` is the path as
 * Laravel saw it (without the `/api` prefix the Next.js routes add).
 */
export function routeNotFound(laravelPath: string): JsonResult<{ message: string }> {
  return { status: 404, body: { message: `The route ${laravelPath.replace(/^\/+|\/+$/g, "")} could not be found.` } };
}

/** Laravel's 404 for findOrFail(): `No query results for model [App\Models\X] id`. */
export function modelNotFound(model: string, id: number | string): JsonResult<{ message: string }> {
  return { status: 404, body: { message: `No query results for model [App\\Models\\${model}] ${id}` } };
}

/** The Laravel path of a Next.js `/api/...` request URL (web.php routes got the `/api` prefix). */
export function laravelPathOf(url: string): string {
  return new URL(url).pathname.replace(/^\/api(?=\/)/, "");
}
