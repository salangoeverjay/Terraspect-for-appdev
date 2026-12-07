import type { PGlite } from "@electric-sql/pglite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { ReportDocument } from "@/app/print/report/[id]/report-document";
import { buildReport, type ReportDeps } from "@/lib/reports/build";
import { createSupabaseReportsData } from "@/lib/reports/data";
import { numberFormat } from "@/lib/reports/format";
import { sqlCoreData } from "../helpers/pglite";
import { PLANNER } from "../admin/support/auth-mock";
import { pgliteSupabase } from "../admin/support/pglite-supabase";

/** Run by tests/admin/admin-reports.test.ts on its shared PGlite database (see there). */
export function printDocumentSuite(getDb: () => PGlite): void {
  describe("Report print page", () => {
    let db: PGlite;
    let deps: ReportDeps;

    const ALL_SECTIONS = ["Executive Summary", "MCDA Scores", "Zone Compliance", "Environmental Flags", "Hazard Data", "Recommendations"];
    const NOW = new Date("2026-12-08T15:05:00Z");

    beforeAll(async () => {
      db = getDb();
      deps = {
        data: createSupabaseReportsData(pgliteSupabase(db, PLANNER)),
        core: sqlCoreData(db),
        narrator: { generateNarrative: async () => "The AI summary of this report." },
      };
    });

    const render = async (request: Parameters<typeof buildReport>[0]) => {
      const report = await buildReport(request, deps, NOW);
      return { report, html: renderToStaticMarkup(createElement(ReportDocument, { report })) };
    };

    /** The text of the page without tags, for readable assertions. */
    const text = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

    describe("print page for a report (report.blade.php)", () => {
      it("renders every section of a scored barangay report with PHP's number formats", async () => {
        const { report, html } = await render({ type: "Suitability Summary", barangay: "Cagangohan", land_use: "agricultural", sections: ALL_SECTIONS });
        const page = text(html);
        const zone = report.zone!;

        expect(page).toContain("TerraSpec — Suitability Summary");
        expect(page).toContain(`Report ID: ${report.report_id}`);
        expect(page).toContain("Generated: December 8, 2026 · 3:05 PM");
        expect(page).toContain("This document is for decision-support purposes only.");
        expect(page).toContain(`Area ${numberFormat(zone.total_area_ha, 1)} ha`);
        expect(page).toContain(`Suitability Score ${report.total_pct}%`);
        expect(page).toContain("AI-Generated Narrative — Gemini 2.5 Flash The AI summary of this report.");
        expect(page).toContain(`Total Area ${numberFormat(zone.total_area_ha, 2)} hectares`);
        expect(page).toContain(`Population (2020) ${numberFormat(zone.population_2020)}`);
        expect(page).toContain("MCDA Scores — Agricultural Analysis");
        expect(page).toContain("TOTAL SUITABILITY SCORE");
        for (const criterion of Object.keys(report.criteria_breakdown!)) {
          expect(page).toContain(criterion);
        }
        expect(page).toContain("Environmental Restrictions");
        expect(page).toContain("Hazard Assessment");
        expect(page).toMatch(/Flood (PRESENT|None) Landslide (PRESENT|None) Storm Surge (PRESENT|None) Drought (PRESENT|None) Sea Level Rise (PRESENT|None)/);
        expect(page).toContain(`Flood — High Susceptibility ${numberFormat(report.hazard!.flood_high_ha, 2)} ha`);
        expect(page).toContain("Zone Compliance");
        expect(page).toContain(`Market Saturation Index ${numberFormat(Number(zone.saturation_index) * 100, 1)}%`);
        const decision = report.total_pct! >= 75 ? "Endorsed" : report.total_pct! >= 50 ? "Conditional" : "Not Recommended";
        expect(page).toContain(`Overall Decision ${decision}`);
        expect(page).toContain("TerraSpec DSS · Panabo City CLUP 2020–2029 · Data: DENR-MGB XI, BSWM 2019, PSA 2020");
        expect(page).not.toContain("City-Wide Suitability Rankings");
      });

      it("shows only the chosen sections", async () => {
        const { html } = await render({ type: "Hazard Assessment", barangay: "Cagangohan", sections: ["Hazard Data"] });
        const page = text(html);
        expect(page).toContain("Hazard Assessment");
        expect(page).not.toContain("Executive Summary");
        expect(page).not.toContain("MCDA Scores");
        expect(page).not.toContain("Environmental Restrictions");
        expect(page).not.toContain("Overall Decision");
        // The meta boxes and score always show for a scored zone
        expect(page).toContain("Suitability Score");
      });

      it("ranks the barangays in a Comparative Analysis, with its own executive summary", async () => {
        const { report, html } = await render({ type: "Comparative Analysis", land_use: "residential", sections: ["Environmental Flags"] });
        const page = text(html);
        expect(page).toContain("Executive Summary AI-Generated Narrative — Gemini 2.5 Flash The AI summary of this report.");
        expect(page).toContain("City-Wide Suitability Rankings — Residential Analysis (All 40 barangays)");
        expect(report.rankings).toHaveLength(40);
        expect(page).toContain(`${report.rankings![0].rank} ${report.rankings![0].unit_name} ${report.rankings![0].unit_type} ${report.rankings![0].total_pct}%`);
        expect(page).toContain("✓ No environmental restrictions recorded for this zone.");
        expect(page).not.toContain("Barangay / Zone Unit");
      });

      it("lists the mangrove species by tidal zone in a Reforestation Plan", async () => {
        const { report, html } = await render({ type: "Reforestation Plan", barangay: "J.P. Laurel", sections: ["Recommendations"] });
        const page = text(html);
        expect(page).toContain("Recommended Mangrove Species by Tidal Zone");
        const first = report.mangrove!.zones[0];
        expect(page).toContain(`${first.label} ${first.species[0].local_name} ${first.species[0].scientific_name}`);
        expect(page).toContain(`Species: ${report.mangrove!.source}.`);
        expect(page).not.toContain("Overall Decision");
      });
    });
  });
}
