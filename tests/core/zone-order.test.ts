import { describe, expect, it } from "vitest";
import { compareLaravelZoneOrder, inLaravelZoneOrder, LARAVEL_ZONE_ROW_ORDER } from "@/lib/core/zone-order";

describe("Laravel zone row order", () => {
  it("lists each of the 40 barangays once", () => {
    expect([...LARAVEL_ZONE_ROW_ORDER].sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
  });

  it("sorts zones the way the live database returns them, unknown ids last by id", () => {
    const zones = [1, 99, 12, 5, 98, 24].map((zone_unit_id) => ({ zone_unit_id }));
    expect(inLaravelZoneOrder(zones).map((z) => z.zone_unit_id)).toEqual([5, 12, 24, 1, 98, 99]);
    expect(compareLaravelZoneOrder(5, 4)).toBeLessThan(0);
    expect(compareLaravelZoneOrder(9, 1)).toBeGreaterThan(0);
  });
});
