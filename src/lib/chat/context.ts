/**
 * Port of App\Services\TerraSpecContextService: the TERRASPEC DATA block of the assistant's system
 * prompt (city overview, current AHP weights, allowed uses, principal-zone land, live rankings, zoning,
 * restrictions, hazards, mangrove species, elevation and salinity).
 */
import { MANGROVE_CATEGORIES, MANGROVE_TIDAL_ZONES } from "@/lib/core/mangrove";
import { phpRound, toFloat } from "@/lib/core/php";
import type { ReforestationStudyArea } from "@/lib/core/study-area";
import { SUITABILITY_CONFIG } from "@/lib/core/suitability-config";
import { weightForType, type SuitabilityScoreService } from "@/lib/core/suitability-score";
import type { ZoneZoningData } from "@/lib/core/types";
import type { ChatData } from "./data";
import { numberFormat, phpString, ucfirst } from "./php-text";

const TYPES = ["commercial", "residential", "industrial", "agricultural", "reforestation"] as const;

const label = (code: string): string => (Object.hasOwn(SUITABILITY_CONFIG.constraint_labels, code) ? SUITABILITY_CONFIG.constraint_labels[code] : code);

const category = (code: string): string => (Object.hasOwn(MANGROVE_CATEGORIES, code) ? MANGROVE_CATEGORIES[code] : code);

export class TerraSpecContextService {
  constructor(
    private readonly data: ChatData,
    private readonly studyArea: ReforestationStudyArea,
    private readonly scorer: SuitabilityScoreService,
  ) {}

  async build(): Promise<string> {
    const sections = [
      await this.buildCityOverview(),
      await this.buildCriteriaWeights(),
      this.buildAllowedUses(),
      await this.buildPrincipalZoneLand(),
      await this.buildSuitabilityRankings(),
      await this.buildZoningByBarangay(),
      await this.buildEnvironmentalRestrictions(),
      await this.buildHazardZones(),
      await this.buildTreeSpecies(),
      await this.buildZoneElevationSalinity(),
    ];

    return sections.filter((section) => section !== "").join("\n\n");
  }

  private async buildCityOverview(): Promise<string> {
    const zones = await this.data.zonesWithRelations();
    const total = zones.length;
    const urban = zones.filter((zone) => zone.unit_type === "Urban").length;
    const rural = zones.filter((zone) => zone.unit_type === "Rural").length;

    return (
      "PANABO CITY — Land Suitability Reference Data\n" +
      `Coverage: ${total} barangays (${urban} Urban, ${rural} Rural)\n` +
      "Method: CLUP development-constraint step, then AHP-Weighted Linear Combination (7 criteria); compared with AHP-TOPSIS, EWM-WLC and EWM-TOPSIS\n" +
      "Criteria: Flood Risk, Slope, Soil, Liquefaction, Population Density, Market Saturation, Zoning Compliance\n" +
      "Note: the scores below are computed live from the current AHP weights set by the LGU; they are decision support only."
    );
  }

  /** The AHP weights the LGU has set, the same ones every score on screen uses. */
  private async buildCriteriaWeights(): Promise<string> {
    const criteria = await this.data.criteria();

    if (criteria.length === 0) {
      return "";
    }

    const lines = ["=== CURRENT AHP CRITERIA WEIGHTS (set by the LGU in Admin; the weights of each land use sum to 100%) ==="];
    for (const type of TYPES) {
      const weights = criteria.map((criterion) => `${criterion.criteria_name} ${phpString(phpRound(weightForType(criterion, type) * 100))}%`);
      lines.push(`${ucfirst(type)}: ${weights.join(", ")}`);
    }

    return lines.join("\n");
  }

  /**
   * Which zoning classes TerraSpec treats as allowing each use (its zoning-compliance values) and which it
   * removes before scoring, plus the kinds of building that belong to each use.
   */
  private buildAllowedUses(): string {
    const lines = [
      "=== WHAT TERRASPEC ALLOWS WHERE (provisional: based on the HLURB model zoning ordinance, NOT the Panabo Zoning Ordinance text) ===",
      "Kinds of building and the TerraSpec land use they fall under:",
      "- houses, subdivisions and apartments: residential",
      "- stores, malls, markets, restaurants, hotels and offices: commercial",
      "- factories, warehouses and storage: industrial",
      "- farms and plantations: agricultural",
      "- tree planting: reforestation (mangrove sites)",
      "- schools, hospitals and government buildings: General Institutional zone (TerraSpec has no institutional suitability score)",
      "- resorts and tourism businesses: Tourism zone (TerraSpec has no tourism suitability score)",
      "TerraSpec has no partly-compatible values for institutional or tourism use: do not say they fit any zone other than their own.",
      "Zoning compliance per use (1.0 = principal use; lower = partly compatible; a zone not listed scores 0):",
    ];

    for (const [type, values] of Object.entries(SUITABILITY_CONFIG.zoning_compatibility)) {
      const entries = Object.entries(values);
      const principal = entries
        .filter(([, value]) => value >= 1.0)
        .map(([code]) => label(code))
        .join(", ");
      const partial = entries
        .filter(([, value]) => value < 1.0)
        .map(([code, value]) => `${label(code)} ${phpString(value)}`)
        .join(", ");
      lines.push(`- ${ucfirst(type)}: principal in ${principal}${partial !== "" ? `; partly compatible: ${partial}` : ""}`);
    }

    lines.push("Land removed before scoring (development constraints, CLUP 2020-2029):");
    for (const [type, rule] of Object.entries(SUITABILITY_CONFIG.constraints)) {
      const excluded = (rule.zoning ?? []).map(label);
      if (rule.flood_very_high ?? false) {
        excluded.push("very high flood land");
      }
      if (rule.landslide_high ?? false) {
        excluded.push("high landslide land");
      }
      lines.push(`- excluded for ${type}: ${excluded.join(", ")}`);
    }

    return lines.join("\n");
  }

  /**
   * For each kind of building, the barangays with the most land in its principal zones, and how much of
   * that land lies outside very high flood and high landslide areas (MGB 2020).
   */
  private async buildPrincipalZoneLand(): Promise<string> {
    const uses: Array<[string, string[]]> = [
      ["Residential (houses)", ["GR", "R-1"]],
      ["Commercial (stores, malls, offices)", ["C", "GC"]],
      ["Industrial (factories, warehouses)", ["I"]],
      ["Institutional (schools, hospitals, government)", ["INS"]],
      ["Tourism (resorts)", ["TZ"]],
    ];
    const zones = await this.data.zonesWithRelations();
    const names = new Map(zones.map((zone) => [zone.zone_unit_id, zone.unit_name]));
    // ZoneZoningData::get(): every zoning row, in row (id) order
    const rows: ZoneZoningData[] = zones.flatMap((zone) => zone.zoning_data).sort((a, b) => a.id - b.id);

    if (rows.length === 0) {
      return "";
    }

    const lines = [
      "=== LAND IN EACH USE'S PRINCIPAL ZONES, PER BARANGAY (top 8 by land outside very high flood and high landslide; digitized Integrated Zoning Map 2020-2029 and MGB 2020 hazard maps) ===",
    ];

    for (const [use, codes] of uses) {
      const groups = new Map<number, ZoneZoningData[]>();
      for (const row of rows.filter((r) => codes.includes(r.zoning_code))) {
        groups.set(row.zone_unit_id, [...(groups.get(row.zone_unit_id) ?? []), row]);
      }

      // sortByDesc is stable: ties keep the order in which the barangays first appear
      const perBarangay = [...groups.entries()]
        .map(([zoneUnitId, group]) => ({
          name: names.get(zoneUnitId) ?? "",
          zoned: group.reduce((sum, r) => sum + toFloat(r.area_ha), 0),
          safe: group.reduce((sum, r) => sum + Math.max(0, toFloat(r.area_ha) - toFloat(r.flood_very_high_ha) - toFloat(r.landslide_high_ha)), 0),
        }))
        .sort((a, b) => b.safe - a.safe);

      if (perBarangay.length === 0) {
        continue;
      }

      const zoneNames = codes.map(label).join(" + ");
      const zonedTotal = perBarangay.reduce((sum, b) => sum + b.zoned, 0);
      const safeTotal = perBarangay.reduce((sum, b) => sum + b.safe, 0);
      lines.push(
        `${use}, zones ${zoneNames}: city total ${numberFormat(zonedTotal, 1)} ha zoned, ${numberFormat(safeTotal, 1)} ha outside very high flood and high landslide`,
      );
      for (const b of perBarangay.slice(0, 8)) {
        lines.push(`- ${b.name}: ${numberFormat(b.zoned, 1)} ha zoned, ${numberFormat(b.safe, 1)} ha outside very high flood and high landslide`);
      }
    }

    return lines.join("\n");
  }

  private async buildSuitabilityRankings(): Promise<string> {
    const lines: string[] = [];

    // Computed live from the current weights, the same scores the rankings page shows
    for (const type of TYPES) {
      const results = await this.scorer.calculateAll(type);

      if (results.length === 0) {
        continue;
      }

      const avg = phpRound((results.reduce((sum, r) => sum + r.total_score, 0) / results.length) * 100, 1);
      lines.push(`=== ${type.toUpperCase()} SUITABILITY (avg: ${phpString(avg)}%) ===`);
      if (this.studyArea.appliesTo(type)) {
        lines.push(await this.studyArea.description());
      }

      for (const result of results) {
        lines.push(`${result.rank}. ${result.zone.unit_name} (${result.zone.unit_type}) — ${phpString(result.total_pct)}% [${result.suitability_level}]`);
      }
    }

    return lines.length === 0 ? "=== SUITABILITY RANKINGS ===\nNo ranking data available." : lines.join("\n");
  }

  private async buildZoningByBarangay(): Promise<string> {
    const zones = await this.data.zonesWithRelations();

    const lines = [
      "=== ZONING CLASSES PER BARANGAY (Integrated Zoning Map 2020-2029, digitized; ha and share of zoned area) ===",
      'Where given, "VH flood" and "high landslide" are the hectares of that zoning class inside MGB 2020 very high flood or high landslide susceptibility areas. A class listed without them has none.',
    ];
    for (const zone of zones) {
      const rows = zone.zoning_data.filter((r) => r.zoning_code !== "NONE").sort((a, b) => toFloat(b.area_ha) - toFloat(a.area_ha));
      const total = rows.reduce((sum, r) => sum + toFloat(r.area_ha), 0);
      if (total <= 0) {
        continue;
      }
      const parts = rows.map((r) => {
        const hazards = [
          toFloat(r.flood_very_high_ha) > 0 ? `VH flood ${numberFormat(toFloat(r.flood_very_high_ha), 1)} ha` : null,
          toFloat(r.landslide_high_ha) > 0 ? `high landslide ${numberFormat(toFloat(r.landslide_high_ha), 1)} ha` : null,
        ].filter((hazard): hazard is string => hazard !== null);

        return (
          `${label(r.zoning_code)} ${numberFormat(toFloat(r.area_ha), 1)} ha (${phpString(phpRound((100 * toFloat(r.area_ha)) / total))}%` +
          `${hazards.length > 0 ? `; ${hazards.join(", ")}` : ""})`
        );
      });
      lines.push(`${zone.unit_name}: ${parts.join(", ")}`);
    }

    // The two header lines count too, as in the PHP (count($lines) > 1), so the section always appears
    return lines.length > 1 ? lines.join("\n") : "";
  }

  private async buildEnvironmentalRestrictions(): Promise<string> {
    const restrictions = await this.data.restrictionsWithZones();

    if (restrictions.length === 0) {
      return "";
    }

    const lines = ["=== ENVIRONMENTAL RESTRICTIONS ==="];

    for (const r of restrictions) {
      const zones = [...r.zone_names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join(", ");
      lines.push(`[${r.restriction_type}] ${r.restriction_name} — ${r.zone_names.length} zone(s): ${zones}`);
      lines.push(`  Note: ${phpString(r.description)}`);
    }

    return lines.join("\n");
  }

  private async buildHazardZones(): Promise<string> {
    const zones = await this.data.zonesWithRelations();

    const lines = [
      "=== HAZARD DATA PER BARANGAY (ha) ===",
      "Flood: CLUP Table PF-19 (DENR-MGB XI 2020) High / Moderate / Low. Landslide: MGB 2020 landslide map within the PSA barangay boundary, High / Moderate. Liquefaction: CLUP Table PF-26 highly susceptible (HSA).",
      "Storm surge, drought and sea level rise per barangay are not loaded in TerraSpec yet: say so instead of guessing.",
    ];

    const f = (value: unknown) => numberFormat(toFloat(value), 1);
    for (const z of zones) {
      const h = z.hazard_data;
      if (!h) {
        continue;
      }

      lines.push(
        `- ${z.unit_name}: flood ${f(h.flood_high_ha)} / ${f(h.flood_moderate_ha)} / ${f(h.flood_low_ha)}; ` +
          `landslide ${f(h.landslide_high_ha)} / ${f(h.landslide_moderate_ha)}; liquefaction HSA ${f(h.liquefaction_hsa_ha)}`,
      );
    }

    return lines.join("\n");
  }

  private async buildTreeSpecies(): Promise<string> {
    const species = await this.data.mangroveSpecies();

    if (species.length === 0) {
      return "";
    }

    // The reforestation study covers mangrove sites, so only mangroves and associates are recommended
    const lines = [`=== MANGROVE SPECIES FOR REFORESTATION (true mangroves and associates only; source: ${species[0].source}) ===`];

    for (const [zone, zoneLabel] of Object.entries(MANGROVE_TIDAL_ZONES)) {
      for (const s of species.filter((row) => row.tidal_zone === zone)) {
        lines.push(
          `${s.local_name} (${s.scientific_name}, ${s.family}) — ${category(s.category)}, IUCN ${s.iucn_status}, ${s.habit}; zone: ${zoneLabel}. ${phpString(s.zone_note)}`,
        );
      }
    }
    lines.push(
      "Tidal zones follow general Philippine mangrove zonation; the tidal position of each site has not been surveyed, so do not assign species to a specific site.",
    );

    return lines.join("\n");
  }

  private async buildZoneElevationSalinity(): Promise<string> {
    const ids = await this.studyArea.zoneIds();
    const zones = (await this.data.zonesWithRelations()).filter((zone) => zone.elevation_min !== null && zone.elevation_min !== undefined && ids.includes(zone.zone_unit_id));

    if (zones.length === 0) {
      return "";
    }

    const lines = ["=== BARANGAY ELEVATION & SALINITY (for tree species matching, reforestation study area only) ==="];

    for (const z of zones) {
      lines.push(`${z.unit_name} (${z.unit_type}): elevation ${phpString(z.elevation_min)}–${phpString(z.elevation_max)}m, salinity ${phpString(z.salinity_level)}`);
    }

    return lines.join("\n");
  }
}
