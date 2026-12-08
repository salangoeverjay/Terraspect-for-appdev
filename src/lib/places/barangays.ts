/**
 * Port of App\Http\Controllers\BarangayProfileController: the zoning and hazard profile of each barangay
 * (zone unit): CLUP hazard tables, zoning class areas from the Integrated Zoning Map, restrictions and
 * suitability per land use.
 */
import { phpRound, toFloat, type Numeric } from "@/lib/core/php";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { SUITABILITY_CONFIG } from "@/lib/core/suitability-config";
import { SuitabilityScoreService } from "@/lib/core/suitability-score";
import { ANALYSIS_TYPES } from "@/lib/core/types";
import type { PlacesSource } from "./data";
import { modelNotFound, ok, routeNotFound, type JsonResult } from "./result";

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** GET /barangays */
export async function barangayIndex(source: PlacesSource): Promise<JsonResult> {
  const zones = await source.barangayList();

  return ok({
    data: zones.map((zone) => ({
      zone_unit_id: zone.zone_unit_id,
      unit_name: zone.unit_name,
      unit_type: zone.unit_type,
      settlement_tier: zone.settlement_tier,
      total_area_ha: toFloat(zone.total_area_ha),
    })),
  });
}

type HazardClasses = { source: string; total_ha: number; classes: { label: string; area_ha: number; share: number }[] };

/** Hazard classes in hectares with their share of the table's own total for this barangay. */
function classes(source: string, hectares: Record<string, Numeric>): HazardClasses {
  const entries = Object.entries(hectares);
  const total = sum(entries.map(([, ha]) => toFloat(ha)));

  return {
    source,
    total_ha: phpRound(total, 2),
    classes: entries.map(([label, ha]) => ({
      label,
      area_ha: toFloat(ha),
      share: total > 0 ? phpRound(toFloat(ha) / total, 4) : 0,
    })),
  };
}

/**
 * GET /barangays/{id}/profile. `idParam` is the raw path segment; `laravelPath` the path as Laravel saw it
 * (for the 404 of a non-numeric id, which Laravel's `whereNumber` constraint answers as an unknown route).
 */
export async function barangayProfile(source: PlacesSource, idParam: string, laravelPath: string): Promise<JsonResult> {
  if (!/^[0-9]+$/.test(idParam)) {
    return routeNotFound(laravelPath);
  }

  const id = Number(idParam);
  const zone = Number.isSafeInteger(id) ? await source.zoneProfile(id) : null;
  if (!zone) {
    return modelNotFound("ZoneUnit", Number.isSafeInteger(id) ? id : idParam);
  }

  const studyArea = new ReforestationStudyArea(source);
  const scorer = new SuitabilityScoreService(source, studyArea);
  const hazard = zone.hazard_data;
  const labels: Readonly<Record<string, string>> = SUITABILITY_CONFIG.constraint_labels;
  const label = (code: string) => (Object.hasOwn(labels, code) ? labels[code] : code);

  const zoningRows = zone.zoning_data.filter((row) => row.zoning_code !== "NONE");
  const zonedArea = sum(zoningRows.map((row) => toFloat(row.area_ha)));

  const criteria = await source.criteria();
  const suitability: Record<string, unknown> = {};
  for (const type of ANALYSIS_TYPES) {
    // Reforestation is assessed only in the study area (barangays with verified sites)
    if (!(await studyArea.includes(type, zone.zone_unit_id))) {
      suitability[type] = { outside_study_area: true, note: await studyArea.description() };

      continue;
    }

    const result = await scorer.calculate(zone, type, null, criteria);
    suitability[type] = {
      pct: result.total_pct,
      level: result.suitability_level,
      excluded: result.constraint?.excluded ?? false,
      available_area_ha: result.constraint?.available_area_ha ?? null,
      main_constraint: Object.keys(result.constraint?.reasons ?? {})[0] ?? null,
    };
  }

  const soil = zone.soil_data;

  return ok({
    data: {
      zone_unit_id: zone.zone_unit_id,
      unit_name: zone.unit_name,
      overview: {
        unit_type: zone.unit_type,
        settlement_tier: zone.settlement_tier,
        total_area_ha: toFloat(zone.total_area_ha),
        population_2020: zone.population_2020,
        household_count: zone.household_count,
        dominant_soil_type: zone.dominant_soil_type,
        dominant_slope_class: zone.dominant_slope_class,
        land_capability_class: zone.land_capability_class,
      },
      zoning: {
        source: "Integrated Zoning Map C.Y. 2020-2029 (digitized) within PSA 2023 barangay boundary",
        zoned_area_ha: phpRound(zonedArea, 2),
        unzoned_area_ha: phpRound(sum(zone.zoning_data.filter((row) => row.zoning_code === "NONE").map((row) => toFloat(row.area_ha))), 2),
        // Collection::sortByDesc is a stable sort
        classes: [...zoningRows]
          .sort((a, b) => toFloat(b.area_ha) - toFloat(a.area_ha))
          .map((row) => ({
            code: row.zoning_code,
            label: label(row.zoning_code),
            area_ha: toFloat(row.area_ha),
            share: zonedArea > 0 ? phpRound(toFloat(row.area_ha) / zonedArea, 4) : 0,
            flood_very_high_ha: toFloat(row.flood_very_high_ha),
            landslide_high_ha: toFloat(row.landslide_high_ha),
          })),
        mapped_flood_very_high_ha: phpRound(sum(zone.zoning_data.map((row) => toFloat(row.flood_very_high_ha))), 2),
        mapped_landslide_high_ha: phpRound(sum(zone.zoning_data.map((row) => toFloat(row.landslide_high_ha))), 2),
      },
      hazards: hazard
        ? {
            flood: classes("CLUP Table PF-19 (DENR-MGB XI, 2020)", {
              High: hazard.flood_high_ha,
              Moderate: hazard.flood_moderate_ha,
              Low: hazard.flood_low_ha,
              None: hazard.flood_none_ha,
            }),
            liquefaction: classes("CLUP Table PF-26 (MGB-XI and CDRRMO, 2020)", {
              "High (HSA)": hazard.liquefaction_hsa_ha,
              "Moderate (MSA)": hazard.liquefaction_msa_ha,
              "Low (LSA)": hazard.liquefaction_lsa_ha,
              None: hazard.liquefaction_none_ha,
            }),
            storm_surge: classes("CLUP Table PF-24", {
              High: hazard.storm_surge_high_ha,
              Moderate: hazard.storm_surge_moderate_ha,
              Low: hazard.storm_surge_low_ha,
            }),
            landslide: {
              source: "MGB 2020 landslide map within the PSA 2023 barangay boundary",
              high_ha: toFloat(hazard.landslide_high_ha),
              moderate_ha: toFloat(hazard.landslide_moderate_ha),
            },
            // true / false from verified data; null = no verified source loaded yet
            flags: {
              flood: hazard.has_flood ?? null,
              landslide: hazard.has_landslide ?? null,
              storm_surge: hazard.has_storm_surge ?? null,
              drought: hazard.has_drought ?? null,
              sea_level_rise: hazard.has_sea_level_rise ?? null,
            },
          }
        : null,
      soil: soil
        ? [
            ["Cabangan Clay Loam", soil.cabangan_clay_loam_ha],
            ["Camasan Sandy Clay Loam", soil.camasan_sandy_clay_loam_ha],
            ["Matina Clay Loam", soil.matina_clay_loam_ha],
            ["San Manuel Silty Clay Loam", soil.san_manuel_silty_clay_loam_ha],
          ]
            .map(([name, ha]) => ({ soil: name as string, area_ha: toFloat(ha) }))
            .filter((entry) => entry.area_ha > 0)
        : [],
      restrictions: zone.restrictions.map((restriction) => ({
        name: restriction.restriction_name,
        type: restriction.restriction_type,
        description: restriction.description,
      })),
      suitability,
      reforestation_sites: zone.reforestation_sites.map((site) => ({
        name: site.name,
        status: site.status,
        year: site.year == null ? null : Math.trunc(toFloat(site.year)),
        adopter: site.adopter,
        area_ha: toFloat(site.area_ha),
        mangrove_zone_share: toFloat(site.mangrove_zone_share),
      })),
    },
  });
}
