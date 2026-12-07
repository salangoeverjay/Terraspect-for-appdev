/**
 * How Laravel reads and validates request input, for the routes of this domain:
 * - PHP's parse_str for query strings (`zones[]=GR&zones[]=C`, `zones[0]=GR`, `zones=GR`),
 * - the TrimStrings and ConvertEmptyStringsToNull middleware (trimmed strings, '' → null),
 * - PHP's is_numeric and filter_var(FILTER_VALIDATE_INT),
 * - the 422 body of a failed validation (`message` + `errors`, Laravel's English messages).
 */
import type { JsonResult } from "./result";

/** A PHP array: ordered keys, integer-like keys normalised, as parse_str builds it. */
export class PhpArray {
  readonly entries = new Map<string, InputValue>();

  private nextIndex = 0;

  set(key: string, value: InputValue): void {
    const normalized = normalizeKey(key);
    this.entries.set(normalized, value);
    if (/^-?\d+$/.test(normalized) && Number(normalized) >= this.nextIndex) {
      this.nextIndex = Number(normalized) + 1;
    }
  }

  push(value: InputValue): void {
    this.set(String(this.nextIndex), value);
  }

  get(key: string): InputValue | undefined {
    return this.entries.get(normalizeKey(key));
  }

  values(): InputValue[] {
    return [...this.entries.values()];
  }

  /** PHP array_is_list(): keys 0..n-1 in order. */
  isList(): boolean {
    let index = 0;
    for (const key of this.entries.keys()) {
      if (key !== String(index++)) {
        return false;
      }
    }

    return true;
  }

  /** As JSON would encode it: a list becomes an array, anything else an object. */
  toJSON(): unknown {
    if (this.isList()) {
      return this.values();
    }

    return Object.fromEntries(this.entries);
  }
}

/** A request input value: string (or null after ConvertEmptyStringsToNull) or a nested array; JSON bodies add numbers and booleans. */
export type InputValue = string | number | boolean | null | PhpArray;

/** PHP array keys: a decimal integer string ("5", "-3", not "05") becomes that integer. */
function normalizeKey(key: string): string {
  return /^(0|-?[1-9]\d*)$/.test(key) && Number.isSafeInteger(Number(key)) ? String(Number(key)) : key;
}

const INVISIBLE =
  "\\u0009\\u0020\\u00A0\\u00AD\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180E\\u2000-\\u200F\\u202F\\u205F\\u2060-\\u2065\\u206A-\\u206F\\u3000\\u2800\\u3164\\uFEFF\\uFFA0\\u{1D159}\\u{1D173}-\\u{1D17A}\\u{E0020}";
const TRIM_PATTERN = new RegExp(`^[\\t\\n\\v\\f\\r \\0${INVISIBLE}]+|[\\t\\n\\v\\f\\r \\0${INVISIBLE}]+$`, "gu");

/** Laravel's Str::trim() (TrimStrings middleware): whitespace and invisible characters at both ends. */
export function laravelTrim(value: string): string {
  return value.replace(TRIM_PATTERN, "");
}

/** TrimStrings + ConvertEmptyStringsToNull on one input value, recursively. */
export function cleanInput(value: unknown): InputValue {
  if (typeof value === "string") {
    const trimmed = laravelTrim(value);

    return trimmed === "" ? null : trimmed;
  }
  if (value instanceof PhpArray) {
    const cleaned = new PhpArray();
    for (const [key, item] of value.entries) {
      cleaned.set(key, cleanInput(item));
    }

    return cleaned;
  }
  if (Array.isArray(value) || (value !== null && typeof value === "object")) {
    const cleaned = new PhpArray();
    for (const [key, item] of Object.entries(value)) {
      cleaned.set(key, cleanInput(item));
    }

    return cleaned;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }

  return null;
}

/** Splits `a[b][]` into the base name and its bracket segments, as parse_str does. */
function splitKey(rawKey: string): { base: string; segments: string[] } {
  const open = rawKey.indexOf("[");
  let base = open === -1 ? rawKey : rawKey.slice(0, open);
  const segments: string[] = [];

  if (open !== -1) {
    let rest = rawKey.slice(open);
    while (rest.startsWith("[")) {
      const close = rest.indexOf("]");
      if (close === -1) {
        break;
      }
      segments.push(rest.slice(1, close));
      rest = rest.slice(close + 1);
    }
    // A '[' without its ']' is part of the name (parse_str turns it into '_')
    if (segments.length === 0) {
      base = rawKey.replace("[", "_");
    }
  }

  // parse_str drops leading spaces and turns spaces and dots in the top-level name into underscores
  base = base.replace(/^ +/, "").replace(/[ .]/g, "_");

  return { base, segments };
}

/** PHP's parse_str() of a query string, then Laravel's TrimStrings and ConvertEmptyStringsToNull. */
export function parseQuery(search: URLSearchParams): PhpArray {
  const result = new PhpArray();

  for (const [rawKey, value] of search) {
    const { base, segments } = splitKey(rawKey);
    if (base === "") {
      continue;
    }

    if (segments.length === 0) {
      result.set(base, value);
      continue;
    }

    let container = result.get(base);
    if (!(container instanceof PhpArray)) {
      container = new PhpArray();
      result.set(base, container);
    }

    let target: PhpArray = container;
    segments.forEach((segment, index) => {
      const last = index === segments.length - 1;
      if (last) {
        if (segment === "") {
          target.push(value);
        } else {
          target.set(segment, value);
        }

        return;
      }

      let next = segment === "" ? undefined : target.get(segment);
      if (!(next instanceof PhpArray)) {
        next = new PhpArray();
        if (segment === "") {
          target.push(next);
        } else {
          target.set(segment, next);
        }
      }
      target = next;
    });
  }

  return cleanInput(result) as PhpArray;
}

/**
 * `$request->all()` for a POST, with query string values for keys the body lacks, then TrimStrings and
 * ConvertEmptyStringsToNull. The body is read as:
 * - JSON when the Content-Type contains "/json" or "+json" (case-sensitive, like Request::isJson());
 *   invalid JSON reads as empty,
 * - a form when it starts with application/x-www-form-urlencoded or multipart/form-data (PHP fills
 *   $_POST only for these, matching the type case-insensitively),
 * - nothing otherwise.
 */
export async function readInput(request: Request): Promise<PhpArray> {
  const contentType = request.headers.get("content-type") ?? "";
  const body = new PhpArray();

  const mediaType = contentType.trimStart().toLowerCase();

  if (contentType.includes("/json") || contentType.includes("+json")) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(await request.text());
    } catch {
      parsed = null;
    }
    // PHP (array) json_decode(..., true): an object or list keeps its keys, a scalar becomes [0 => value]
    const cleaned = cleanInput(parsed !== null && typeof parsed === "object" ? parsed : parsed === null ? {} : [parsed]);
    if (cleaned instanceof PhpArray) {
      cleaned.entries.forEach((value, key) => body.set(key, value));
    }
  } else if (mediaType.startsWith("multipart/form-data")) {
    const form = await request.formData();
    const params = new URLSearchParams();
    form.forEach((value, key) => {
      if (typeof value === "string") {
        params.append(key, value);
      }
    });
    parseQuery(params).entries.forEach((value, key) => body.set(key, value));
  } else if (mediaType.startsWith("application/x-www-form-urlencoded")) {
    parseQuery(new URLSearchParams(await request.text())).entries.forEach((value, key) => body.set(key, value));
  }

  parseQuery(new URL(request.url).searchParams).entries.forEach((value, key) => {
    if (body.get(key) === undefined) {
      body.set(key, value);
    }
  });

  return body;
}

/** PHP's (string) cast / string interpolation of a decoded JSON value. */
export function phpString(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isInteger(value) && Math.abs(value) < 1e15 ? String(value) : String(Number(value.toPrecision(14))).replace("e+", "E+").replace("e-", "E-");
  }
  if (value === true) {
    return "1";
  }
  if (value === false || value === null || value === undefined) {
    return "";
  }

  return "Array";
}

/** PHP's (bool) cast of a decoded JSON value: false, 0, 0.0, "", "0", empty arrays and null are false. */
export function phpBool(value: unknown): boolean {
  if (value instanceof PhpArray) {
    return value.entries.size > 0;
  }
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  if (value !== null && typeof value === "object") {
    return Object.keys(value).length > 0;
  }

  return !(value === false || value === 0 || value === "" || value === "0" || value === null || value === undefined);
}

/** PHP is_numeric(): numbers, and numeric strings (leading/trailing whitespace allowed, no hex). */
export function phpIsNumeric(value: unknown): boolean {
  if (typeof value === "number") {
    return true;
  }
  if (typeof value !== "string") {
    return false;
  }

  return /^[ \t\n\r\v\f]*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(value);
}

/** PHP filter_var($value, FILTER_VALIDATE_INT) !== false, for request strings and JSON numbers. */
export function isPhpInteger(value: unknown): boolean {
  if (typeof value === "number") {
    return Number.isInteger(value);
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value !== "string") {
    return false;
  }

  const trimmed = value.replace(/^[ \t\n\r\v\f]+|[ \t\n\r\v\f]+$/g, "");
  if (!/^[+-]?(0|[1-9]\d*)$/.test(trimmed)) {
    return false;
  }

  // Within PHP_INT_MIN..PHP_INT_MAX (compared as digit strings of equal length)
  const digits = trimmed.replace(/^[+-]/, "");
  const limit = trimmed.startsWith("-") ? "9223372036854775808" : "9223372036854775807";

  return digits.length < limit.length || (digits.length === limit.length && digits <= limit);
}

/** Laravel's displayable attribute name: `min_area_ha` → `min area ha`, `zones.0` stays. */
export function attributeName(attribute: string): string {
  return attribute.replace(/_/g, " ");
}

/** Validation messages per attribute, in the order Laravel's validator adds them. */
export class ValidationErrors {
  readonly messages = new Map<string, string[]>();

  add(attribute: string, message: string): void {
    const list = this.messages.get(attribute) ?? [];
    list.push(message.replace(":attribute", attributeName(attribute)));
    this.messages.set(attribute, list);
  }

  has(attribute: string): boolean {
    return this.messages.has(attribute);
  }

  get empty(): boolean {
    return this.messages.size === 0;
  }

  /** Laravel's 422 body: the first message (plus "(and N more errors)") and every message by attribute. */
  toResult(): JsonResult<{ message: string; errors: Record<string, string[]> }> {
    const all = [...this.messages.values()].flat();
    const more = all.length - 1;
    const message = more > 0 ? `${all[0]} (and ${more} more ${more === 1 ? "error" : "errors"})` : all[0];

    return { status: 422, body: { message, errors: Object.fromEntries(this.messages) } };
  }
}
