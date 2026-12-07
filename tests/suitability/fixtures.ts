// Golden Laravel fixtures of the suitability routes (tests/fixtures/laravel/suitability*.json).
import { readdirSync, readFileSync } from "node:fs";

export type Fixture = {
  file: string;
  request: { method: string; path: string; query: Record<string, string | number> };
  status: number;
  body: unknown;
};

const DIR = "tests/fixtures/laravel";

/** Fixtures whose file name starts with the prefix. */
export function fixtures(prefix: string): Fixture[] {
  return readdirSync(DIR)
    .filter((file) => file.startsWith(prefix) && file.endsWith(".json"))
    .sort()
    .map((file) => ({ file, ...(JSON.parse(readFileSync(`${DIR}/${file}`, "utf8")) as Omit<Fixture, "file">) }));
}

export function fixture(file: string): Fixture {
  return { file, ...(JSON.parse(readFileSync(`${DIR}/${file}`, "utf8")) as Omit<Fixture, "file">) };
}

/** The fixture's query as request input (strings, as a query string gives them). */
export function queryOf(f: Fixture): Record<string, unknown> {
  return Object.fromEntries(Object.entries(f.request.query).map(([key, value]) => [key, String(value)]));
}

const TIMESTAMPS = new Set(["date_created", "created_at", "updated_at"]);

/** A deep copy without timestamp keys (their values come from the live database clock). */
export function stripTimestamps<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripTimestamps(item)) as T;
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).filter(([key]) => !TIMESTAMPS.has(key)).map(([key, item]) => [key, stripTimestamps(item)])) as T;
  }

  return value;
}

/** JSON round trip: what the client receives (drops undefined, turns -0 into 0). */
export function asJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
