import { describe, expect, it } from "vitest";
import { AnalysisTypeDetector } from "@/lib/suitability/analysis-type-detector";

const detector = new AnalysisTypeDetector();

describe("AnalysisTypeDetector", () => {
  it.each([
    ["Where should we plant trees?", "reforestation"],
    ["Best site for mangroves", "reforestation"],
    ["best place for a grocery store", "commercial"],
    ["Where to build a WAREHOUSE", "industrial"],
    ["a new housing subdivision", "residential"],
    ["rice farms near the river", "agricultural"],
    ["restore the report", "commercial"],
    ["api-api planting", "reforestation"],
    ["power plant site", "industrial"],
    ["", "commercial"],
  ])("reads %j as %s", (question, type) => {
    expect(detector.detect(question)).toBe(type);
  });

  it("matches whole words only, with s/es plurals", () => {
    expect(detector.detect("the shops")).toBe("commercial");
    expect(detector.detect("homes")).toBe("residential");
    expect(detector.detect("homestead")).toBe("commercial");
    expect(detector.detect("passport office")).toBe("commercial");
  });
});
