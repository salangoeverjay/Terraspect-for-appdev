/**
 * Row types of the public tables (supabase/schema.sql, mirroring the Laravel tables) and the small
 * data-source interfaces the core services read through.
 *
 * `numeric` columns are typed `Numeric` (string from PGlite / node-postgres, number from supabase-js);
 * read them with `toFloat()` and format them like Laravel's decimal casts with `decimalString()` (core/php).
 * Timestamps are ISO strings (supabase-js) or Date objects (PGlite), hence `Timestamp`.
 */
import type { Numeric } from "./php";

export type { Numeric } from "./php";

export type Timestamp = string | Date | null;

/** The five land uses scored by the suitability analysis (the order Laravel's seeder and screens use). */
export const ANALYSIS_TYPES = ["commercial", "residential", "industrial", "agricultural", "reforestation"] as const;

export type AnalysisType = (typeof ANALYSIS_TYPES)[number];

export type SuitabilityLevel = "Highly Suitable" | "Moderately Suitable" | "Low Suitability" | "Not Suitable";

/** A barangay of Panabo City (zone_units). */
export type ZoneUnit = {
  zone_unit_id: number;
  unit_name: string;
  unit_type: string; // 'Urban' | 'Rural'
  total_area_ha: Numeric;
  population_2020: number;
  household_count: number;
  population_density: Numeric;
  avg_household_size: number;
  settlement_tier: string; // 'CBD' | 'Minor_Growth' | 'Emerging' | 'Satellite'
  saturation_index: Numeric;
  dominant_soil_type: string | null;
  dominant_slope_class: string | null; // '0-8' | '8-18' | '18-30' | '30-50' | '50+'
  land_capability_class: string | null; // A, B, C, D
  elevation_min: number;
  elevation_max: number;
  salinity_level: string;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

export type PopulationProjection = {
  projection_id: number;
  zone_unit_id: number;
  year: number;
  population: number;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

export type ZoneHazardData = {
  id: number;
  zone_unit_id: number;
  flood_high_ha: Numeric;
  flood_moderate_ha: Numeric;
  flood_low_ha: Numeric;
  flood_none_ha: Numeric;
  liquefaction_hsa_ha: Numeric;
  liquefaction_lsa_ha: Numeric;
  liquefaction_msa_ha: Numeric;
  liquefaction_none_ha: Numeric;
  landslide_high_ha: Numeric;
  landslide_moderate_ha: Numeric;
  storm_surge_high_ha: Numeric;
  storm_surge_moderate_ha: Numeric;
  storm_surge_low_ha: Numeric;
  has_flood: boolean;
  has_landslide: boolean;
  has_storm_surge: boolean | null;
  has_drought: boolean | null;
  has_sea_level_rise: boolean | null;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

export type ZoneSoilData = {
  id: number;
  zone_unit_id: number;
  cabangan_clay_loam_ha: Numeric;
  camasan_sandy_clay_loam_ha: Numeric;
  matina_clay_loam_ha: Numeric;
  san_manuel_silty_clay_loam_ha: Numeric;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

/** Zoning class area of a barangay ('NONE' is the unzoned remainder). */
export type ZoneZoningData = {
  id: number;
  zone_unit_id: number;
  zoning_code: string;
  area_ha: Numeric;
  flood_very_high_ha: Numeric;
  landslide_high_ha: Numeric;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

/** One suitability criterion with its AHP weight per land use (suitability_criteria). */
export type SuitabilityCriterion = {
  criteria_id: number;
  criteria_name: string;
  default_weight: Numeric;
  commercial_weight: Numeric;
  residential_weight: Numeric;
  industrial_weight: Numeric;
  agricultural_weight: Numeric;
  reforestation_weight: Numeric;
  description: string | null;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

export type StoredBreakdownEntry = { score: number; weight: number; weighted: number };

export type SuitabilityAnalysis = {
  analysis_id: number;
  zone_unit_id: number;
  user_id: string | null;
  analysis_type: string;
  use_subtype: string | null;
  flood_score: Numeric;
  slope_score: Numeric;
  soil_score: Numeric;
  population_score: Numeric;
  saturation_score: Numeric;
  liquefaction_score: Numeric;
  total_score: Numeric;
  suitability_level: string;
  criteria_breakdown: Record<string, StoredBreakdownEntry> | null;
  applied_weights: Record<string, number> | null;
  date_created: Timestamp;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

export type TreeSpecies = {
  species_id: number;
  common_name: string;
  scientific_name: string;
  soil_preference: string;
  elevation_range: string;
  temperature_range: string;
  salinity_level: string;
  suitability_notes: string | null;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

export type EnvironmentalRestriction = {
  restriction_id: number;
  restriction_name: string;
  restriction_type: string;
  description: string | null;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

export type ZoneRestriction = {
  id: number;
  restriction_id: number;
  zone_unit_id: number;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

export type ReportStatus = "Draft" | "Review" | "Final" | "Archived";

export type Report = {
  id: number;
  report_type: string;
  analysis_type: string | null;
  barangay: string | null;
  zone_unit_id: number | null;
  generated_by: string | null;
  status: ReportStatus;
  sections: unknown;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

export type ReforestationSite = {
  id: number;
  zone_unit_id: number;
  name: string;
  site_type: string;
  status: string; // rehabilitated, adopted, proposed
  year: number | null;
  adopter: string | null;
  area_ha: Numeric;
  mangrove_zone_share: Numeric;
  other_zone_share: Numeric;
  unzoned_share: Numeric;
  distance_to_boundary_m: number;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

export type MangroveSpecies = {
  id: number;
  list_order: number;
  local_name: string;
  scientific_name: string;
  family: string;
  category: string; // true_mangrove, associate
  iucn_status: string;
  habit: string;
  tidal_zone: string; // seaward, middle, landward, riverine, back_mangrove
  zone_note: string | null;
  source: string;
  created_at?: Timestamp;
  updated_at?: Timestamp;
};

/** The relations SuitabilityScoreService loads on a zone (Laravel's hazardData, soilData, zoningData). */
export type ZoneRelations = {
  hazard_data: ZoneHazardData | null;
  soil_data: ZoneSoilData | null;
  /** Ordered by id (insertion order), like the Laravel relation read from the same table. */
  zoning_data: ZoneZoningData[];
};

export type ZoneWithData = ZoneUnit & ZoneRelations;

/** Reads SuitabilityScoreService needs. `createSupabaseCoreData()` (core/supabase-data) implements it. */
export interface SuitabilityDataSource {
  /** Every criterion, ordered by criteria_id. */
  criteria(): Promise<SuitabilityCriterion[]>;
  /** Zones that have hazard data, with their relations, ordered by zone_unit_id; only `zoneUnitIds` when given. */
  zonesWithData(options?: { zoneUnitIds?: number[] }): Promise<ZoneWithData[]>;
  /** The relations of one zone (hazard_data null when it has none). */
  zoneRelations(zoneUnitId: number): Promise<ZoneRelations>;
}

/** Reads ReforestationStudyArea needs. */
export interface StudyAreaDataSource {
  /** Zones with at least one reforestation site, ordered by unit_name. */
  zonesWithReforestationSites(): Promise<ZoneUnit[]>;
}

/** Reads MangroveRecommendationService needs. */
export interface MangroveDataSource {
  /** Every mangrove species, ordered by list_order. */
  mangroveSpecies(): Promise<MangroveSpecies[]>;
}

export type CoreDataSource = SuitabilityDataSource & StudyAreaDataSource & MangroveDataSource;
