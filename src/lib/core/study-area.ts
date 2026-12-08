/**
 * Port of App\Services\ReforestationStudyArea. The reforestation study area: only the barangays with at
 * least one mapped reforestation or mangrove site (rehabilitated, adopted or proposed). Other barangays
 * are left out of the reforestation analysis, map, AI context and reports (their data is kept, not
 * deleted). Other land uses still cover every barangay.
 *
 * The zones are read once per instance (like the PHP's memoised collection): make one per request.
 */
import { resolveDataSource, type DataSourceInput } from "./supabase-data";
import type { StudyAreaDataSource, ZoneUnit } from "./types";

export class ReforestationStudyArea {
  static readonly ANALYSIS_TYPE = "reforestation";

  private readonly data: StudyAreaDataSource;

  private zonesPromise: Promise<ZoneUnit[]> | null = null;

  constructor(source: DataSourceInput<StudyAreaDataSource>) {
    this.data = resolveDataSource(source);
  }

  appliesTo(analysisType: string | null | undefined): boolean {
    return analysisType === ReforestationStudyArea.ANALYSIS_TYPE;
  }

  /** Zones with at least one reforestation site, ordered by unit_name. */
  zones(): Promise<ZoneUnit[]> {
    this.zonesPromise ??= this.data.zonesWithReforestationSites();

    return this.zonesPromise;
  }

  async zoneIds(): Promise<number[]> {
    return (await this.zones()).map((zone) => Number(zone.zone_unit_id));
  }

  async names(): Promise<string[]> {
    return (await this.zones()).map((zone) => zone.unit_name);
  }

  async contains(zoneUnitId: number): Promise<boolean> {
    return (await this.zoneIds()).includes(zoneUnitId);
  }

  /** Whether a barangay is part of the analysis for this land use (always true except reforestation). */
  async includes(analysisType: string | null | undefined, zoneUnitId: number): Promise<boolean> {
    return !this.appliesTo(analysisType) || (await this.contains(zoneUnitId));
  }

  async description(): Promise<string> {
    const names = await this.names();

    return names.length === 0
      ? "No barangay has a mapped reforestation or mangrove site yet."
      : `Reforestation study area: ${names.join(" and ")} (barangays with mapped reforestation or mangrove sites, including proposed ones). Other barangays are not part of the reforestation study.`;
  }
}
