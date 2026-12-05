import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { LandUse } from "@/lib/land-uses";
import { scoreBarangay, type SuitabilityResult } from "@/lib/suitability";

export type Barangay = {
  id: number;
  name: string;
  map_name: string;
  unit_type: string;
  area_ha: number;
  population_2020: number;
  density_per_km2: number;
  settlement_tier: string | null;
};

export type RankedBarangay = SuitabilityResult & {
  rank: number;
  barangay: Barangay;
  usableAreaHa: number;
  usableShare: number;
};

export type Profile = { id: string; full_name: string; role: "admin" | "planner" | "viewer"; email?: string };

/** Signed-in user and profile, or null when signed out. */
export async function getCurrentUser(): Promise<{ id: string; email: string; profile: Profile | null } | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return null;
  }
  const { data: profile } = await supabase.from("profiles").select("id, full_name, role").eq("id", user.id).maybeSingle();

  return { id: user.id, email: user.email ?? "", profile: profile as Profile | null };
}

export async function getBarangays(): Promise<Barangay[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("barangays").select("*").order("name");
  if (error) {
    throw new Error(error.message);
  }
  return data as Barangay[];
}

/** Ranks every assessed barangay for a land use with the current AHP weights. */
export async function getRanking(landUse: LandUse): Promise<RankedBarangay[]> {
  const supabase = await createClient();
  const [assessments, weights, scores] = await Promise.all([
    supabase
      .from("land_assessments")
      .select("barangay_id, excluded, usable_share, usable_area_ha, barangays(*)")
      .eq("land_use", landUse),
    supabase.from("criterion_weights").select("criterion_id, weight, criteria(name)").eq("land_use", landUse).order("criterion_id"),
    supabase.from("criterion_scores").select("barangay_id, criterion_id, score").eq("land_use", landUse),
  ]);
  const error = assessments.error ?? weights.error ?? scores.error;
  if (error) {
    throw new Error(error.message);
  }

  const scoreLookup = new Map<string, number>();
  for (const row of scores.data ?? []) {
    scoreLookup.set(`${row.barangay_id}:${row.criterion_id}`, Number(row.score));
  }

  const ranked = (assessments.data ?? []).map((a) => {
    const criteria = (weights.data ?? []).map((w) => ({
      criterionId: w.criterion_id,
      name: (w.criteria as unknown as { name: string }).name,
      weight: Number(w.weight),
      score: scoreLookup.get(`${a.barangay_id}:${w.criterion_id}`) ?? 0,
    }));
    return {
      ...scoreBarangay(criteria, a.excluded),
      rank: 0,
      barangay: a.barangays as unknown as Barangay,
      usableAreaHa: Number(a.usable_area_ha),
      usableShare: Number(a.usable_share),
    };
  });

  return ranked
    .sort((x, y) => y.score - x.score || x.barangay.name.localeCompare(y.barangay.name))
    .map((row, index) => ({ ...row, rank: index + 1 }));
}
