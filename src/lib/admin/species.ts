// Admin > Species: mangrove species (true mangroves and associates) recommended by tidal zone
// (AdminController::species, storeSpecies, updateSpecies, deleteSpecies).
import type { SupabaseClient } from "@supabase/supabase-js";
import { MANGROVE_CATEGORIES, MANGROVE_TIDAL_ZONES } from "@/lib/core/mangrove";
import { modelNotFound, nowTimestamp, unwrap } from "./http";
import { createdModel } from "./restrictions";
import { validate, validationErrorResponse } from "./validation";

async function findSpecies(supabase: SupabaseClient, id: number): Promise<Record<string, unknown> | null> {
  return unwrap(await supabase.from("mangrove_species").select("*").eq("id", id).maybeSingle()) as Record<string, unknown> | null;
}

/** The species rules; the scientific name is unique, ignoring the species being edited. */
async function validateSpecies(supabase: SupabaseClient, input: unknown, ignoreId: number | null) {
  return validate(input, {
    local_name: ["required", "string", { max: 100 }],
    scientific_name: [
      "required",
      "string",
      { max: 150 },
      {
        rule: "unique",
        passes: async (value) => {
          let query = supabase.from("mangrove_species").select("id", { count: "exact", head: true }).eq("scientific_name", String(value));
          if (ignoreId !== null) {
            query = query.neq("id", ignoreId);
          }
          const { count, error } = await query;
          if (error) {
            throw new Error(error.message);
          }
          return (count ?? 0) === 0;
        },
      },
    ],
    family: ["required", "string", { max: 100 }],
    category: ["required", { in: Object.keys(MANGROVE_CATEGORIES) }],
    iucn_status: ["required", "string", { max: 50 }],
    habit: ["required", "string", { max: 50 }],
    tidal_zone: ["required", { in: Object.keys(MANGROVE_TIDAL_ZONES) }],
    zone_note: ["nullable", "string"],
    source: ["required", "string", { max: 255 }],
  });
}

/** GET /api/admin/species: in list order. */
export async function listSpecies(supabase: SupabaseClient): Promise<Response> {
  return Response.json(unwrap(await supabase.from("mangrove_species").select("*").order("list_order")));
}

/** POST /api/admin/species: added at the end of the list. */
export async function storeSpecies(supabase: SupabaseClient, input: unknown): Promise<Response> {
  const result = await validateSpecies(supabase, input, null);
  if (!result.ok) {
    return validationErrorResponse(result.errors);
  }
  const last = unwrap(await supabase.from("mangrove_species").select("list_order").order("list_order", { ascending: false }).limit(1).maybeSingle()) as {
    list_order: number;
  } | null;
  const data = { ...result.data, list_order: Number(last?.list_order ?? 0) + 1 };
  const now = nowTimestamp();
  const row = unwrap(
    await supabase
      .from("mangrove_species")
      .insert({ ...data, created_at: now, updated_at: now })
      .select("*")
      .single(),
  ) as Record<string, unknown>;
  return Response.json({ message: "Species added.", data: createdModel(data, row, "id") }, { status: 201 });
}

/** PUT /api/admin/species/{id}. */
export async function updateSpecies(supabase: SupabaseClient, id: number, input: unknown): Promise<Response> {
  if (!(await findSpecies(supabase, id))) {
    return modelNotFound("MangroveSpecies", id);
  }
  const result = await validateSpecies(supabase, input, id);
  if (!result.ok) {
    return validationErrorResponse(result.errors);
  }
  const row = unwrap(
    await supabase
      .from("mangrove_species")
      .update({ ...result.data, updated_at: nowTimestamp() })
      .eq("id", id)
      .select("*")
      .maybeSingle(),
  ) as Record<string, unknown> | null;
  if (!row) {
    return modelNotFound("MangroveSpecies", id);
  }
  return Response.json({ message: "Species updated.", data: row });
}

/** DELETE /api/admin/species/{id}. */
export async function deleteSpecies(supabase: SupabaseClient, id: number): Promise<Response> {
  if (!(await findSpecies(supabase, id))) {
    return modelNotFound("MangroveSpecies", id);
  }
  unwrap(await supabase.from("mangrove_species").delete().eq("id", id));
  return Response.json({ message: "Species deleted." });
}
