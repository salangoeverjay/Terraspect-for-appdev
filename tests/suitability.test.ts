import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { levelFor, scoreBarangay, weightsAreValid } from "@/lib/suitability";

describe("levelFor", () => {
  it("uses the 75 / 50 / 25 cut-offs", () => {
    expect(levelFor(0.75)).toBe("Highly Suitable");
    expect(levelFor(0.7499)).toBe("Moderately Suitable");
    expect(levelFor(0.5)).toBe("Moderately Suitable");
    expect(levelFor(0.25)).toBe("Low Suitability");
    expect(levelFor(0.2499)).toBe("Not Suitable");
    expect(levelFor(0)).toBe("Not Suitable");
  });
});

describe("scoreBarangay", () => {
  const criteria = [
    { criterionId: 1, name: "Flood Risk", weight: 0.6, score: 0.5 },
    { criterionId: 2, name: "Slope Suitability", weight: 0.4, score: 1 },
  ];

  it("adds up weight × score", () => {
    const result = scoreBarangay(criteria, false);
    expect(result.score).toBe(0.7);
    expect(result.percent).toBe(70);
    expect(result.level).toBe("Moderately Suitable");
    expect(result.breakdown.map((b) => b.weighted)).toEqual([0.3, 0.4]);
  });

  it("forces a constrained barangay to 0 and Not Suitable", () => {
    const result = scoreBarangay(criteria, true);
    expect(result.score).toBe(0);
    expect(result.level).toBe("Not Suitable");
  });
});

describe("weightsAreValid", () => {
  it("accepts weights that total 1.00", () => {
    expect(weightsAreValid([0.25, 0.2, 0.1, 0.25, 0.15, 0.05, 0])).toBe(true);
  });

  it("rejects totals other than 1.00, negatives and blanks", () => {
    expect(weightsAreValid([0.5, 0.4])).toBe(false);
    expect(weightsAreValid([1.2, -0.2])).toBe(false);
    expect(weightsAreValid([Number.NaN, 1])).toBe(false);
  });
});

describe("parity with the TerraSpec Laravel engine", () => {
  const exported = JSON.parse(readFileSync("data/terraspec-export.json", "utf8"));
  const keys: Record<string, string> = {
    "Flood Risk": "flood",
    "Slope Suitability": "slope",
    "Liquefaction Risk": "liquefaction",
    "Population Density": "population",
    "Market Saturation": "saturation",
    "Soil Suitability": "soil",
    "Zoning Compliance": "zoning",
  };

  it("reproduces all 162 TerraSpec results within 0.1 percentage points", () => {
    for (const a of exported.assessments) {
      const criteria = exported.criteria.map((c: Record<string, string | number>) => ({
        criterionId: Number(c.criteria_id),
        name: String(c.criteria_name),
        weight: Number(c[`${a.land_use}_weight`]),
        score: a.scores[keys[String(c.criteria_name)]],
      }));
      const result = scoreBarangay(criteria, a.excluded);
      expect(Math.abs(result.percent - a.total_pct)).toBeLessThanOrEqual(0.1);
      expect(result.level).toBe(a.level);
    }
    expect(exported.assessments).toHaveLength(162);
  });
});
