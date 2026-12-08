// The report's AI executive summary: GeminiChatService.generateNarrative() with the two pieces it
// uses, ChatPromptBuilder::narrativePrompt() and ChatResponseGrounder::narrative(). The chat
// (Task 6) has its own full prompt builder and grounder; reports only need these.
import { GeminiChatService, NARRATIVE_DISCLAIMER, type ChatGrounder, type ChatPrompts, type NarrativeContext } from "@/lib/core/gemini-chat";
import { GeminiClient, type GeminiGenerator } from "@/lib/core/gemini-client";
import { phpRound, phpTrim, toFloat } from "@/lib/core/php";
import { numberFormat, phpNumber } from "./format";

type Breakdown = Record<string, { score: number; weight: number; weighted: number }>;
type NarrativeZone = { unit_name: string; unit_type: string; total_area_ha: unknown; settlement_tier?: string | null; population_2020: unknown };
type NarrativeHazard = { has_flood?: boolean | null; has_landslide?: boolean | null };
type MangroveGroup = { label: string; species: { local_name: string; scientific_name: string }[] };

function reportsOnly(): never {
  throw new Error("Report narratives use only narrativePrompt() and narrative().");
}

/** ChatPromptBuilder::narrativePrompt(), for the report data the generator assembles. */
export class ReportNarrativePrompts implements ChatPrompts {
  systemPrompt(): string {
    return reportsOnly();
  }

  userPrompt(): string {
    return reportsOnly();
  }

  narrativePrompt(ctx: NarrativeContext): string {
    const type = (ctx.report_type as string | undefined) ?? "Suitability Summary";
    const zone = (ctx.zone as NarrativeZone | null | undefined) ?? null;
    const hazard = (ctx.hazard as NarrativeHazard | null | undefined) ?? null;

    const lines = [`Report Type: ${type}`];

    if (zone) {
      const tier = (zone.settlement_tier ?? "").replace(/_/g, " ");
      lines.push(`Zone: ${zone.unit_name}, ${zone.unit_type}, ${numberFormat(toFloat(zone.total_area_ha), 1)} ha, ${tier} tier, population ${zone.population_2020}`);
    }

    if (ctx.total_pct !== undefined && ctx.total_pct !== null) {
      lines.push(`Overall Score: ${phpNumber(ctx.total_pct)}% — ${ctx.suitability_level}`);
    }

    const breakdown = ctx.criteria_breakdown as Breakdown | undefined;
    if (breakdown && Object.keys(breakdown).length > 0) {
      // Collection::sortByDesc() is stable, like Array.prototype.sort
      const top = Object.entries(breakdown)
        .sort(([, a], [, b]) => b.weighted - a.weighted)
        .slice(0, 3);
      lines.push("Top Contributing Criteria:");
      for (const [name, v] of top) {
        lines.push(`  - ${name}: ${phpNumber(phpRound(v.score * 100))}% score, ${phpNumber(phpRound(v.weight * 100))}% weight`);
      }
    }

    // Only the hazards TerraSpec has verified data for (storm surge, drought and sea level rise are not loaded)
    if (hazard) {
      const flags = [hazard.has_flood ? "Flood" : null, hazard.has_landslide ? "Landslide" : null].filter((f): f is string => f !== null);
      lines.push(`Hazard Flags (flood and landslide data only): ${flags.length === 0 ? "None" : flags.join(", ")}`);
    }

    const restrictions = ctx.restrictions as unknown[] | undefined;
    lines.push(`Environmental Restrictions: ${Array.isArray(restrictions) ? restrictions.length : 0}`);

    const mangroveZones = (ctx.mangrove as { zones?: MangroveGroup[] } | undefined)?.zones;
    if (mangroveZones && mangroveZones.length > 0) {
      for (const group of mangroveZones) {
        lines.push(`Mangrove species, ${group.label}: ${group.species.map((s) => `${s.local_name} (${s.scientific_name})`).join(", ")}`);
      }
      lines.push("Site tidal zones are not yet surveyed; do not assign species to specific sites.");
    }

    const rankings = ctx.rankings as { unit_name: string; total_pct: number }[] | undefined;
    if (rankings && rankings.length > 0) {
      lines.push(`City-wide Top Zones: ${rankings.slice(0, 3).map((r) => `${r.unit_name} (${phpNumber(r.total_pct)}%)`).join(", ")}`);
    }

    return `Write a professional 3-4 sentence executive summary for this official land suitability report.
Cite the exact score, zone name, and classification. Highlight the top 2 scoring criteria.
Note any hazard warnings as a caveat. End with: "${NARRATIVE_DISCLAIMER}"

${lines.join("\n")}`;
  }
}

/** ChatResponseGrounder::narrative(): plain prose, always ending with the required disclaimer. */
export class ReportNarrativeGrounder implements ChatGrounder {
  intent(): string {
    return reportsOnly();
  }

  recommendedZones(): never {
    return reportsOnly();
  }

  entities(): never {
    return reportsOnly();
  }

  liveCalculation(): never {
    return reportsOnly();
  }

  narrative(text: string): string {
    const narrative = phpTrim(text.replace(/\*/g, ""));
    if (narrative === "" || narrative.includes(NARRATIVE_DISCLAIMER)) {
      return narrative;
    }
    return `${narrative} ${NARRATIVE_DISCLAIMER}`;
  }
}

/** Writes report narratives; "" when Gemini fails or cuts the summary off (the report still generates). */
export interface ReportNarrator {
  generateNarrative(ctx: NarrativeContext): Promise<string>;
}

/** GeminiChatService wired for reports (pass a client with a fake fetch in tests). */
export function reportNarrator(client: GeminiGenerator = new GeminiClient()): ReportNarrator {
  return new GeminiChatService(client, new ReportNarrativePrompts(), new ReportNarrativeGrounder());
}
