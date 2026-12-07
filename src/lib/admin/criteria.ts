// Admin > AHP Weights (AdminController::criteria, updateAllCriteria).
import type { SupabaseClient } from "@supabase/supabase-js";
import { ANALYSIS_TYPES } from "@/lib/core/types";
import { decimalString, toFloat, type Numeric } from "@/lib/core/php";
import { nowTimestamp, unwrap } from "./http";
import { isPhpInteger, validate, validationErrorResponse, type Rules, type ValidationErrors } from "./validation";

const WEIGHT_COLUMNS = ["default_weight", ...ANALYSIS_TYPES.map((t) => `${t}_weight`)];

/** A criteria row as Laravel returns it: pgsql numeric(5,4) columns as strings ("0.1500"). */
function serializeCriterion(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = WEIGHT_COLUMNS.includes(key) && value !== null ? decimalString(value as Numeric, 4) : value;
  }
  return out;
}

/** GET /api/admin/criteria: the seven criteria and every land use's weight. */
export async function listCriteria(supabase: SupabaseClient): Promise<Response> {
  const rows = unwrap(await supabase.from("suitability_criteria").select("*").order("criteria_id")) as Record<string, unknown>[];
  return Response.json(rows.map(serializeCriterion));
}

/** The request rows by key (a JSON array, or an object whose keys Laravel's `*` also matches). */
function rowEntries(input: unknown): [string, unknown][] {
  return typeof input === "object" && input !== null ? Object.entries(input) : [];
}

/** PHP sprintf('%.3f'). */
function threeDecimals(value: number): string {
  return value.toFixed(3);
}

/**
 * PUT /api/admin/criteria: all weights change together or not at all. AHP-WLC needs every
 * criterion listed once and each land use's weights to sum to 1.
 */
export async function updateAllCriteria(supabase: SupabaseClient, input: unknown): Promise<Response> {
  const current = unwrap(await supabase.from("suitability_criteria").select("criteria_id, criteria_name, default_weight").order("criteria_id")) as {
    criteria_id: number;
    criteria_name: string;
    default_weight: Numeric;
  }[];
  const knownIds = new Set(current.map((c) => String(c.criteria_id)));

  const entries = rowEntries(input);
  const rules: Rules = {};
  // Laravel expands each wildcard rule over every row before the next rule
  for (const field of ["criteria_id", ...ANALYSIS_TYPES.map((t) => `${t}_weight`)]) {
    for (const [key] of entries) {
      rules[`${key}.${field}`] =
        field === "criteria_id"
          ? ["required", "integer", { rule: "exists", passes: (v) => isPhpInteger(v) && knownIds.has(String(Number(v))) }]
          : ["required", "numeric", { min: 0 }, { max: 1 }];
    }
  }
  const result = await validate(input, rules);
  if (!result.ok) {
    return validationErrorResponse(result.errors);
  }

  const rows = entries.map(([, row]) => row as Record<string, unknown>);
  const ids = rows.map((r) => String(Number(r.criteria_id)));
  if (new Set(ids).size !== ids.length || ids.length !== current.length) {
    return validationErrorResponse({ criteria: ["Send the weights of every criterion exactly once."] });
  }

  const errors: ValidationErrors = {};
  for (const type of ANALYSIS_TYPES) {
    const sum = rows.reduce((total, r) => total + toFloat(r[`${type}_weight`]), 0);
    if (Math.abs(sum - 1) > 0.001) {
      errors[`${type}_weight`] = [`The ${type} weights must add up to 1 (they add up to ${threeDecimals(sum)}).`];
    }
  }
  if (Object.keys(errors).length > 0) {
    return validationErrorResponse(errors);
  }

  // One upsert statement, so the weights change together (Laravel used a transaction). The name and
  // default weight are sent back unchanged because an insert row needs every NOT NULL column.
  const byId = new Map(current.map((c) => [String(c.criteria_id), c]));
  const updatedAt = nowTimestamp();
  unwrap(
    await supabase.from("suitability_criteria").upsert(
      rows.map((r) => {
        const existing = byId.get(String(Number(r.criteria_id)))!;
        return {
          criteria_id: existing.criteria_id,
          criteria_name: existing.criteria_name,
          default_weight: existing.default_weight,
          ...Object.fromEntries(ANALYSIS_TYPES.map((t) => [`${t}_weight`, r[`${t}_weight`]])),
          updated_at: updatedAt,
        };
      }),
      { onConflict: "criteria_id" },
    ),
  );

  return Response.json({ message: "All criteria weights saved." });
}
