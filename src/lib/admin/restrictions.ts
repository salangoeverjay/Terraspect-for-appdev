// Admin > Restrictions (AdminController::restrictions, storeRestriction, updateRestriction, deleteRestriction).
import type { SupabaseClient } from "@supabase/supabase-js";
import { modelNotFound, nowTimestamp, unwrap } from "./http";
import { validate, validationErrorResponse, type Rules } from "./validation";

const RULES: Rules = {
  restriction_name: ["required", "string", { max: 100 }],
  restriction_type: ["required", "string", { max: 50 }],
  description: ["nullable", "string"],
};

/**
 * What Eloquent's create() serialises: the validated attributes, then updated_at, created_at and the
 * new primary key (the other columns are not loaded back).
 */
export function createdModel(data: Record<string, unknown>, row: Record<string, unknown>, primaryKey: string): Record<string, unknown> {
  return { ...data, updated_at: row.updated_at, created_at: row.created_at, [primaryKey]: row[primaryKey] };
}

async function findRestriction(supabase: SupabaseClient, id: number): Promise<Record<string, unknown> | null> {
  return unwrap(await supabase.from("environmental_restrictions").select("*").eq("restriction_id", id).maybeSingle()) as Record<string, unknown> | null;
}

/** GET /api/admin/restrictions. */
export async function listRestrictions(supabase: SupabaseClient): Promise<Response> {
  return Response.json(unwrap(await supabase.from("environmental_restrictions").select("*").order("restriction_id")));
}

/** POST /api/admin/restrictions. */
export async function storeRestriction(supabase: SupabaseClient, input: unknown): Promise<Response> {
  const result = await validate(input, RULES);
  if (!result.ok) {
    return validationErrorResponse(result.errors);
  }
  const now = nowTimestamp();
  const row = unwrap(
    await supabase
      .from("environmental_restrictions")
      .insert({ ...result.data, created_at: now, updated_at: now })
      .select("*")
      .single(),
  ) as Record<string, unknown>;
  return Response.json({ message: "Restriction added.", data: createdModel(result.data, row, "restriction_id") }, { status: 201 });
}

/** PUT /api/admin/restrictions/{id}. */
export async function updateRestriction(supabase: SupabaseClient, id: number, input: unknown): Promise<Response> {
  if (!(await findRestriction(supabase, id))) {
    return modelNotFound("EnvironmentalRestriction", id);
  }
  const result = await validate(input, RULES);
  if (!result.ok) {
    return validationErrorResponse(result.errors);
  }
  const row = unwrap(
    await supabase
      .from("environmental_restrictions")
      .update({ ...result.data, updated_at: nowTimestamp() })
      .eq("restriction_id", id)
      .select("*")
      .maybeSingle(),
  ) as Record<string, unknown> | null;
  if (!row) {
    return modelNotFound("EnvironmentalRestriction", id);
  }
  return Response.json({ message: "Restriction updated.", data: row });
}

/** DELETE /api/admin/restrictions/{id}: also unlinks it from every barangay. */
export async function deleteRestriction(supabase: SupabaseClient, id: number): Promise<Response> {
  if (!(await findRestriction(supabase, id))) {
    return modelNotFound("EnvironmentalRestriction", id);
  }
  unwrap(await supabase.from("zone_restrictions").delete().eq("restriction_id", id));
  unwrap(await supabase.from("environmental_restrictions").delete().eq("restriction_id", id));
  return Response.json({ message: "Restriction deleted." });
}
