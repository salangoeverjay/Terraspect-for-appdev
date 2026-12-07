/**
 * Ruling R8: Laravel leaves tied suitability scores in the table's physical row order (undefined);
 * the port breaks ties by zone_unit_id. Contract tests run both the fixture's list and ours through
 * normalizeTies() so they compare equal regardless of how ties were ordered.
 *
 * Each run of adjacent rows with an equal score is sorted by id. Rank fields (rankKeys) are positional,
 * so each run keeps its sequence of rank values by position: the rows move, their ranks stay in place.
 * Returns a deep copy; the input is not changed.
 */

type Row = Record<string, unknown>;

export type NormalizeTiesOptions = {
  /** Dot path of the id that orders a run of ties. Default "zone_unit_id". */
  idKey?: string;
  /** Dot paths of positional rank fields to keep in place. Default ["rank"] (skipped when absent). */
  rankKeys?: string[];
};

function get(row: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => (value != null && typeof value === "object" ? (value as Row)[key] : undefined), row);
}

function set(row: unknown, path: string, value: unknown): void {
  const keys = path.split(".");
  const parent = get(row, keys.slice(0, -1).join("."));
  const target = keys.length === 1 ? row : parent;
  if (target != null && typeof target === "object" && keys[keys.length - 1] in (target as Row)) {
    (target as Row)[keys[keys.length - 1]] = value;
  }
}

export function normalizeTies<T>(rows: readonly T[], score: string | ((row: T) => unknown), options: NormalizeTiesOptions = {}): T[] {
  const idKey = options.idKey ?? "zone_unit_id";
  const rankKeys = options.rankKeys ?? ["rank"];
  const scoreOf = typeof score === "function" ? score : (row: T) => get(row, score);
  const copy = structuredClone([...rows]) as T[];
  const result: T[] = [];

  for (let start = 0; start < copy.length; ) {
    let end = start + 1;
    while (end < copy.length && Object.is(scoreOf(copy[end]), scoreOf(copy[start]))) {
      end++;
    }

    const run = copy.slice(start, end);
    const ranks = rankKeys.map((key) => run.map((row) => get(row, key)));
    run.sort((a, b) => Number(get(a, idKey)) - Number(get(b, idKey)));
    run.forEach((row, position) => rankKeys.forEach((key, k) => set(row, key, ranks[k][position])));
    result.push(...run);
    start = end;
  }

  return result;
}
