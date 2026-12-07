import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { environmentalData, numberFormat, reportMeta } from "@/lib/places/environmental";
import { seededDatabase } from "../helpers/pglite";
import { fixture, sqlPlacesSource } from "./sql-places-data";

let db: PGlite;

beforeAll(async () => {
  db = await seededDatabase();
});

afterAll(async () => {
  await db.close();
});

describe("GET /api/environmental/summary", () => {
  it("equals the Laravel fixture", async () => {
    const golden = await fixture("environmental__summary.json");
    expect(golden.status).toBe(200);
    expect(await environmentalData(sqlPlacesSource(db))).toStrictEqual(golden.body);
  });
});

describe("environmental report header", () => {
  it("formats the time like now()->format('F j, Y · g:i A') in UTC and hashes the timestamp for the id", () => {
    const now = new Date("2026-12-08T04:05:09Z");
    const meta = reportMeta(now);
    expect(meta.generated_at).toBe("December 8, 2026 · 4:05 AM");
    expect(meta.report_id).toBe(`ENV-${createHash("md5").update("1796702709").digest("hex").slice(0, 8).toUpperCase()}`);
    expect(meta.file_name).toBe("environmental-assessment-panabo-20261208");
    expect(reportMeta(new Date("2026-01-31T12:30:00Z")).generated_at).toBe("January 31, 2026 · 12:30 PM");
    expect(reportMeta(new Date("2026-01-31T00:07:00Z")).generated_at).toBe("January 31, 2026 · 12:07 AM");
  });

  it("formats numbers like PHP number_format", () => {
    expect(numberFormat(8109.16, 2)).toBe("8,109.16");
    expect(numberFormat(6144.5, 2)).toBe("6,144.50");
    expect(numberFormat(0.3885 * 100, 1)).toBe("38.9");
    expect(numberFormat(1234567.005, 2)).toBe("1,234,567.01");
    expect(numberFormat(-0.04, 1)).toBe("0.0");
    expect(numberFormat(-1234.5, 0)).toBe("-1,235");
    expect(numberFormat(0, 1)).toBe("0.0");
  });
});

describe("/print/environmental (port of pdf/environmental-report.blade.php)", () => {
  it("renders every section of the Laravel report with the summary data", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { EnvironmentalReport } = await import("@/app/print/environmental/environmental-report");
    const data = await environmentalData(sqlPlacesSource(db));
    const meta = reportMeta(new Date("2026-12-08T04:05:09Z"));
    const html = renderToStaticMarkup(createElement(EnvironmentalReport, { data, meta }));
    const text = html.replace(/<style>[\s\S]*?<\/style>/g, "").replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "|");

    for (const heading of [
      "TerraSpec — City-Wide Environmental Assessment",
      "Report ID:",
      meta.report_id,
      "December 8, 2026 · 4:05 AM",
      "This document is for decision-support purposes only.",
      "High Flood Susceptibility",
      "Landslide / Liquefaction",
      "Protected Barangays",
      `Environmental Restrictions (${data.restricted_count} barangays restricted)`,
      `High Flood Susceptibility (${data.flood_zones.length} Barangays)`,
      "Hazards by Barangay (hectares)",
      "Sub-Watersheds (CLUP Tables PF-4 and PF-5)",
      `Source: ${data.sources.restrictions}.`,
      data.not_loaded,
      "TerraSpec DSS · Panabo City CLUP 2020–2029",
    ]) {
      expect(text).toContain(heading);
    }

    expect(text).toContain(`|${data.landslide_count} / ${data.liquefaction_count}|`);
    // Restrictions: "Protected · Mangrove", name, description, barangay chips
    expect(text).toContain("|Protected · Mangrove|");
    expect(text).toContain("|Regulated · SAFDZ|");
    expect(text).toContain("|J.P. Laurel|");
    // Flood table: Dapco first, number_format(405.08, 2) ha and number_format(0.3885 * 100, 1)%
    expect(text).toMatch(/\|1\|\|Dapco\|\|\|Rural\|\|\|405\.08 ha\|\|38\.9%\|/);
    // Hazards table: dashes for zero values, high / moderate landslide
    expect(text).toContain("|A.O. Floirendo||—||1,683.3||1.3 / 63.5||2,291.4|");
    // Watersheds: name · number_format(area, 2) ha (share%)
    expect(text).toContain("Lasang River Watershed · 6,144.50 ha (24.46%)");
    expect(text).toContain(`|${meta.report_id} · ${meta.generated_at}|`);
  });
});
