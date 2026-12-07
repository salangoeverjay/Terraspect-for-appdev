/**
 * Port of App\Http\Controllers\ReforestationController (index, sites, match, report, pdf data) and
 * App\Services\ReforestationSiteValidationService. Make one service per request: it holds one study area.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { MangroveRecommendationService, type MangroveRecommendation } from "@/lib/core/mangrove";
import { decimalString, phpRound, toFloat } from "@/lib/core/php";
import { ReforestationStudyArea } from "@/lib/core/study-area";
import { SuitabilityScoreService } from "@/lib/core/suitability-score";
import type { ReforestationSite, ZoneUnit } from "@/lib/core/types";
import {
  createSupabaseReforestationSource,
  type ReforestationSource,
  type SiteWithZone,
  type ZoneRestrictionRow,
} from "./data";
import { dateTimeString, percentText, planTimestamp } from "./format";

export const SITE_STATUSES = ["rehabilitated", "adopted", "proposed"] as const;
export const PLANTED_STATUSES = ["rehabilitated", "adopted"] as const;

/** Laravel's `abort(status, message)` / `findOrFail`: the route turns it into `{"message": ...}`. */
export class ReforestationHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type ZoneInfo = {
  zone_unit_id: number;
  unit_name: string;
  unit_type: string;
  total_area_ha: string;
  settlement_tier: string;
  dominant_soil_type: string | null;
  dominant_slope_class: string | null;
  land_capability_class: string | null;
  elevation_min: number;
  elevation_max: number;
  salinity_level: string;
};

/** A site as the validation lists it: the casts of the PHP model (floats), not the DB's numeric strings. */
export type SiteRow = {
  id: number;
  name: string;
  status: string;
  year: number | null;
  adopter: string | null;
  area_ha: number;
  barangay: string;
  zone_unit_id: number;
  mangrove_zone_share: number;
  other_zone_share: number;
  unzoned_share: number;
  zoning_agrees: boolean;
  terrestrial_pct: number;
  terrestrial_level: string;
  terrestrial_excluded: boolean;
};

export type SiteValidation = {
  summary: Record<string, unknown>;
  sites: SiteRow[];
  checks: Record<string, Record<string, unknown>>;
};

/** A site with the numeric fields PHP casts (year int, area and shares float). */
export type CastSite = Omit<ReforestationSite, "area_ha" | "mangrove_zone_share" | "other_zone_share" | "unzoned_share"> & {
  area_ha: number;
  mangrove_zone_share: number;
  other_zone_share: number;
  unzoned_share: number;
};

export type ReforestationPlan = {
  zone: ZoneInfo;
  mangrove: MangroveRecommendation;
  sites: CastSite[];
  restrictions: ZoneRestrictionRow[];
  generatedAt: string;
};

function castSite(site: ReforestationSite): CastSite {
  return {
    ...site,
    year: site.year === null ? null : Number(site.year),
    area_ha: toFloat(site.area_ha),
    mangrove_zone_share: toFloat(site.mangrove_zone_share),
    other_zone_share: toFloat(site.other_zone_share),
    unzoned_share: toFloat(site.unzoned_share),
    distance_to_boundary_m: Number(site.distance_to_boundary_m),
  };
}

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

type CastSiteWithZone = CastSite & { zone: ZoneUnit };

export class ReforestationService {
  private readonly source: ReforestationSource;

  private readonly studyArea: ReforestationStudyArea;

  private readonly scorer: SuitabilityScoreService;

  private readonly mangroves: MangroveRecommendationService;

  constructor(input: SupabaseClient | ReforestationSource) {
    this.source =
      typeof (input as SupabaseClient).auth === "object"
        ? createSupabaseReforestationSource(input as SupabaseClient)
        : (input as ReforestationSource);
    this.studyArea = new ReforestationStudyArea(this.source);
    this.scorer = new SuitabilityScoreService(this.source, this.studyArea);
    this.mangroves = new MangroveRecommendationService(this.source);
  }

  /** GET /reforestation */
  async index() {
    const zones = await this.studyArea.zones();

    return {
      zones: zones.map((zone) => this.zoneInfo(zone)),
      study_area: { barangays: await this.studyArea.names(), note: await this.studyArea.description() },
    };
  }

  /** GET /reforestation/sites */
  async siteValidation(): Promise<SiteValidation> {
    const sites: CastSiteWithZone[] = (await this.source.sitesWithZones()).map((site) => ({ ...castSite(site), zone: site.zone }));

    const barangays = new Map<number, Pick<SiteRow, "terrestrial_pct" | "terrestrial_level" | "terrestrial_excluded">>();
    for (const { zone } of sites) {
      const zoneId = Number(zone.zone_unit_id);
      if (!barangays.has(zoneId)) {
        const result = await this.scorer.calculate(zone, "reforestation");
        barangays.set(zoneId, {
          terrestrial_pct: result.total_pct,
          terrestrial_level: result.suitability_level,
          terrestrial_excluded: Boolean(result.constraint?.excluded ?? false),
        });
      }
    }

    const rows: SiteRow[] = sites.map((site) => ({
      id: site.id,
      name: site.name,
      status: site.status,
      year: site.year,
      adopter: site.adopter,
      area_ha: site.area_ha,
      barangay: site.zone.unit_name,
      zone_unit_id: Number(site.zone_unit_id),
      mangrove_zone_share: site.mangrove_zone_share,
      other_zone_share: site.other_zone_share,
      unzoned_share: site.unzoned_share,
      zoning_agrees: site.other_zone_share < 0.05,
      ...barangays.get(Number(site.zone_unit_id))!,
    }));

    return { summary: this.summary(sites), sites: rows, checks: this.checks(rows) };
  }

  /** GET /reforestation/{id}/match */
  async match(id: number) {
    const zone = await this.studyAreaZone(id);

    return {
      zone: this.zoneInfo(zone),
      mangrove: await this.mangroves.forZone(zone),
      restrictions: await this.source.restrictions(zone.zone_unit_id),
    };
  }

  /** GET /reforestation/{id}/report */
  async report(id: number, now: Date = new Date()) {
    const zone = await this.studyAreaZone(id);
    const mangrove = await this.mangroves.forZone(zone);
    const restrictions = await this.source.restrictions(zone.zone_unit_id);

    return {
      report_type: "Reforestation Plan",
      generated_at: dateTimeString(now),
      zone: this.zoneInfo(zone),
      summary: {
        species_count: mangrove.species.length,
        tidal_zone_count: mangrove.zones.length,
        conservation_priority_count: mangrove.conservation_priority.length,
        restriction_count: restrictions.length,
      },
      mangrove,
      restrictions,
    };
  }

  /** The data of the PDF view (`pdf.reforestation-plan`), for the print page. */
  async plan(id: number, now: Date = new Date()): Promise<ReforestationPlan> {
    const zone = await this.studyAreaZone(id);
    const mangrove = await this.mangroves.forZone(zone);
    const sites = (await this.source.sitesWithZones())
      .filter((site) => Number(site.zone_unit_id) === Number(zone.zone_unit_id))
      .map(({ zone: _zone, ...site }) => {
        void _zone;

        return castSite(site);
      });

    return {
      zone: this.zoneInfo(zone),
      mangrove,
      sites,
      restrictions: await this.source.restrictions(zone.zone_unit_id),
      generatedAt: planTimestamp(now),
    };
  }

  private zoneInfo(zone: ZoneUnit): ZoneInfo {
    return {
      zone_unit_id: zone.zone_unit_id,
      unit_name: zone.unit_name,
      unit_type: zone.unit_type,
      total_area_ha: decimalString(zone.total_area_ha, 2),
      settlement_tier: zone.settlement_tier,
      dominant_soil_type: zone.dominant_soil_type,
      dominant_slope_class: zone.dominant_slope_class,
      land_capability_class: zone.land_capability_class,
      elevation_min: zone.elevation_min,
      elevation_max: zone.elevation_max,
      salinity_level: zone.salinity_level,
    };
  }

  /** A barangay of the study area; any other is refused with 422 (its data is not verified). */
  private async studyAreaZone(id: number): Promise<ZoneUnit> {
    const zone = await this.source.zone(id);
    if (!zone) {
      throw new ReforestationHttpError(404, `No query results for model [App\\Models\\ZoneUnit] ${id}`);
    }

    if (!(await this.studyArea.contains(Number(zone.zone_unit_id)))) {
      throw new ReforestationHttpError(
        422,
        `${zone.unit_name} is outside the reforestation study area. ${await this.studyArea.description()}`,
      );
    }

    return zone;
  }

  private summary(all: CastSiteWithZone[]): Record<string, unknown> {
    const planted = all.filter((site) => (PLANTED_STATUSES as readonly string[]).includes(site.status));
    const area = (list: CastSite[]) => phpRound(sum(list.map((site) => site.area_ha)), 2);

    const byBarangay = new Map<string, CastSiteWithZone[]>();
    for (const site of all) {
      byBarangay.set(site.zone.unit_name, [...(byBarangay.get(site.zone.unit_name) ?? []), site]);
    }

    return {
      site_count: all.length,
      total_ha: area(all),
      planted: { count: planted.length, area_ha: area(planted), statuses: [...PLANTED_STATUSES] },
      by_status: Object.fromEntries(
        SITE_STATUSES.map((status) => {
          const group = all.filter((site) => site.status === status);

          return [status, { count: group.length, area_ha: area(group) }];
        }),
      ),
      by_barangay: [...byBarangay.entries()].map(([barangay, group]) => ({ barangay, count: group.length, area_ha: area(group) })),
      source: "Mangrove Reforestation and Rehabilitation (KML); barangay = containing or nearest PSA 2023 boundary",
    };
  }

  /** Area-weighted agreement of TerraSpec's results with the actual sites. */
  private checks(rows: SiteRow[]): Record<string, Record<string, unknown>> {
    const total = Math.max(sum(rows.map((row) => row.area_ha)), 0.0001);
    const share = (test: (row: SiteRow) => boolean) => phpRound(sum(rows.filter(test).map((row) => row.area_ha)) / total, 4);

    const zoning = share((row) => row.zoning_agrees);
    const excluded = share((row) => row.terrestrial_excluded);
    const inMangroveZone = phpRound(sum(rows.map((row) => row.area_ha * row.mangrove_zone_share)) / total, 4);
    const seaward = phpRound(sum(rows.map((row) => row.area_ha * row.unzoned_share)) / total, 4);
    const other = Math.max(1 - inMangroveZone - seaward, 0);

    return {
      zoning: {
        label: "Zoning agreement",
        agreement: zoning,
        detail: `${percentText(inMangroveZone * 100)}% of the site area is in the Mangrove sub-zone and ${percentText(seaward * 100)}% is seaward of the zoning map (intertidal); ${percentText(other * 100)}% falls in other land-use zones.`,
      },
      terrestrial: {
        label: "Terrestrial AHP-WLC model",
        agreement: null,
        excluded_share: excluded,
        detail: `${percentText(excluded * 100)}% of the site area is in barangays the terrestrial reforestation model excludes, because their land is mostly mangrove or built-up zones. This is by design (mangroves are assessed separately), so the AHP-WLC score cannot rank mangrove sites; mangrove species are recommended by tidal zone instead.`,
      },
    };
  }
}
