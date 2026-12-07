// The reads and writes of the report routes beyond the core services, through a Supabase client
// acting as the signed-in user (RLS: only admin and planner read and write reports).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EnvironmentalRestriction, ZoneUnit } from "@/lib/core/types";
import { unwrap } from "@/lib/admin/http";

/** A saved report row (sections: the section names, or {sections, snapshot} for reports generated here). */
export type ReportRow = {
  id: number;
  report_type: string;
  analysis_type: string | null;
  barangay: string | null;
  zone_unit_id: number | null;
  generated_by: string | null;
  status: string;
  sections: unknown;
  created_at: string | null;
};

export type NewReport = Omit<ReportRow, "id" | "created_at"> & { created_at: string; updated_at: string };

export interface ReportsData {
  /** The barangay with this exact name (Laravel's ZoneUnit::where('unit_name', …)->first()). */
  zoneByName(name: string): Promise<ZoneUnit | null>;
  /** The zone's environmental restrictions (belongsToMany through zone_restrictions). */
  zoneRestrictions(zoneUnitId: number): Promise<EnvironmentalRestriction[]>;
  /** Saves a report and returns its id. */
  insertReport(report: NewReport): Promise<number>;
  /** Every report, newest first (without the sections). */
  reports(): Promise<Omit<ReportRow, "sections">[]>;
  report(id: number): Promise<ReportRow | null>;
  /** Display names (never emails) of the given profiles. */
  profileNames(ids: string[]): Promise<Map<string, string>>;
}

export function createSupabaseReportsData(supabase: SupabaseClient): ReportsData {
  return {
    async zoneByName(name) {
      return unwrap(await supabase.from("zone_units").select("*").eq("unit_name", name).order("zone_unit_id").limit(1).maybeSingle()) as ZoneUnit | null;
    },

    async zoneRestrictions(zoneUnitId) {
      const links = unwrap(await supabase.from("zone_restrictions").select("restriction_id").eq("zone_unit_id", zoneUnitId).order("id")) as { restriction_id: number }[];
      if (links.length === 0) {
        return [];
      }
      const ids = links.map((l) => l.restriction_id);
      const rows = unwrap(await supabase.from("environmental_restrictions").select("*").in("restriction_id", ids)) as EnvironmentalRestriction[];
      const byId = new Map(rows.map((r) => [Number(r.restriction_id), r]));
      return ids.map((id) => byId.get(Number(id))).filter((r): r is EnvironmentalRestriction => r !== undefined);
    },

    async insertReport(report) {
      const row = unwrap(await supabase.from("reports").insert(report).select("id").single()) as { id: number };
      return Number(row.id);
    },

    async reports() {
      return unwrap(
        await supabase
          .from("reports")
          .select("id, report_type, analysis_type, barangay, zone_unit_id, generated_by, status, created_at")
          .order("created_at", { ascending: false })
          .order("id", { ascending: false }),
      ) as Omit<ReportRow, "sections">[];
    },

    async report(id) {
      return unwrap(
        await supabase
          .from("reports")
          .select("id, report_type, analysis_type, barangay, zone_unit_id, generated_by, status, sections, created_at")
          .eq("id", id)
          .maybeSingle(),
      ) as ReportRow | null;
    },

    async profileNames(ids) {
      if (ids.length === 0) {
        return new Map();
      }
      // RLS hides other profiles from planners; profile_names() gives staff the names only
      const rows = (unwrap(await supabase.rpc("profile_names", { ids })) ?? []) as { id: string; full_name: string }[];
      return new Map(rows.map((r) => [r.id, r.full_name]));
    },
  };
}
