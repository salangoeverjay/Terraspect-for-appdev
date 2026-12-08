/**
 * Small PHP-compatible helpers, so ported Laravel code returns the same numbers and strings.
 */

/** A pgsql `numeric` column: a string from PGlite / node-postgres, a number from PostgREST (supabase-js). */
export type Numeric = number | string;

/** PHP's php_round_helper() for PHP_ROUND_HALF_UP. */
const roundHalfUp = (value: number) => (value >= 0.0 ? Math.floor(value + 0.5) : Math.ceil(value - 0.5));

/** PHP's php_intpow10(): exact powers of ten up to 1e22. */
const intPow10 = (power: number) => 10 ** power;

/**
 * PHP `round($value, $places)` (the PHP 5.3 to 8.3 algorithm, which the Laravel site uses): half away from
 * zero, after pre-rounding to the 15 significant digits a double guarantees. So round(0.15 * 0.019, 4) is
 * 0.0029 although the double is 0.0028499999999999997, as the stored Laravel results show.
 */
export function phpRound(value: number, places = 0): number {
  if (!Number.isFinite(value) || value === 0) {
    return value;
  }

  const precisionPlaces = 14 - Math.floor(Math.log10(Math.abs(value)));
  const f1 = intPow10(Math.abs(places));
  let tmp: number;

  if (precisionPlaces > places && precisionPlaces - 15 < places) {
    let usePrecision = Math.max(precisionPlaces, -(4 * 15));
    // Pre-round to the precision: the result is always something * 1e14
    tmp = roundHalfUp(usePrecision >= 0 ? value * intPow10(usePrecision) : value / intPow10(-usePrecision));
    usePrecision = Math.max(-(4 * 15), places - usePrecision);
    tmp = tmp / intPow10(Math.abs(usePrecision));
  } else {
    tmp = places >= 0 ? value * f1 : value / f1;
    // Beyond double precision: rounding is pointless
    if (Math.abs(tmp) >= 1e15) {
      return value;
    }
  }

  tmp = roundHalfUp(tmp);
  const result = places > 0 ? tmp / f1 : tmp * f1;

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
