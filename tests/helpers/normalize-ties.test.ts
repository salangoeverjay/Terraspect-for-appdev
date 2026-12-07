import { describe, expect, it } from "vitest";
import { normalizeTies } from "./normalize-ties";

describe("normalizeTies", () => {
  it("sorts each run of equal scores by zone_unit_id and keeps the rank sequence by position", () => {
    const rows = [
      { rank: 1, zone_unit_id: 9, total_score: 0.8 },
      { rank: 2, zone_unit_id: 12, total_score: 0 },
      { rank: 3, zone_unit_id: 4, total_score: 0 },
      { rank: 4, zone_unit_id: 7, total_score: 0 },
    ];

    expect(normalizeTies(rows, "total_score")).toStrictEqual([
      { rank: 1, zone_unit_id: 9, total_score: 0.8 },
      { rank: 2, zone_unit_id: 4, total_score: 0 },
      { rank: 3, zone_unit_id: 7, total_score: 0 },
      { rank: 4, zone_unit_id: 12, total_score: 0 },
    ]);
    expect(rows[1].zone_unit_id).toBe(12);
  });

  it("only regroups adjacent equal scores", () => {
    const rows = [
      { zone_unit_id: 5, s: 1 },
      { zone_unit_id: 3, s: 2 },
      { zone_unit_id: 1, s: 1 },
    ];
    expect(normalizeTies(rows, "s").map((r) => r.zone_unit_id)).toEqual([5, 3, 1]);
  });

  it("reads nested score and rank paths, treating missing values (null parents) as equal", () => {
    const rows = [
      { zone_unit_id: 3, methods: { ahp_wlc: { score: 0.5, rank: 1 } } },
      { zone_unit_id: 20, methods: null },
      { zone_unit_id: 12, methods: null },
    ];
    expect(normalizeTies(rows, "methods.ahp_wlc.score", { rankKeys: ["methods.ahp_wlc.rank"] }).map((r) => r.zone_unit_id)).toEqual([3, 12, 20]);
  });

  it("accepts a score function and another id key", () => {
    const rows = [
      { id: 2, v: [1] },
      { id: 1, v: [1] },
    ];
    expect(normalizeTies(rows, (r) => r.v[0], { idKey: "id" }).map((r) => r.id)).toEqual([1, 2]);
  });
});
