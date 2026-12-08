/**
 * Port of laravel/config/suitability.php: constraints (CLUP 2020-2029 sieve) and zoning compatibility
 * for the constraint-masked AHP weighted linear combination. Same keys and values as the PHP config.
 *
 * Codes: PA Production Agricultural (SAFDZ/NPAAAD), FR Forest Reserve, MG Mangrove, QZ Quarry,
 * GR General Residential, R-1 Residential-1, C Commercial (C-2/C-3), GC General Commercial,
 * AI Agri-Industrial, I Industrial (I-1/I-2/I-3), INS Institutional, TZ Tourism, PRC Parks/Cemetery,
 * BG Buffer/Greenbelt, UTS Utilities/Transport.
 */
import type { AnalysisType, SuitabilityLevel } from "./types";

export type SuitabilityClass = { level: SuitabilityLevel; min: number };

export type ConstraintRules = { zoning: readonly string[]; flood_very_high: boolean; landslide_high: boolean };

export type RestrictionStrictness = "protected" | "regulated";

export type SuitabilityConfig = {
  min_available_share: number;
  classes: readonly SuitabilityClass[];
  restriction_types: Readonly<Record<string, RestrictionStrictness>>;
  constraints: Readonly<Record<AnalysisType, ConstraintRules>>;
  constraint_labels: Readonly<Record<string, string>>;
  zoning_compatibility: Readonly<Record<AnalysisType, Readonly<Record<string, number>>>>;
};

const urbanConstraints: ConstraintRules = {
  zoning: ["PA", "FR", "MG", "QZ", "BG"],
  flood_very_high: true,
  landslide_high: true,
};

export const SUITABILITY_CONFIG: SuitabilityConfig = {
  min_available_share: 0.05,

  // Suitability classes of an AHP-WLC score (0-1), highest first: a score gets the first class whose minimum it reaches.
  classes: [
    { level: "Highly Suitable", min: 0.75 },
    { level: "Moderately Suitable", min: 0.5 },
    { level: "Low Suitability", min: 0.25 },
    { level: "Not Suitable", min: 0.0 },
  ],

  // "protected" = no development (counts as protected), "regulated" = development limited by the CLUP.
  restriction_types: {
    Mangrove: "protected",
    "Mangrove site": "protected",
    Forest: "protected",
    Buffer: "regulated",
    SAFDZ: "regulated",
    Ecological: "regulated",
    Hazard: "regulated",
  },

  constraints: {
    commercial: urbanConstraints,
    residential: urbanConstraints,
    industrial: urbanConstraints,
    agricultural: {
      zoning: ["FR", "MG", "BG", "QZ", "GR", "R-1", "C", "GC", "I", "INS", "UTS"],
      flood_very_high: false,
      landslide_high: false,
    },
    // Mangrove (intertidal) sites are assessed separately from terrestrial reforestation.
    reforestation: {
      zoning: ["MG", "GR", "R-1", "C", "GC", "I", "INS", "UTS", "TZ", "AI"],
      flood_very_high: false,
      landslide_high: false,
    },
  },

  constraint_labels: {
    PA: "Production Agricultural / SAFDZ",
    FR: "Forest Reserve",
    MG: "Mangrove",
    QZ: "Quarry",
    BG: "Buffer / Greenbelt",
    GR: "General Residential",
    "R-1": "Residential-1",
    C: "Commercial",
    GC: "General Commercial",
    AI: "Agri-Industrial",
    I: "Industrial",
    INS: "Institutional",
    TZ: "Tourism",
    PRC: "Parks / Cemetery",
    UTS: "Utilities / Transport",
    flood_very_high: "Very high flood susceptibility",
    landslide_high: "High landslide susceptibility",
  },

  // 0-1: how far each zoning class permits the analysis type (1 = principal use).
  zoning_compatibility: {
    commercial: { C: 1.0, GC: 1.0, TZ: 0.6, GR: 0.6, UTS: 0.5, "R-1": 0.3, I: 0.3, AI: 0.3, INS: 0.3, PRC: 0.2, PA: 0.1 },
    residential: { GR: 1.0, "R-1": 1.0, C: 0.6, GC: 0.6, INS: 0.3, TZ: 0.3, UTS: 0.2, PA: 0.1, AI: 0.1 },
    industrial: { I: 1.0, AI: 0.8, UTS: 0.5, GC: 0.4, C: 0.2, PA: 0.1 },
    agricultural: { PA: 1.0, AI: 0.6, PRC: 0.2, TZ: 0.2 },
    reforestation: { FR: 1.0, BG: 1.0, PRC: 0.6, QZ: 0.5, PA: 0.4 },
  },
};
