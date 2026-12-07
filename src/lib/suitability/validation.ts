/**
 * The slice of Laravel's validator the suitability routes use, with Laravel's default English messages,
 * its wildcard expansion (`matrix.*.*`) and its 422 body: `{ message, errors }`.
 *
 * Supported rules: required, sometimes, nullable, in:a,b, integer, numeric, string, array, min:n, max:n,
 * size:n and exists (an async lookup passed in `exists`, keyed by the rule's attribute pattern).
 */

/** Request input after Laravel's TrimStrings and ConvertEmptyStringsToNull middleware. */
export type Input = Record<string, unknown>;

export type ValidationErrors = Record<string, string[]>;

export type ValidationFailure = { message: string; errors: ValidationErrors };

export type ValidationOptions = {
  /** Custom messages keyed `attribute.rule`; the attribute may be a wildcard pattern (`matrix.*.size`). */
  messages?: Record<string, string>;
  /** `exists` lookups keyed by the attribute pattern of the rule set. */
  exists?: Record<string, (value: unknown) => Promise<boolean>>;
};

const IMPLICIT_RULES = new Set(["required"]);
const NUMERIC_RULES = new Set(["numeric", "integer"]);

const TRIM_PATTERN = /^[\s﻿​‎]+|[\s﻿​‎]+$/g;

/** Laravel's TrimStrings + ConvertEmptyStringsToNull, applied to every string in the input. */
export function cleanInput<T>(value: T): T {
  if (typeof value === "string") {
    const trimmed = value.replace(TRIM_PATTERN, "");

    return (trimmed === "" ? null : trimmed) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cleanInput(item)) as T;
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cleanInput(item)])) as T;
  }

  return value;
}

/** PHP's query-string parsing for flat keys: the last value wins, `key[]` collects a list. */
export function queryInput(params: URLSearchParams): Input {
  const input: Input = {};
  for (const [key, value] of params) {
    if (key.endsWith("[]")) {
      const name = key.slice(0, -2);
      const list = Array.isArray(input[name]) ? (input[name] as unknown[]) : [];
      input[name] = [...list, value];
    } else {
      input[key] = value;
    }
  }

  return cleanInput(input);
}

/**
 * Laravel's `$request->all()` for a JSON request: the JSON body, then the query string for keys the body
 * does not have. A body that is not a JSON object counts as empty.
 */
export async function jsonInput(request: Request): Promise<Input> {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const query = queryInput(new URL(request.url).searchParams);

  return { ...query, ...(isPlainObject(body) ? cleanInput(body) : {}) };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** PHP is_array(): lists and JSON objects. */
function isPhpArray(value: unknown): value is unknown[] | Record<string, unknown> {
  return Array.isArray(value) || isPlainObject(value);
}

function phpArrayKeys(value: unknown[] | Record<string, unknown>): string[] {
  return Array.isArray(value) ? value.map((_, index) => String(index)) : Object.keys(value);
}

function phpCount(value: unknown[] | Record<string, unknown>): number {
  return Array.isArray(value) ? value.length : Object.keys(value).length;
}

/** PHP is_numeric(). */
export function isNumeric(value: unknown): boolean {
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (typeof value !== "string") {
    return false;
  }

  return /^[ \t\n\r\v\f]*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(value);
}

/** filter_var($value, FILTER_VALIDATE_INT) !== false. */
export function isInteger(value: unknown): boolean {
  if (typeof value === "number") {
    return Number.isInteger(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value !== "string") {
    return false;
  }

  return /^[ \t\n\r\v\f]*[+-]?(0|[1-9]\d*)[ \t\n\r\v\f]*$/.test(value) && Math.abs(Number(value)) <= Number.MAX_SAFE_INTEGER;
}

type Path = { found: boolean; value: unknown };

function lookup(data: Input, attribute: string): Path {
  let current: unknown = data;
  for (const segment of attribute.split(".")) {
    if (Array.isArray(current) && /^\d+$/.test(segment) && Number(segment) < current.length) {
      current = current[Number(segment)];
    } else if (isPlainObject(current) && Object.hasOwn(current, segment)) {
      current = current[segment];
    } else {
      return { found: false, value: null };
    }
  }

  return { found: true, value: current };
}

/** The concrete attributes a (wildcard) rule key covers, in data order. */
function expand(data: Input, pattern: string): string[] {
  if (!pattern.includes("*")) {
    return [pattern];
  }

  const segments = pattern.split(".");
  const results: string[] = [];
  const walk = (value: unknown, index: number, prefix: string[]) => {
    if (index === segments.length) {
      results.push(prefix.join("."));

      return;
    }
    const segment = segments[index];
    if (segment === "*") {
      if (isPhpArray(value)) {
        for (const key of phpArrayKeys(value)) {
          walk((value as Record<string, unknown>)[key], index + 1, [...prefix, key]);
        }
      }

      return;
    }
    const next = lookup({ v: value }, `v.${segment}`);
    if (next.found) {
      walk(next.value, index + 1, [...prefix, segment]);
    }
  };
  walk(data, 0, []);

  return results;
}

function attributeLabel(attribute: string): string {
  return attribute.replaceAll("_", " ");
}

function wildcardMatches(pattern: string, attribute: string): boolean {
  const regex = new RegExp(`^${pattern.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^.]*")}$`);

  return regex.test(attribute);
}

/**
 * Validates like `$request->validate($rules, $messages)`. Returns null when the input passes, otherwise
 * the 422 body Laravel sends.
 */
export async function validate(data: Input, rules: Record<string, string[]>, options: ValidationOptions = {}): Promise<ValidationFailure | null> {
  const errors: ValidationErrors = {};

  for (const [pattern, ruleList] of Object.entries(rules)) {
    for (const attribute of expand(data, pattern)) {
      const { found, value } = lookup(data, attribute);
      const has = (name: string) => ruleList.some((rule) => rule.split(":")[0] === name);
      const isNumericAttribute = ruleList.some((rule) => NUMERIC_RULES.has(rule.split(":")[0]));
      const type = isNumericAttribute ? "numeric" : has("array") ? "array" : "string";

      if (has("sometimes") && !found) {
        continue;
      }

      for (const rule of ruleList) {
        const colon = rule.indexOf(":");
        const name = colon === -1 ? rule : rule.slice(0, colon);
        const parameter = colon === -1 ? "" : rule.slice(colon + 1);
        if (name === "sometimes" || name === "nullable") {
          continue;
        }

        const implicit = IMPLICIT_RULES.has(name);
        if (!implicit) {
          if (typeof value === "string" && value.trim() === "") {
            continue;
          }
          if (!found || (has("nullable") && value === null)) {
            continue;
          }
        }

        const passes = await check(name, parameter, value, type, isNumericAttribute, pattern, options);
        if (passes) {
          continue;
        }

        const custom = Object.entries(options.messages ?? {}).find(([key]) => {
          const cut = key.lastIndexOf(".");

          return key.slice(cut + 1) === name && wildcardMatches(key.slice(0, cut), attribute);
        });
        (errors[attribute] ??= []).push(custom ? custom[1] : message(name, parameter, attributeLabel(attribute), type));

        if (implicit) {
          break;
        }
      }
    }
  }

  const all = Object.values(errors).flat();
  if (all.length === 0) {
    return null;
  }

  const more = all.length - 1;

  return { message: more > 0 ? `${all[0]} (and ${more} more ${more === 1 ? "error" : "errors"})` : all[0], errors };
}

/** Laravel's getSize(): the number for numeric attributes, the item count of arrays, else the string length. */
function size(value: unknown, isNumericAttribute: boolean): number {
  if (isNumericAttribute && isNumeric(value)) {
    return Number(value);
  }
  if (isPhpArray(value)) {
    return phpCount(value);
  }

  return [...(value == null ? "" : String(value))].length;
}

async function check(
  name: string,
  parameter: string,
  value: unknown,
  type: string,
  isNumericAttribute: boolean,
  pattern: string,
  options: ValidationOptions,
): Promise<boolean> {
  switch (name) {
    case "required":
      if (value === null || value === undefined) {
        return false;
      }
      if (typeof value === "string") {
        return value.trim() !== "";
      }
      if (isPhpArray(value)) {
        return phpCount(value) > 0;
      }

      return true;
    case "in":
      return !isPhpArray(value) && parameter.split(",").includes(phpString(value));
    case "integer":
      return isInteger(value);
    case "numeric":
      return isNumeric(value);
    case "string":
      return typeof value === "string";
    case "array":
      return isPhpArray(value);
    case "min":
      return size(value, isNumericAttribute) >= Number(parameter);
    case "max":
      return size(value, isNumericAttribute) <= Number(parameter);
    case "size":
      return size(value, isNumericAttribute) === Number(parameter);
    case "exists": {
      const lookupFn = options.exists?.[pattern];
      if (!lookupFn) {
        throw new Error(`No exists lookup for ${pattern}.`);
      }

      return lookupFn(value);
    }
    default:
      throw new Error(`Unsupported validation rule ${name} (${type}).`);
  }
}

/** PHP (string) cast for scalar input values. */
function phpString(value: unknown): string {
  if (value === null || value === undefined || value === false) {
    return "";
  }
  if (value === true) {
    return "1";
  }

  return String(value);
}

function message(rule: string, parameter: string, attribute: string, type: string): string {
  switch (rule) {
    case "required":
      return `The ${attribute} field is required.`;
    case "in":
    case "exists":
      return `The selected ${attribute} is invalid.`;
    case "integer":
      return `The ${attribute} field must be an integer.`;
    case "numeric":
      return `The ${attribute} field must be a number.`;
    case "string":
      return `The ${attribute} field must be a string.`;
    case "array":
      return `The ${attribute} field must be an array.`;
    case "min":
      return type === "numeric"
        ? `The ${attribute} field must be at least ${parameter}.`
        : type === "array"
          ? `The ${attribute} field must have at least ${parameter} items.`
          : `The ${attribute} field must be at least ${parameter} characters.`;
    case "max":
      return type === "numeric"
        ? `The ${attribute} field must not be greater than ${parameter}.`
        : type === "array"
          ? `The ${attribute} field must not have more than ${parameter} items.`
          : `The ${attribute} field must not be greater than ${parameter} characters.`;
    case "size":
      return type === "numeric"
        ? `The ${attribute} field must be ${parameter}.`
        : type === "array"
          ? `The ${attribute} field must contain ${parameter} items.`
          : `The ${attribute} field must be ${parameter} characters.`;
    default:
      return `The ${attribute} field is invalid.`;
  }
}
