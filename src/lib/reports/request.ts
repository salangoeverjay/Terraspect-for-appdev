// GenerateReportRequest: the report types, land uses and sections, and the request rules.
import { validate, type Rules, type ValidationResult } from "@/lib/admin/validation";

export const REPORT_TYPES = [
  "Suitability Summary",
  "Environmental Clearance",
  "Zone Compliance Check",
  "Reforestation Plan",
  "Comparative Analysis",
  "Hazard Assessment",
] as const;

export const REPORT_LAND_USES = ["commercial", "residential", "industrial", "agricultural", "reforestation"] as const;

export const REPORT_SECTIONS = ["Executive Summary", "MCDA Scores", "Zone Compliance", "Environmental Flags", "Hazard Data", "Recommendations"] as const;

export type ReportRequest = {
  type: string;
  barangay?: string;
  land_use?: string | null;
  sections?: unknown;
};

/**
 * The FormRequest's rules: the barangay is excluded for a Comparative Analysis and otherwise must
 * be one of the 40 barangay names (`exists` checked with `barangayExists`).
 */
export async function validateReportRequest(input: unknown, barangayExists: (name: string) => Promise<boolean>): Promise<ValidationResult<ReportRequest>> {
  const body = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
  const rules: Rules = { type: ["required", { in: REPORT_TYPES }] };

  // exclude_if:type,Comparative Analysis
  if (body.type !== "Comparative Analysis") {
    rules.barangay = ["required", "string", { rule: "exists", passes: (value) => typeof value === "string" && barangayExists(value) }];
  }
  rules.land_use = ["nullable", { in: REPORT_LAND_USES }];
  rules.sections = ["nullable", "array"];
  if (typeof body.sections === "object" && body.sections !== null) {
    for (const key of Object.keys(body.sections)) {
      rules[`sections.${key}`] = [{ in: REPORT_SECTIONS }];
    }
  }

  return validate<ReportRequest>(input, rules, { "barangay.exists": "Choose one of the 40 barangays of Panabo City." });
}
