/**
 * Port of App\Services\MangroveRecommendationService. Mangrove species to plant in the reforestation
 * study area: only true mangroves and mangrove associates (no terrestrial trees), grouped by the tidal
 * zone where each is generally planted.
 *
 * No per-site scores are produced: the sites' tidal position, substrate and salinity have not been
 * surveyed, so each site's zone (and therefore its species) must be confirmed in the field.
 */
import { resolveDataSource, type DataSourceInput } from "./supabase-data";
import type { MangroveDataSource, MangroveSpecies, ZoneUnit } from "./types";

/** MangroveSpecies::TIDAL_ZONES: seaward to landward, then brackish river banks and the back mangrove (associates). */
export const MANGROVE_TIDAL_ZONES: Readonly<Record<string, string>> = {
  seaward: "Seaward fringe (low intertidal, flooded every tide)",
  middle: "Middle intertidal (soft, deep mud; creek banks)",
  landward: "Landward (high intertidal, firmer ground, flooded less often)",
  riverine: "Brackish river banks and estuaries (lower salinity)",
  back_mangrove: "Back mangrove and beach margin (above most tides)",
};

/** MangroveSpecies::CATEGORIES. */
export const MANGROVE_CATEGORIES: Readonly<Record<string, string>> = {
  true_mangrove: "True mangrove",
  associate: "Mangrove associate",
};

export const PLANTING_RULES: readonly string[] = [
  "Plant each species only in its tidal zone; choose the zone from where the site floods at high and low tide.",
  "Do not plant Bakauan (Rhizophora) on exposed seaward fronts or open mudflats: seaward planting is where most mangrove projects fail. Use Miapi, Api-api or Pagatpat there.",
  "Plant Nypa and Padada only on brackish river banks with freshwater input, not on open saline flats.",
  "Plant associates (Malubago, Talisay, Apatot, Mangrove trumpet tree, Dungon-late) only on the back mangrove and beach margin, above most tides.",
  "Do not plant on seagrass beds or on mudflats that never supported mangroves; confirm past mangrove cover first.",
  "Mix species of the same zone instead of planting a single species.",
];

export const SITE_DATA_NEEDED: readonly string[] = [
  "Tidal position of each site (seaward, middle, landward or riverine), from high and low tide observation",
  "Substrate at each site (sandy, sandy mud, soft deep mud, firm), from a hand texture test",
  "Water salinity at each site (ppt), from a refractometer reading",
  "Past mangrove cover at each site (old imagery or local knowledge)",
];

/** IUCN statuses listed as conservation priorities. */
export const CONSERVATION_STATUSES: readonly string[] = ["Vulnerable", "Near threatened", "Endangered", "Critically endangered"];

export type MangroveSpeciesRow = {
  id: number;
  local_name: string;
  scientific_name: string;
  family: string;
  category: string;
  category_label: string;
  iucn_status: string;
  habit: string;
  tidal_zone: string;
  tidal_zone_label: string;
  zone_note: string | null;
};

export type MangroveZoneGroup = { key: string; label: string; species: MangroveSpeciesRow[] };

export type MangroveRecommendation = {
  barangay: string;
  zones: MangroveZoneGroup[];
  species: MangroveSpeciesRow[];
  conservation_priority: MangroveSpeciesRow[];
  adjacent_soil: { dominant: string | null; note: string };
  planting_rules: string[];
  site_data_needed: string[];
  source: string | null;
  zonation_note: string;
};

/** A label from a fixed list, only for its own keys (a DB value like "constructor" is not a label). */
const labelOf = (labels: Readonly<Record<string, string>>, key: string) => (Object.hasOwn(labels, key) ? labels[key] : key);

function speciesRow(species: MangroveSpecies): MangroveSpeciesRow {
  return {
    id: Number(species.id),
    local_name: species.local_name,
    scientific_name: species.scientific_name,
    family: species.family,
    category: species.category,
    category_label: labelOf(MANGROVE_CATEGORIES, species.category),
    iucn_status: species.iucn_status,
    habit: species.habit,
    tidal_zone: species.tidal_zone,
    tidal_zone_label: labelOf(MANGROVE_TIDAL_ZONES, species.tidal_zone),
    zone_note: species.zone_note,
  };
}

export class MangroveRecommendationService {
  static readonly PLANTING_RULES = PLANTING_RULES;

  static readonly SITE_DATA_NEEDED = SITE_DATA_NEEDED;

  private readonly data: MangroveDataSource;

  constructor(source: DataSourceInput<MangroveDataSource>) {
    this.data = resolveDataSource(source);
  }

  async forZone(zone: Pick<ZoneUnit, "unit_name" | "dominant_soil_type">): Promise<MangroveRecommendation> {
    const species = await this.data.mangroveSpecies();

    return {
      barangay: zone.unit_name,
      zones: Object.entries(MANGROVE_TIDAL_ZONES)
        .map(([key, label]) => ({ key, label, species: species.filter((s) => s.tidal_zone === key).map(speciesRow) }))
        .filter((group) => group.species.length > 0),
      species: species.map(speciesRow),
      conservation_priority: species.filter((s) => CONSERVATION_STATUSES.includes(s.iucn_status)).map(speciesRow),
      adjacent_soil: {
        dominant: zone.dominant_soil_type,
        note: "Soil series of the adjacent land (CLUP Table PF-9 / Map PF-7), not the tidal substrate of the sites.",
      },
      planting_rules: [...PLANTING_RULES],
      site_data_needed: [...SITE_DATA_NEEDED],
      source: species[0]?.source ?? null,
      zonation_note: "Tidal zones follow general Philippine mangrove zonation (e.g. Primavera et al., 2004); confirm each site's zone in the field.",
    };
  }
}
