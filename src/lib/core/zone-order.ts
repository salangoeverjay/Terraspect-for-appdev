/**
 * The order the live Laravel database returns zone_units rows in when a query has no ORDER BY.
 *
 * Laravel's SuitabilityScoreService::calculateAll() (and ZoneUnit::all() in general) reads the zones
 * without ORDER BY, so Postgres returns them in physical (heap) order, and the stable score sort keeps
 * that order for tied scores (e.g. every excluded barangay at 0). Some laravel.zone_units rows were
 * updated after seeding, which moved them in the heap, so this order is not zone_unit_id order. Read
 * once, read-only, from laravel.zone_units on 2026-12-08 (`select zone_unit_id from laravel.zone_units`);
 * the live /suitability/rankings fixtures list tied barangays in exactly this order.
 */
export const LARAVEL_ZONE_ROW_ORDER: readonly number[] = [
  5, 4, 8, 7, 26, 12, 29, 28, 24, 3, 6, 17, 19, 20, 21, 22, 14, 23, 25, 27, 30, 31, 32, 35, 33, 15, 34, 16, 13, 36, 37, 38, 39, 40, 18, 2, 11,
  10, 1, 9,
];

const POSITION = new Map(LARAVEL_ZONE_ROW_ORDER.map((id, index) => [id, index]));

/** Sort comparator for zone ids in Laravel's row order; ids it does not know come after, by id. */
export function compareLaravelZoneOrder(a: number, b: number): number {
  const positionA = POSITION.get(Number(a)) ?? LARAVEL_ZONE_ROW_ORDER.length;
  const positionB = POSITION.get(Number(b)) ?? LARAVEL_ZONE_ROW_ORDER.length;

  return positionA - positionB || Number(a) - Number(b);
}

/** A copy of the zones in the order Laravel reads them (for ported queries that have no ORDER BY). */
export function inLaravelZoneOrder<T extends { zone_unit_id: number }>(zones: readonly T[]): T[] {
  return [...zones].sort((a, b) => compareLaravelZoneOrder(a.zone_unit_id, b.zone_unit_id));
}
