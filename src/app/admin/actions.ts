"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { LAND_USES, type LandUse } from "@/lib/land-uses";
import { createClient } from "@/lib/supabase/server";
import { weightsAreValid, weightTotal } from "@/lib/suitability";

export type WeightsFormState = { error?: string; success?: string };

/** Saves the seven AHP weights of one land use. RLS lets only admins write them. */
export async function saveWeights(landUse: LandUse, _prev: WeightsFormState, formData: FormData): Promise<WeightsFormState> {
  if (!LAND_USES.includes(landUse)) {
    return { error: "Unknown land use." };
  }
  const entries = [...formData.entries()]
    .filter(([key]) => key.startsWith("weight-"))
    .map(([key, value]) => ({ criterionId: Number(key.slice("weight-".length)), weight: Number(value) }));

  const weights = entries.map((e) => e.weight);
  if (!weightsAreValid(weights)) {
    return { error: `Each weight must be between 0 and 1 and they must add up to 1.00 (now ${weightTotal(weights).toFixed(2)}).` };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  for (const entry of entries) {
    const { data, error } = await supabase
      .from("criterion_weights")
      .update({ weight: entry.weight, updated_at: new Date().toISOString(), updated_by: user?.id })
      .eq("criterion_id", entry.criterionId)
      .eq("land_use", landUse)
      .select("criterion_id");
    if (error) {
      return { error: error.message };
    }
    if (!data?.length) {
      return { error: "Only admins can change weights." };
    }
  }

  revalidatePath("/", "layout");
  return { success: "Weights saved. The map and ranking now use them." };
}

/** Changes a user's role. The database trigger rejects this for anyone but an admin. */
export async function updateRole(userId: string, formData: FormData): Promise<void> {
  const role = String(formData.get("role") ?? "");
  if (!["admin", "planner", "viewer"].includes(role)) {
    redirect("/admin?error=role");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user?.id === userId && role !== "admin") {
    redirect("/admin?error=self");
  }

  const { data, error } = await supabase.from("profiles").update({ role }).eq("id", userId).select("id");
  revalidatePath("/admin");
  redirect(error || !data?.length ? "/admin?error=role" : "/admin?saved=role");
}
