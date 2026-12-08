import type { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/reports/route";
import { POST } from "@/app/api/reports/generate/route";
import { NARRATIVE_DISCLAIMER } from "@/lib/core/gemini-chat";
import { resetGeminiCooldowns } from "@/lib/core/gemini-client";
import { hitRateLimit, RATE_LIMITS, rateLimitKey, resetRateLimits } from "@/lib/core/rate-limit";
import { MangroveRecommendationService } from "@/lib/core/mangrove";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { SuitabilityScoreService } from "@/lib/core/suitability-score";
import { createSupabaseReportsData } from "@/lib/reports/data";
import { printableReport, type StoredSections } from "@/lib/reports/service";
import { sqlCoreData } from "../helpers/pglite";
import { actAs, ADMIN, PLANNER, VIEWER } from "../admin/support/auth-mock";
import { pgliteSupabase } from "../admin/support/pglite-supabase";

/** Run by tests/admin/admin-reports.test.ts on its shared PGlite database (see there). */
export function reportsSuite(getDb: () => PGlite): void {
  describe("Reports", () => {
    let db: PGlite;
    let geminiBodies: string[] = [];
    let geminiAnswer: () => Response;

    const NARRATIVE = "Cagangohan scores well for **commercial** use.";

    function geminiText(text: string): Response {
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    beforeAll(async () => {
      db = getDb();
    });

    beforeEach(() => {
      resetRateLimits();
      resetGeminiCooldowns();
      geminiBodies = [];
      geminiAnswer = () => geminiText(NARRATIVE);
      vi.stubEnv("GEMINI_API_KEY", "test-key");
      // Never the real Gemini: every request the route makes goes to this fake
      vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
        geminiBodies.push(String(init?.body ?? ""));
        return geminiAnswer();
      });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    });

    const generate = (body: unknown, ip = "203.0.113.7") =>
      POST(new Request("http://localhost/api/reports/generate", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", "x-forwarded-for": ip } }));

    async function studyAreaNote(): Promise<string> {
      return new ReforestationStudyArea(sqlCoreData(db)).description();
    }

    async function reportRow(id: number) {
      const { rows } = await db.query<{ report_type: string; analysis_type: string | null; barangay: string | null; zone_unit_id: number | null; generated_by: string | null; status: string; sections: StoredSections }>(
        "select report_type, analysis_type, barangay, zone_unit_id::int, generated_by, status, sections from reports where id = $1",
        [id],
      );
      return rows[0];
    }

    async function reportCount(): Promise<number> {
      const { rows } = await db.query<{ n: number }>("select count(*)::int n from reports");
      return rows[0].n;
    }

    describe("report routes roles", () => {
      it("refuse signed-out visitors (401) and viewers (403)", async () => {
        actAs(db, null);
        expect((await GET()).status).toBe(401);
        expect(await (await generate({ type: "Comparative Analysis" })).json()).toEqual({ message: "Unauthenticated." });
        actAs(db, VIEWER);
        expect((await GET()).status).toBe(403);
        const res = await generate({ type: "Comparative Analysis" });
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ message: "You do not have permission to do this." });
        expect(await reportCount()).toBe(0);
      });

      it("and the database hides reports from viewers and refuses their inserts", async () => {
        const viewer = pgliteSupabase(db, VIEWER);
        expect((await viewer.from("reports").select("*")).data).toEqual([]);
        const insert = await viewer.from("reports").insert({ report_type: "Comparative Analysis", status: "Final" });
        expect(insert.error?.message).toContain("row-level security");
      });
    });

    describe("POST /api/reports/generate validation", () => {
      it("answers Laravel's messages", async () => {
        actAs(db, PLANNER);
        const empty = await generate({});
        expect(empty.status).toBe(422);
        expect(await empty.json()).toEqual({
          message: "The type field is required. (and 1 more error)",
          errors: { type: ["The type field is required."], barangay: ["The barangay field is required."] },
        });

        const invalid = await generate({ type: "Bogus", barangay: "Nowhere", land_use: "mining", sections: ["Intro", "MCDA Scores"] });
        expect(await invalid.json()).toEqual({
          message: "The selected type is invalid. (and 3 more errors)",
          errors: {
            type: ["The selected type is invalid."],
            barangay: ["Choose one of the 40 barangays of Panabo City."],
            land_use: ["The selected land use is invalid."],
            "sections.0": ["The selected sections.0 is invalid."],
          },
        });

        const notArray = await generate({ type: "Comparative Analysis", barangay: 12, sections: "all" });
        expect((await notArray.json()).errors).toEqual({ sections: ["The sections field must be an array."] });
        expect(await reportCount()).toBe(0);
      });

      it("refuses barangays outside the reforestation study area like Laravel's abort(422)", async () => {
        actAs(db, PLANNER);
        const note = await studyAreaNote();
        const scored = await generate({ type: "Suitability Summary", barangay: "A.O. Floirendo", land_use: "reforestation" });
        expect(scored.status).toBe(422);
        expect(await scored.json()).toEqual({ message: `A.O. Floirendo is outside the reforestation study area. ${note}` });

        const plan = await generate({ type: "Reforestation Plan", barangay: "A.O. Floirendo" });
        expect(plan.status).toBe(422);
        expect(await plan.json()).toEqual({ message: `Reforestation plans are only available for the reforestation study area. ${note}` });
        expect(await reportCount()).toBe(0);
      });
    });

    describe("POST /api/reports/generate", () => {
      it("saves a scored report credited to the caller, with the AI narrative, and answers where to print it", async () => {
        actAs(db, PLANNER);
        const res = await generate({ type: "Suitability Summary", barangay: "Cagangohan", land_use: "commercial", sections: ["Executive Summary", "MCDA Scores"], generated_by: ADMIN });
        expect(res.status).toBe(201);
        const body = await res.json();
        const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
        expect(body).toEqual({
          message: "Report generated.",
          data: { id: expect.any(Number), report_id: expect.stringMatching(/^RPT-[0-9A-F]{8}$/), filename: `suitability-summary-cagangohan-${ymd}.pdf`, url: `/print/report/${body.data.id}` },
        });

        const row = await reportRow(body.data.id);
        expect(row).toMatchObject({ report_type: "Suitability Summary", analysis_type: "commercial", barangay: "Cagangohan", generated_by: PLANNER, status: "Final" });
        expect(row.sections.sections).toEqual(["Executive Summary", "MCDA Scores"]);

        const snapshot = row.sections.snapshot;
        const zone = (await db.query<{ id: number }>("select zone_unit_id::int id from zone_units where unit_name = 'Cagangohan'")).rows[0];
        expect(row.zone_unit_id).toBe(zone.id);
        const core = sqlCoreData(db);
        const expected = await new SuitabilityScoreService(core).calculate({ ...(await core.zonesWithData({ zoneUnitIds: [zone.id] }))[0] }, "commercial");
        expect(snapshot).toMatchObject({
          report_type: "Suitability Summary",
          barangay: "Cagangohan",
          report_id: body.data.report_id,
          total_score: expected.total_score,
          total_pct: expected.total_pct,
          suitability_level: expected.suitability_level,
          criteria_breakdown: expected.criteria_breakdown,
          analysis_type: "commercial",
          ai_narrative: `Cagangohan scores well for commercial use. ${NARRATIVE_DISCLAIMER}`,
        });
        expect(snapshot.zone?.unit_name).toBe("Cagangohan");
        expect(snapshot.hazard?.zone_unit_id).toBe(zone.id);
        expect(snapshot.generated_at).toMatch(/^[A-Z][a-z]+ \d{1,2}, \d{4} · \d{1,2}:\d{2} (AM|PM)$/);
        expect(Object.keys(snapshot)).toEqual([
          "report_type",
          "barangay",
          "sections",
          "generated_at",
          "report_id",
          "zone",
          "hazard",
          "soil",
          "restrictions",
          "scores",
          "total_score",
          "total_pct",
          "suitability_level",
          "criteria_breakdown",
          "applied_weights",
          "analysis_type",
          "ai_narrative",
        ]);

        // The narrative prompt carries the report's data
        expect(geminiBodies).toHaveLength(1);
        const prompt = JSON.parse(geminiBodies[0]).contents[0].parts[0].text as string;
        expect(prompt).toContain("Report Type: Suitability Summary");
        expect(prompt).toContain("Zone: Cagangohan, ");
        expect(prompt).toContain(`Overall Score: ${expected.total_pct}% — ${expected.suitability_level}`);
      });

      it("still generates the report, without a narrative, when Gemini fails", async () => {
        actAs(db, ADMIN);
        geminiAnswer = () => new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 });
        const res = await generate({ type: "Hazard Assessment", barangay: "Cagangohan" });
        expect(res.status).toBe(201);
        const row = await reportRow((await res.json()).data.id);
        expect(row.generated_by).toBe(ADMIN);
        expect(row.analysis_type).toBe("commercial");
        expect(row.sections.sections).toEqual([]);
        expect(row.sections.snapshot.ai_narrative).toBe("");
      });

      it("ranks the study area for a reforestation Comparative Analysis", async () => {
        actAs(db, PLANNER);
        const res = await generate({ type: "Comparative Analysis", barangay: "ignored", land_use: "reforestation", sections: ["Executive Summary"] });
        expect(res.status).toBe(201);
        const body = await res.json();
        expect(body.data.filename).toMatch(/^comparative-analysis-all-\d{8}\.pdf$/);
        const row = await reportRow(body.data.id);
        expect(row).toMatchObject({ barangay: null, zone_unit_id: null, analysis_type: "reforestation" });
        const snapshot = row.sections.snapshot;
        const ranked = await new SuitabilityScoreService(sqlCoreData(db)).calculateAll("reforestation");
        expect(snapshot.ranking_scope).toBe(await studyAreaNote());
        expect(snapshot.rankings).toEqual(
          ranked.map((r) => ({ unit_name: r.zone.unit_name, unit_type: r.zone.unit_type, total_pct: r.total_pct, suitability_level: r.suitability_level, rank: r.rank })),
        );
        expect(snapshot.zone).toBeNull();
        expect(snapshot.restrictions).toEqual([]);
      });

      it("lists the mangrove species by tidal zone in a Reforestation Plan", async () => {
        actAs(db, PLANNER);
        const res = await generate({ type: "Reforestation Plan", barangay: "J.P. Laurel", land_use: "industrial", sections: ["Recommendations"] });
        expect(res.status).toBe(201);
        const row = await reportRow((await res.json()).data.id);
        expect(row.analysis_type).toBe("reforestation");
        const snapshot = row.sections.snapshot;
        const expected = await new MangroveRecommendationService(sqlCoreData(db)).forZone(snapshot.zone!);
        expect(snapshot.mangrove).toEqual(expected);
        expect(snapshot.species).toEqual(expected.species);
        expect(snapshot.total_pct).toBeUndefined();
      });

      it("allows 10 a minute, sharing Laravel's throttle counter with map interpret", async () => {
        actAs(db, PLANNER);
        for (let i = 0; i < 10; i++) {
          expect((await generate({})).status).toBe(422);
        }
        const limited = await generate({});
        expect(limited.status).toBe(429);
        expect(await limited.json()).toEqual({ message: "Too Many Attempts." });

        resetRateLimits();
        const request = new Request("http://localhost/api/map/interpret", { headers: { "x-forwarded-for": "203.0.113.7" } });
        for (let i = 0; i < 10; i++) {
          hitRateLimit(rateLimitKey(RATE_LIMITS.mapInterpret, request, PLANNER), RATE_LIMITS.mapInterpret);
        }
        expect((await generate({})).status).toBe(429);
      });
    });

    describe("GET /api/reports", () => {
      it("lists the archive newest first, naming who generated each report (never an email)", async () => {
        await db.exec(`
          insert into reports (report_type, analysis_type, barangay, generated_by, status, sections, created_at)
          values ('Hazard Assessment', 'commercial', null, null, 'Draft', '[]', '2020-01-02T03:04:05Z');
        `);
        actAs(db, ADMIN);
        const res = await GET();
        expect(res.status).toBe(200);
        const archive = (await res.json()) as Record<string, unknown>[];
        expect(archive.length).toBe(await reportCount());
        expect(Object.keys(archive[0])).toEqual(["id", "report_type", "analysis_type", "barangay", "status", "generated_by", "created_at"]);
        expect(archive[0]).toMatchObject({ report_type: "Reforestation Plan", barangay: "J.P. Laurel", generated_by: "Pia Planner", status: "Final" });
        expect(archive[0].created_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(archive.find((r) => r.report_type === "Comparative Analysis")?.barangay).toBe("All Barangays");
        expect(archive.at(-1)).toMatchObject({ barangay: "All Barangays", generated_by: "CPDO", status: "Draft", created_at: "2020-01-02" });
        expect(JSON.stringify(archive)).not.toContain("@test.local");
      });

      it("names reports generated by other staff for a planner too (profile_names), still without emails", async () => {
        const { rows } = await db.query<{ n: number }>("select count(*)::int n from reports where generated_by = $1", [ADMIN]);
        expect(rows[0].n).toBeGreaterThan(0);
        actAs(db, PLANNER);
        const res = await GET();
        expect(res.status).toBe(200);
        const archive = (await res.json()) as Record<string, unknown>[];
        expect(archive.map((r) => r.generated_by)).toContain("Ada Admin");
        expect(archive.map((r) => r.generated_by)).toContain("Pia Planner");
        expect(JSON.stringify(archive)).not.toContain("@test.local");
      });
    });

    describe("printableReport", () => {
      it("returns a generated report as saved, and rebuilds one saved without its data", async () => {
        const supabase = pgliteSupabase(db, PLANNER);
        const data = createSupabaseReportsData(supabase);
        const deps = { data, core: sqlCoreData(db) };

        const generated = (await data.reports()).find((r) => r.report_type === "Reforestation Plan")!;
        const stored = await printableReport((await data.report(generated.id))!, deps);
        expect(stored.ok && stored.report.mangrove).toBeTruthy();
        expect(stored.ok && stored.filename).toMatch(/^reforestation-plan-jp-laurel-\d{8}\.pdf$/);

        await db.exec(`
          insert into reports (report_type, analysis_type, barangay, zone_unit_id, status, sections, created_at)
          values ('Suitability Summary', 'agricultural', 'Cagangohan', null, 'Final', '["MCDA Scores"]', '2026-03-04T05:06:07Z');
        `);
        const legacy = (await data.reports()).find((r) => r.analysis_type === "agricultural")!;
        const rebuilt = await printableReport((await data.report(legacy.id))!, deps);
        expect(rebuilt.ok).toBe(true);
        if (rebuilt.ok) {
          expect(rebuilt.report).toMatchObject({ report_type: "Suitability Summary", barangay: "Cagangohan", sections: ["MCDA Scores"], analysis_type: "agricultural", ai_narrative: "", generated_at: "March 4, 2026 · 5:06 AM" });
          expect(rebuilt.filename).toBe("suitability-summary-cagangohan-20260304.pdf");
        }
        expect(geminiBodies).toHaveLength(0);
      });
    });
  });
}
