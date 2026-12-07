import { describe, expect, it } from "vitest";
import { NARRATIVE_DISCLAIMER } from "@/lib/core/gemini-chat";
import { generatedAtLabel, numberFormat, phpNumber, reportCode, reportFilename, slug } from "@/lib/reports/format";
import { ReportNarrativeGrounder, ReportNarrativePrompts } from "@/lib/reports/narrative";

describe("ChatPromptBuilder::narrativePrompt port", () => {
  it("builds the same prompt as the PHP for a scored zone", () => {
    const prompt = new ReportNarrativePrompts().narrativePrompt({
      report_type: "Suitability Summary",
      zone: { unit_name: "Cagangohan", unit_type: "Urban", total_area_ha: 1234.56, settlement_tier: "Minor_Growth", population_2020: 15000 },
      total_pct: 72.5,
      suitability_level: "Moderately Suitable",
      criteria_breakdown: {
        Flood: { score: 0.5, weight: 0.25, weighted: 0.125 },
        Slope: { score: 1, weight: 0.15, weighted: 0.15 },
        Soil: { score: 0.805, weight: 0.155, weighted: 0.124775 },
        Zoning: { score: 0.9, weight: 0.15, weighted: 0.135 },
      },
      hazard: { has_flood: true, has_landslide: false },
      restrictions: [{}, {}],
    });

    expect(prompt).toBe(`Write a professional 3-4 sentence executive summary for this official land suitability report.
Cite the exact score, zone name, and classification. Highlight the top 2 scoring criteria.
Note any hazard warnings as a caveat. End with: "${NARRATIVE_DISCLAIMER}"

Report Type: Suitability Summary
Zone: Cagangohan, Urban, 1,234.6 ha, Minor Growth tier, population 15000
Overall Score: 72.5% — Moderately Suitable
Top Contributing Criteria:
  - Slope: 100% score, 15% weight
  - Zoning: 90% score, 15% weight
  - Flood: 50% score, 25% weight
Hazard Flags (flood and landslide data only): Flood
Environmental Restrictions: 2`);
  });

  it("adds the mangrove zones and the city-wide top zones", () => {
    const prompt = new ReportNarrativePrompts().narrativePrompt({
      report_type: "Comparative Analysis",
      zone: null,
      restrictions: [],
      mangrove: { zones: [{ label: "Seaward fringe", species: [{ local_name: "Bakhaw", scientific_name: "Rhizophora mucronata" }, { local_name: "Pagatpat", scientific_name: "Sonneratia alba" }] }] },
      rankings: [
        { unit_name: "A", total_pct: 90 },
        { unit_name: "B", total_pct: 85.25 },
        { unit_name: "C", total_pct: 80 },
        { unit_name: "D", total_pct: 1 },
      ],
    });
    expect(prompt.split("\n\n")[1]).toBe(`Report Type: Comparative Analysis
Environmental Restrictions: 0
Mangrove species, Seaward fringe: Bakhaw (Rhizophora mucronata), Pagatpat (Sonneratia alba)
Site tidal zones are not yet surveyed; do not assign species to specific sites.
City-wide Top Zones: A (90%), B (85.25%), C (80%)`);
  });
});

describe("ChatResponseGrounder::narrative port", () => {
  const grounder = new ReportNarrativeGrounder();

  it("drops asterisks, trims and appends the disclaimer once", () => {
    expect(grounder.narrative("  **Bold** summary.\n")).toBe(`Bold summary. ${NARRATIVE_DISCLAIMER}`);
    expect(grounder.narrative(`Summary. ${NARRATIVE_DISCLAIMER}`)).toBe(`Summary. ${NARRATIVE_DISCLAIMER}`);
    expect(grounder.narrative(" * ")).toBe("");
  });
});

describe("report formatting", () => {
  it("number_format() rounds like PHP and groups thousands", () => {
    expect(numberFormat(1234.5, 0)).toBe("1,235");
    expect(numberFormat("3867.00", 1)).toBe("3,867.0");
    expect(numberFormat(1.005, 2)).toBe("1.01");
    expect(numberFormat(1234567.891, 2)).toBe("1,234,567.89");
    expect(numberFormat(-0.04, 1)).toBe("0.0");
    expect(numberFormat(-1500, 0)).toBe("-1,500");
    expect(numberFormat(null, 2)).toBe("0.00");
  });

  it("prints floats like PHP's echo", () => {
    expect(phpNumber(80)).toBe("80");
    expect(phpNumber(72.35)).toBe("72.35");
  });

  it("formats the generated time like Carbon's 'F j, Y · g:i A' in UTC", () => {
    expect(generatedAtLabel(new Date("2026-12-08T15:05:00Z"))).toBe("December 8, 2026 · 3:05 PM");
    expect(generatedAtLabel(new Date("2026-01-01T00:09:59Z"))).toBe("January 1, 2026 · 12:09 AM");
    expect(generatedAtLabel(new Date("2026-07-04T12:30:00Z"))).toBe("July 4, 2026 · 12:30 PM");
  });

  it("makes the RPT code from md5(type . barangay . timestamp)", () => {
    const date = new Date(1765206300 * 1000);
    expect(reportCode("Suitability Summary", "Cagangohan", date)).toMatch(/^RPT-[0-9A-F]{8}$/);
    expect(reportCode("Suitability Summary", "Cagangohan", date)).toBe(reportCode("Suitability Summary", "Cagangohan", new Date(1765206300 * 1000 + 999)));
    // PHP: strtoupper(substr(md5("Comparative Analysis0"), 0, 8))
    expect(reportCode("Comparative Analysis", "", new Date(0))).toBe("RPT-670C81E7");
  });

  it("slugs like Str::slug()", () => {
    expect(slug("Suitability Summary")).toBe("suitability-summary");
    expect(slug("J.P. Laurel")).toBe("jp-laurel");
    expect(slug("Santo Niño")).toBe("santo-nino");
    expect(slug("A.O. Floirendo")).toBe("ao-floirendo");
    expect(slug("New_Visayas @ Coast")).toBe("new-visayas-at-coast");
    expect(reportFilename("Comparative Analysis", "", new Date("2026-12-08T23:59:00Z"))).toBe("comparative-analysis-all-20261208.pdf");
  });
});
