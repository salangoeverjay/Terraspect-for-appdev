export const LAND_USES = ["commercial", "residential", "industrial", "agricultural", "reforestation"] as const;

export type LandUse = (typeof LAND_USES)[number];

export const LAND_USE_LABELS: Record<LandUse, string> = {
  commercial: "Commercial",
  residential: "Residential",
  industrial: "Industrial",
  agricultural: "Agricultural",
  reforestation: "Reforestation",
};

/** Reads a land use from a query string value, falling back to commercial. */
export function parseLandUse(value: string | string[] | undefined): LandUse {
  const candidate = Array.isArray(value) ? value[0] : value;
  return LAND_USES.includes(candidate as LandUse) ? (candidate as LandUse) : "commercial";
}
