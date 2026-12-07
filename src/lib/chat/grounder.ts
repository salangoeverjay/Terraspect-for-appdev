/**
 * Port of App\Services\ChatResponseGrounder. Ties an AI answer back to TerraSpec's own records: the
 * suitability chips, live calculation and entities come from the database (never from the model's
 * text), and the report narrative always carries the required disclaimer.
 */
import { NARRATIVE_DISCLAIMER, type ChatEntity, type ChatGrounder, type LiveCalculation, type RecommendedZone } from "@/lib/core/gemini-chat";
import { phpTrim } from "@/lib/core/php";
import type { ReforestationStudyArea } from "@/lib/core/study-area";
import { SUITABILITY_CONFIG } from "@/lib/core/suitability-config";
import type { SuitabilityScoreService } from "@/lib/core/suitability-score";
import type { ZoneWithData } from "@/lib/core/types";
import { AnalysisTypeDetector } from "./analysis-type-detector";
import type { ChatData } from "./data";
import { asciiLower, strAscii, utf8Bytes } from "./php-text";

// The PHP patterns run byte-wise (no /u flag) and PCRE's `.` matches any byte but "\n": the prompt is
// passed as UTF-8 bytes (utf8Bytes) and `.` is written [^\n].
const ENVIRONMENTAL_INTENT = /flood|hazard|landslide|storm[^\n]surge|sea[^\n]level|drought|restrict|protected|watershed|mangrove[^\n]park|cenro/i;

const ZONING_INTENT = /zone|zoning|ordinance|setback|allowed[^\n]use|permit|compliance|classification/i;

const LIVE_CALCULATION_TRIGGER =
  /\b(calculat|comput|run[^\n]{0,10}anal|analyz|evaluat|how[^\n]{0,10}suitable|suitability[^\n]{0,20}(score|of|for)|score[^\n]{0,10}of|assess)\b/i;

const HAZARDS = ["Flood", "Landslide", "Storm Surge", "Drought", "Sea Level Rise", "Liquefaction"];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whole-word, case- and accent-insensitive match ("Santo Niño" matches "Santo Nino", "Dapco" does not
 * match inside another word).
 */
export function mentions(text: string, name: string): boolean {
  const needle = asciiLower(strAscii(name));

  return needle !== "" && new RegExp(`(?<![a-z0-9])${escapeRegExp(needle)}(?![a-z0-9])`).test(asciiLower(strAscii(text)));
}

export class ChatResponseGrounder implements ChatGrounder {
  constructor(
    private readonly data: ChatData,
    private readonly scorer: SuitabilityScoreService,
    private readonly studyArea: ReforestationStudyArea,
    private readonly detector: AnalysisTypeDetector = new AnalysisTypeDetector(),
  ) {}

  intent(prompt: string): string {
    const bytes = utf8Bytes(prompt);
    if (ENVIRONMENTAL_INTENT.test(bytes)) {
      return "environmental_assessment";
    }
    if (ZONING_INTENT.test(bytes)) {
      return "zoning_compliance";
    }

    switch (this.detector.detect(prompt)) {
      case "residential":
        return "residential_suitability";
      case "industrial":
        return "industrial_suitability";
      case "agricultural":
        return "agricultural_suitability";
      case "reforestation":
        return "reforestation";
      default:
        return "commercial_suitability";
    }
  }

  /**
   * Live suitability of the barangays the answer names (one chip each, at most 5). Not shown on zoning
   * or hazard answers, where a default commercial score would be unrelated to the question.
   */
  async recommendedZones(answer: string, prompt: string, intent: string): Promise<RecommendedZone[]> {
    if (intent === "environmental_assessment" || intent === "zoning_compliance") {
      return [];
    }

    const mentionedIds = (await this.zones()).filter((zone) => mentions(answer, zone.unit_name)).map((zone) => zone.zone_unit_id);

    if (mentionedIds.length === 0) {
      return [];
    }

    const type = this.detector.detect(prompt);

    // Live scores (already limited to the study area for reforestation)
    return (await this.scorer.calculateAll(type))
      .filter((result) => mentionedIds.includes(result.zone.zone_unit_id))
      .slice(0, 5)
      .map((result) => ({
        zone_unit_id: result.zone.zone_unit_id,
        unit_name: result.zone.unit_name,
        unit_type: result.zone.unit_type,
        total_pct: result.total_pct,
        suitability_level: result.suitability_level,
        analysis_type: type,
      }));
  }

  /** A live AHP-WLC result when the user explicitly asks to calculate or assess one named barangay. */
  async liveCalculation(prompt: string): Promise<LiveCalculation | null> {
    if (!LIVE_CALCULATION_TRIGGER.test(utf8Bytes(prompt))) {
      return null;
    }

    const matched = (await this.zones()).find((zone) => mentions(prompt, zone.unit_name));
    if (!matched || !matched.hazard_data) {
      return null;
    }

    const type = this.detector.detect(prompt);

    // Reforestation is only assessed in the study area (barangays with mapped sites)
    if (!(await this.studyArea.includes(type, matched.zone_unit_id))) {
      return null;
    }

    const result = await this.scorer.calculate(matched, type);

    return {
      zone_unit_id: matched.zone_unit_id,
      zone_name: matched.unit_name,
      zone_type: matched.unit_type,
      analysis_type: type,
      total_pct: result.total_pct,
      suitability_level: result.suitability_level,
      criteria_breakdown: result.criteria_breakdown,
    };
  }

  /**
   * Barangays, zoning classes, mangrove species and hazards named in the question or answer, taken only
   * from TerraSpec's own lists (at most 8).
   */
  async entities(prompt: string, answer: string): Promise<ChatEntity[]> {
    const text = `${prompt} ${answer}`;
    const entities: ChatEntity[] = [];

    for (const zone of await this.zones()) {
      if (mentions(text, zone.unit_name)) {
        entities.push({ type: "barangay", value: zone.unit_name });
      }
    }

    // Zoning classes of the Integrated Zoning Map, by name (e.g. "General Commercial")
    for (const [code, label] of Object.entries(SUITABILITY_CONFIG.constraint_labels)) {
      if (code === "flood_very_high" || code === "landslide_high") {
        continue;
      }
      if (mentions(text, label.split("/")[0].trim())) {
        entities.push({ type: "zone", value: label });
      }
    }

    for (const species of await this.data.mangroveSpecies()) {
      if (mentions(text, species.local_name)) {
        entities.push({ type: "species", value: species.local_name });
      }
    }

    // Substring match on purpose, so "flooding" and "landslides" count
    const lowered = asciiLower(text);
    for (const hazard of HAZARDS) {
      if (lowered.includes(asciiLower(hazard))) {
        entities.push({ type: "hazard", value: hazard });
      }
    }

    const seen = new Set<string>();

    return entities
      .filter((entity) => {
        const key = `${entity.type}\u0000${entity.value}`;
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);

        return true;
      })
      .slice(0, 8);
  }

  /** Plain-prose narrative for a report, always ending with the required disclaimer. */
  narrative(text: string): string {
    const narrative = phpTrim(text.replaceAll("*", ""));

    if (narrative === "" || narrative.includes(NARRATIVE_DISCLAIMER)) {
      return narrative;
    }

    return `${narrative} ${NARRATIVE_DISCLAIMER}`;
  }

  /**
   * Every barangay, by zone_unit_id. Laravel reads them without ORDER BY (physical row order, which is
   * undefined); zone_unit_id is the port's stable order, as in Ruling R8.
   */
  private async zones(): Promise<ZoneWithData[]> {
    return [...(await this.data.zonesWithRelations())].sort((a, b) => a.zone_unit_id - b.zone_unit_id);
  }
}
