/**
 * Small PHP-compatible helpers, so ported Laravel code returns the same numbers and strings.
 */

/** A pgsql `numeric` column: a string from PGlite / node-postgres, a number from PostgREST (supabase-js). */
export type Numeric = number | string;

/**
 * PHP 8.4 `round($value, $places)`: half away from zero, where the midpoint is the double nearest to the
 * decimal midpoint, so round(0.285, 2) is 0.29 even though 0.285 * 100 is 28.499999999999996.
 */
export function phpRound(value: number, places = 0): number {
  if (!Number.isFinite(value) || value === 0) {
    return value;
  }

  const exponent = 10 ** Math.abs(places);
  const scale = (n: number) => (places > 0 ? n * exponent : n / exponent);
  const unscale = (n: number) => (places > 0 ? n / exponent : n * exponent);
  const sign = value < 0 ? -1 : 1;

  let integral = value >= 0 ? Math.floor(scale(value)) : Math.ceil(scale(value));
  if (unscale(integral + sign) === value) {
    integral += sign;
  }

  // Beyond double precision: rounding is pointless
  if (Math.abs(integral) >= 1e16) {
    return value;
  }

  const edgeCase = Math.abs(unscale(integral + sign * 0.5));
  if (Math.abs(value) >= edgeCase) {
    integral += sign;
  }

  const result = unscale(integral);

  return result === 0 ? 0 : result;
}

/** PHP `(float) $value` for database values: numeric strings and numbers; null, '' and junk become 0. */
export function toFloat(value: unknown): number {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "boolean") {
    return value ? 1 : 0;
  }
  if (typeof value === "string") {
    const parsed = parseFloat(value);

    return Number.isNaN(parsed) ? 0 : parsed;
  }

  return 0;
}

/** Laravel's `decimal:N` cast: the value as a string with exactly N decimals (half up). */
export function decimalString(value: Numeric | null | undefined, places: number): string {
  return phpRound(toFloat(value), places).toFixed(places);
}

/** PHP `trim()` with its default character list (space, \t, \n, \r, \0, \x0B). */
export function phpTrim(value: string): string {
  return value.replace(/^[ \t\n\r\0\x0B]+|[ \t\n\r\0\x0B]+$/g, "");
}
