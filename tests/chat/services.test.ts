// The chat services one by one: AnalysisTypeDetector, ChatResponseGrounder, ChatPromptBuilder,
// TerraSpecContextService and the PHP string helpers.
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AnalysisTypeDetector } from "@/lib/chat/analysis-type-detector";
import { TerraSpecContextService } from "@/lib/chat/context";
import type { ChatData } from "@/lib/chat/data";
import { ChatResponseGrounder, mentions } from "@/lib/chat/grounder";
import { KnowledgeBaseService } from "@/lib/chat/knowledge-base";
import { asciiLower, numberFormat, phpEmpty, phpString, strAscii, utf8Bytes } from "@/lib/chat/php-text";
import { ChatPromptBuilder } from "@/lib/chat/prompt-builder";
import { NARRATIVE_DISCLAIMER } from "@/lib/core/gemini-chat";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { SuitabilityScoreService } from "@/lib/core/suitability-score";
import type { SuitabilityCriterion } from "@/lib/core/types";
import { seededDatabase } from "../helpers/pglite";
import { sqlChatData } from "./sql-chat-data";

let db: PGlite;

beforeAll(async () => {
  db = await seededDatabase();
}, 60_000);

afterAll(async () => {
  await db.close();
});

function services(data: ChatData = sqlChatData(db)) {
  const studyArea = new ReforestationStudyArea(data);
  const scorer = new SuitabilityScoreService(data, studyArea);
  const context = new TerraSpecContextService(data, studyArea, scorer);

  return {
    scorer,
    context,
    grounder: new ChatResponseGrounder(data, scorer, studyArea),
    prompts: new ChatPromptBuilder(context, new KnowledgeBaseService()),
  };
}

describe("PHP string helpers", () => {
  it("formats numbers like number_format", () => {
    expect(numberFormat(2716.25, 1)).toBe("2,716.3");
    expect(numberFormat(1234567.891, 2)).toBe("1,234,567.89");
    expect(numberFormat(0.04, 1)).toBe("0.0");
    expect(numberFormat(-0.04, 1)).toBe("0.0");
    expect(numberFormat(999.95, 1)).toBe("1,000.0");
    expect(numberFormat(12)).toBe("12");
  });

  it("prints values like PHP string interpolation", () => {
    expect(phpString(82)).toBe("82");
    expect(phpString(74.4)).toBe("74.4");
    expect(phpString(0.1 + 0.2)).toBe("0.3");
    expect(phpString("82.50")).toBe("82.50");
    expect(phpString(null)).toBe("");
    expect(phpString(true)).toBe("1");
  });

  it("tests emptiness like empty()", () => {
    for (const value of [null, undefined, false, 0, "", "0", [], {}]) {
      expect(phpEmpty(value)).toBe(true);
    }
    for (const value of ["0.0", " ", 1, "a", [0]]) {
      expect(phpEmpty(value)).toBe(false);
    }
  });

  it("transliterates and lowers like Str::ascii and strtolower", () => {
    expect(strAscii("Santo Niño — Pañabo")).toBe("Santo Nino - Panabo");
    expect(strAscii("Straße 😀")).toBe("Strasse ");
    expect(asciiLower("ÑANDU Gredu")).toBe("Ñandu gredu");
    expect(utf8Bytes("ñ")).toHaveLength(2);
  });
});

describe("AnalysisTypeDetector", () => {
  const detector = new AnalysisTypeDetector();

  it.each([
    ["Where can I plant trees?", "reforestation"],
    ["Is this a good place for a power plant?", "industrial"],
    ["Where should I build a warehouse?", "industrial"],
    ["Where can I build a house?", "residential"],
    ["Best barangay for banana farms", "agricultural"],
    ["Can I restore this report?", "commercial"],
    ["Where should I open a pharmacy?", "commercial"],
    ["Where to put new HOUSES", "residential"],
    ["Api-api seedlings", "reforestation"],
    ["Hello", "commercial"],
  ])("reads %j as %s", (question, type) => {
    expect(detector.detect(question)).toBe(type);
  });
});

describe("ChatResponseGrounder", () => {
  it("reads the intent of a question", () => {
    const { grounder } = services();

    expect(grounder.intent("Is Dapco prone to storm surge?")).toBe("environmental_assessment");
    expect(grounder.intent("Is a storm\nsurge likely?")).toBe("commercial_suitability");
    expect(grounder.intent("What are the setback rules?")).toBe("zoning_compliance");
    expect(grounder.intent("Where can I build a house?")).toBe("residential_suitability");
    expect(grounder.intent("Where should I put a factory?")).toBe("industrial_suitability");
    expect(grounder.intent("Best rice farm sites")).toBe("agricultural_suitability");
    expect(grounder.intent("Where to plant mangroves?")).toBe("reforestation");
    expect(grounder.intent("Where to open a cafe?")).toBe("commercial_suitability");
  });

  it("matches barangay names as whole words, ignoring accents", async () => {
    const { grounder } = services();

    expect(mentions("Tell me about Santo Niño", "Santo Nino")).toBe(true);
    expect(mentions("It borders Dapcoville.", "Dapco")).toBe(false);
    expect(mentions("j.p. laurel", "J.P. Laurel")).toBe(true);
    expect(mentions("anything", "")).toBe(false);

    const entities = await grounder.entities("Tell me about Santo Niño", "It borders Dapcoville.");
    expect(entities).toContainEqual({ type: "barangay", value: "Santo Nino" });
    expect(entities).not.toContainEqual({ type: "barangay", value: "Dapco" });
  });

  it("lists at most 8 distinct entities: barangays, zoning classes, species, hazards", async () => {
    const { grounder } = services();

    expect(await grounder.entities("Plant Miapi in a Mangrove area of San Pedro?", "Avoid flooding and liquefaction; check General Commercial land.")).toEqual([
      { type: "barangay", value: "San Pedro" },
      { type: "zone", value: "Mangrove" },
      { type: "zone", value: "Commercial" },
      { type: "zone", value: "General Commercial" },
      { type: "species", value: "Miapi" },
      { type: "hazard", value: "Flood" },
      { type: "hazard", value: "Liquefaction" },
    ]);

    const many = await grounder.entities("Gredu, Dapco, Cacao, Kasilak, Manay, Nanyo, Quezon, Tagpore, Waterfall", "Flood");
    expect(many).toHaveLength(8);
    expect(many.every((entity) => entity.type === "barangay")).toBe(true);
  });

  it("gives at most 5 live chips, in ranking order, for the barangays an answer names", async () => {
    const { grounder, scorer } = services();
    const names = ["Gredu", "Dapco", "Cacao", "Kasilak", "Manay", "Nanyo", "Quezon"];
    const ranked = (await scorer.calculateAll("residential")).filter((r) => names.includes(r.zone.unit_name));

    const chips = await grounder.recommendedZones(names.join(", "), "Where can I build a house?", "residential_suitability");

    expect(chips).toEqual(
      ranked.slice(0, 5).map((r) => ({
        zone_unit_id: r.zone.zone_unit_id,
        unit_name: r.zone.unit_name,
        unit_type: r.zone.unit_type,
        total_pct: r.total_pct,
        suitability_level: r.suitability_level,
        analysis_type: "residential",
      })),
    );
    expect(await grounder.recommendedZones("Gredu", "Where can I build a house?", "zoning_compliance")).toEqual([]);
    expect(await grounder.recommendedZones("No barangay here", "Where can I build a house?", "residential_suitability")).toEqual([]);
  });

  it("limits reforestation chips to the study area", async () => {
    const { grounder } = services();
    const chips = await grounder.recommendedZones("San Pedro or Gredu", "Where to plant mangroves?", "reforestation");

    expect(chips.map((chip) => chip.unit_name)).toEqual(["San Pedro"]);
    expect(chips[0].analysis_type).toBe("reforestation");
  });

  it("calculates live only when asked about one named barangay", async () => {
    const { grounder, scorer } = services();

    const live = await grounder.liveCalculation("How suitable is Kiotoy for housing?");
    const kiotoy = (await scorer.calculateAll("residential")).find((r) => r.zone.unit_name === "Kiotoy")!;
    expect(live).toEqual({
      zone_unit_id: kiotoy.zone.zone_unit_id,
      zone_name: "Kiotoy",
      zone_type: "Rural",
      analysis_type: "residential",
      total_pct: kiotoy.total_pct,
      suitability_level: kiotoy.suitability_level,
      criteria_breakdown: kiotoy.criteria_breakdown,
    });

    expect(await grounder.liveCalculation("Tell me about Kiotoy")).toBeNull();
    expect(await grounder.liveCalculation("Calculate the score of a place")).toBeNull();
    // Reforestation outside the study area is not assessed
    expect(await grounder.liveCalculation("Assess Gredu for mangrove planting")).toBeNull();
    expect((await grounder.liveCalculation("Assess San Pedro for mangrove planting"))?.analysis_type).toBe("reforestation");
  });

  it("always ends a report narrative with the required disclaimer", () => {
    const { grounder } = services();

    expect(grounder.narrative("Gredu scores **74.4%**.")).toBe(`Gredu scores 74.4%. ${NARRATIVE_DISCLAIMER}`);
    expect(grounder.narrative(`Done. ${NARRATIVE_DISCLAIMER}`)).toBe(`Done. ${NARRATIVE_DISCLAIMER}`);
    expect(grounder.narrative("")).toBe("");
    expect(grounder.narrative(" ** ")).toBe("");
  });
});

describe("ChatPromptBuilder", () => {
  it("adds what the user sees on screen to the question", () => {
    const { prompts } = services();

    expect(prompts.userPrompt("  Hi  ")).toBe("User question:   Hi");
    expect(prompts.userPrompt("Hi", { selection: "Panabo City", zone: "GC" })).toBe("User question: Hi");
    expect(prompts.userPrompt("Hi", { selection: "0" })).toBe("User question: Hi");
    expect(prompts.userPrompt("Can I build here?", { selection: "Gredu", zone: "GC", suitability: 74.4 })).toBe(
      "User question: Can I build here?\nUser is currently viewing barangay: Gredu (Zone: GC) — suitability score on screen: 74.4%\n" +
        "If the user says 'this', 'here', 'this area', or 'this barangay', they mean Gredu.",
    );
    expect(prompts.userPrompt("Hi", { selection: "Gredu", zone: null, suitability: 0 })).toBe(
      "User question: Hi\nUser is currently viewing barangay: Gredu\nIf the user says 'this', 'here', 'this area', or 'this barangay', they mean Gredu.",
    );
  });

  it("builds the report narrative prompt", () => {
    const { prompts } = services();

    const prompt = prompts.narrativePrompt({
      report_type: "Barangay Profile",
      zone: { unit_name: "Gredu", unit_type: "Urban", total_area_ha: "1553.25", settlement_tier: "minor_growth_center", population_2020: 8123 },
      total_pct: 74.4,
      suitability_level: "Moderately Suitable",
      criteria_breakdown: {
        "Flood Risk": { score: 0.9, weight: 0.25, weighted: 0.225 },
        Slope: { score: 1, weight: 0.2, weighted: 0.2 },
        Soil: { score: 0.5, weight: 0.05, weighted: 0.025 },
        "Population Density": { score: 0.905, weight: 0.25, weighted: 0.2263 },
      },
      hazard: { has_flood: true, has_landslide: false },
      restrictions: [{}, {}],
      mangrove: { zones: [{ label: "Seaward fringe", species: [{ local_name: "Miapi", scientific_name: "Avicennia marina" }, { local_name: "Pagatpat", scientific_name: "Sonneratia alba" }] }] },
      rankings: [
        { unit_name: "Kiotoy", total_pct: 81.2 },
        { unit_name: "San Nicolas", total_pct: 78.9 },
        { unit_name: "Gredu", total_pct: 74.4 },
        { unit_name: "Dapco", total_pct: 70 },
      ],
    });

    expect(prompt).toBe(
      [
        "Write a professional 3-4 sentence executive summary for this official land suitability report.",
        "Cite the exact score, zone name, and classification. Highlight the top 2 scoring criteria.",
        `Note any hazard warnings as a caveat. End with: "${NARRATIVE_DISCLAIMER}"`,
        "",
        "Report Type: Barangay Profile",
        "Zone: Gredu, Urban, 1,553.3 ha, minor growth center tier, population 8123",
        "Overall Score: 74.4% — Moderately Suitable",
        "Top Contributing Criteria:",
        "  - Population Density: 91% score, 25% weight",
        "  - Flood Risk: 90% score, 25% weight",
        "  - Slope: 100% score, 20% weight",
        "Hazard Flags (flood and landslide data only): Flood",
        "Environmental Restrictions: 2",
        "Mangrove species, Seaward fringe: Miapi (Avicennia marina), Pagatpat (Sonneratia alba)",
        "Site tidal zones are not yet surveyed; do not assign species to specific sites.",
        "City-wide Top Zones: Kiotoy (81.2%), San Nicolas (78.9%), Gredu (74.4%)",
      ].join("\n"),
    );

    expect(prompts.narrativePrompt({})).toBe(
      "Write a professional 3-4 sentence executive summary for this official land suitability report.\n" +
        "Cite the exact score, zone name, and classification. Highlight the top 2 scoring criteria.\n" +
        `Note any hazard warnings as a caveat. End with: "${NARRATIVE_DISCLAIMER}"\n\n` +
        "Report Type: Suitability Summary\nEnvironmental Restrictions: 0",
    );
  });
});

describe("TerraSpecContextService", () => {
  it("tells the assistant the current AHP weights for each land use", async () => {
    const criterion = (name: string, weights: number[], id: number): SuitabilityCriterion => ({
      criteria_id: id,
      criteria_name: name,
      default_weight: weights[0],
      commercial_weight: weights[1],
      residential_weight: weights[2],
      industrial_weight: weights[3],
      agricultural_weight: weights[4],
      reforestation_weight: weights[5],
      description: null,
    });
    const data: ChatData = {
      ...sqlChatData(db),
      criteria: async () => [criterion("Flood Risk", [0.3, 0.25, 0.35, 0.3, 0.2, 0.15], 1), criterion("Zoning Compliance", [0.05, 0, 0.05, 0.1, 0.15, 0.2], 2)],
    };

    const built = await services(data).context.build();

    expect(built).toContain("CURRENT AHP CRITERIA WEIGHTS");
    expect(built).toContain("Residential: Flood Risk 35%, Zoning Compliance 5%");
    expect(built).toContain("Commercial: Flood Risk 25%, Zoning Compliance 0%");
    expect(built).toContain("Reforestation: Flood Risk 15%, Zoning Compliance 20%");
  });

  it("gives the hazard-free land in each use's principal zones per barangay", async () => {
    const built = await services().context.build();
    const zoning = await db.query<{ unit_name: string; zoned: string; safe: string }>(`
      select z.unit_name, sum(g.area_ha)::text as zoned, sum(greatest(0, g.area_ha - g.flood_very_high_ha - g.landslide_high_ha))::text as safe
      from zone_zoning_data g join zone_units z on z.zone_unit_id = g.zone_unit_id
      where g.zoning_code in ('GR', 'R-1') group by z.unit_name order by sum(greatest(0, g.area_ha - g.flood_very_high_ha - g.landslide_high_ha)) desc limit 1`);
    const top = zoning.rows[0];

    expect(built).toContain(
      "LAND IN EACH USE'S PRINCIPAL ZONES, PER BARANGAY (top 8 by land outside very high flood and high landslide; digitized Integrated Zoning Map 2020-2029 and MGB 2020 hazard maps) ===\n" +
        "Residential (houses), zones General Residential + Residential-1: city total ",
    );
    expect(built).toContain(`- ${top.unit_name}: ${numberFormat(Number(top.zoned), 1)} ha zoned, ${numberFormat(Number(top.safe), 1)} ha outside very high flood and high landslide`);
  });

  it("lists the live rankings, the study area note and every barangay's data", async () => {
    const { context, scorer } = services();
    const built = await context.build();
    const commercial = await scorer.calculateAll("commercial");
    const top = commercial[0];

    expect(built.startsWith("PANABO CITY — Land Suitability Reference Data\nCoverage: 40 barangays (11 Urban, 29 Rural)\n")).toBe(true);
    expect(built).toContain(`=== COMMERCIAL SUITABILITY (avg: `);
    expect(built).toContain(`\n1. ${top.zone.unit_name} (${top.zone.unit_type}) — ${top.total_pct}% [${top.suitability_level}]\n`);
    expect(built).toContain(
      "=== REFORESTATION SUITABILITY (avg: 0%) ===\nReforestation study area: J.P. Laurel and San Pedro (barangays with mapped reforestation or mangrove sites, including proposed ones). Other barangays are not part of the reforestation study.\n1. J.P. Laurel (Urban)",
    );
    expect(built).toContain("[Mangrove site] Mangrove Reforestation Sites — 2 zone(s): J.P. Laurel, San Pedro");
    expect(built).toContain("- Gredu: flood 0.0 / 22.0 / 101.7; landslide 0.0 / 0.0; liquefaction HSA 0.5");
    expect(built).toContain("Gredu: General Commercial 58.8 ha (38%), General Residential 52.8 ha (34%)");
    expect(built).toContain("Miapi (Avicennia marina, Avicenniaceae) — True mangrove, IUCN Least concern, Tree; zone: Seaward fringe (low intertidal, flooded every tide). Pioneer");
    expect(built.endsWith(
      "=== BARANGAY ELEVATION & SALINITY (for tree species matching, reforestation study area only) ===\n" +
        "J.P. Laurel (Urban): elevation 0–20m, salinity High\nSan Pedro (Urban): elevation 0–20m, salinity High",
    )).toBe(true);
  });
});
