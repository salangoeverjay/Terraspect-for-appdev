/**
 * Helpers shared by the ported SuitabilityController and AhpController handlers: each handler takes the
 * request input and the data sources and returns the status and JSON body Laravel sends.
 */
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { SuitabilityScoreService, type ConstraintSummary } from "@/lib/core/suitability-score";
import { ANALYSIS_TYPES, type CoreDataSource } from "@/lib/core/types";
import type { SuitabilityStore } from "../store";
import { isInteger } from "../validation";

export type SuitabilityContext = {
  core: CoreDataSource;
  store: SuitabilityStore;
  /** The signed-in user's id, credited on stored analyses (Laravel's `$request->user()?->id`). */
  userId?: string | null;
  /** Clock for created_at/updated_at (tests pin it). */
  now?: () => Date;
};

export type ApiResult = { status: number; body: unknown };

export const ANALYSIS_TYPE_RULE = `in:${ANALYSIS_TYPES.join(",")}`;

export const ok = (body: unknown): ApiResult => ({ status: 200, body });

/** The scorer and study area for one request (the study area memoises its zones per instance). */
export function services(ctx: SuitabilityContext) {
  const studyArea = new ReforestationStudyArea(ctx.core);
  const scorer = new SuitabilityScoreService(ctx.core, studyArea);

  return { studyArea, scorer };
}

/** Which barangays a land use is assessed in: all of them, except reforestation (study area only). */
export async function studyAreaNote(studyArea: ReforestationStudyArea, analysisType: string) {
  return studyArea.appliesTo(analysisType) ? { barangays: await studyArea.names(), note: await studyArea.description() } : null;
}

export async function outsideStudyArea(studyArea: ReforestationStudyArea, unitName: string): Promise<ApiResult> {
  return { status: 422, body: { message: `${unitName} is outside the reforestation study area. ${await studyArea.description()}` } };
}

/** PHP json_encode writes an empty array as `[]`, not `{}`. */
export function phpObject<T>(record: Record<string, T>): Record<string, T> | [] {
  return Object.keys(record).length === 0 ? [] : record;
}

export function constraintJson(constraint: ConstraintSummary | null) {
  return constraint === null ? null : { ...constraint, reasons: phpObject(constraint.reasons) };
}

/**
 * The `exists:zone_units,zone_unit_id` rule. A value that is not an integer matches no zone (Laravel's
 * pgsql query would fail on it instead).
 */
export function zoneExists(ctx: SuitabilityContext) {
  return async (value: unknown) => isInteger(value) && Number(value) > 0 && (await ctx.store.findZone(Number(value))) !== null;
}

/** A timestamp the way Laravel's `datetime` cast serialises it: `2026-12-05T18:30:43.000000Z`. */
export function laravelDate(value: string | Date | null | undefined): string | null {
  if (value == null) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toISOString().replace(/\.(\d{3})Z$/, ".$1000Z");
}

/** Laravel's ModelNotFoundException response. */
export function notFound(model: string, id: unknown): ApiResult {
  return { status: 404, body: { message: `No query results for model [App\\Models\\${model}] ${String(id)}` } };
}

/**
 * Laravel's response when no route matches (a non-numeric `{id}` fails `whereNumber`). `path` is the
 * request path without the leading slash, as `$request->path()` gives it.
 */
export function routeNotFound(path: string): ApiResult {
  return { status: 404, body: { message: `The route ${path} could not be found.` } };
}

export function timestamp(ctx: SuitabilityContext): string {
  return (ctx.now?.() ?? new Date()).toISOString();
}

/** PHP float-to-string conversion for the short (1-2 decimal) numbers in messages. */
export const num = (value: number) => String(value);
