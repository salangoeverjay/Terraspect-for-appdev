// The part of Laravel's validator the admin and report routes use: same rule semantics (implicit
// "required" stops the attribute, "sometimes" skips absent keys, "nullable" skips null, the other
// rules run only on present values), same default English messages and the same 422 body,
// {"message": "<first> (and N more errors)", "errors": {...}}.

/** A rule: a Laravel rule name, `in`, `min`, `max`, or a custom check (exists, unique, …) with its message key. */
export type RuleSpec =
  | "required"
  | "sometimes"
  | "nullable"
  | "string"
  | "numeric"
  | "integer"
  | "array"
  | { in: readonly string[] }
  | { min: number }
  | { max: number }
  | { rule: string; passes: (value: unknown) => boolean | Promise<boolean> };

/** Attribute (dot path for nested values) → rules, checked in this order. */
export type Rules = Record<string, RuleSpec[]>;

/** Custom messages keyed "attribute.rule", like a FormRequest's messages(). */
export type Messages = Record<string, string>;

export type ValidationErrors = Record<string, string[]>;

export type ValidationResult<T> = { ok: true; data: T } | { ok: false; errors: ValidationErrors };

const TEMPLATES: Record<string, string> = {
  required: "The :attribute field is required.",
  string: "The :attribute field must be a string.",
  numeric: "The :attribute field must be a number.",
  integer: "The :attribute field must be an integer.",
  array: "The :attribute field must be an array.",
  in: "The selected :attribute is invalid.",
  exists: "The selected :attribute is invalid.",
  unique: "The :attribute has already been taken.",
  "min.numeric": "The :attribute field must be at least :min.",
  "min.string": "The :attribute field must be at least :min characters.",
  "min.array": "The :attribute field must have at least :min items.",
  "max.numeric": "The :attribute field must not be greater than :max.",
  "max.string": "The :attribute field must not be greater than :max characters.",
  "max.array": "The :attribute field must not have more than :max items.",
};

const PHP_NUMERIC = /^[ \t\n\r\v\f]*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?[ \t\n\r\v\f]*$/;
const PHP_INT = /^[ \t\n\r\v\f]*[+-]?(0|[1-9]\d*)[ \t\n\r\v\f]*$/;

/** PHP is_numeric(): numbers and numeric strings. */
export function isPhpNumeric(value: unknown): boolean {
  return (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && PHP_NUMERIC.test(value));
}

/** Laravel's integer rule (filter_var FILTER_VALIDATE_INT): whole numbers, whole-number strings and true. */
export function isPhpInteger(value: unknown): boolean {
  if (typeof value === "number") {
    return Number.isInteger(value);
  }
  if (typeof value === "string") {
    return PHP_INT.test(value);
  }
  return value === true;
}

/** A PHP array: a JSON array or object. */
function isPhpArray(value: unknown): value is Record<string, unknown> | unknown[] {
  return typeof value === "object" && value !== null;
}

/** Laravel's attribute name in messages: underscores become spaces. */
export function displayAttribute(attribute: string): string {
  return attribute.replace(/_/g, " ");
}

/** The value at a dot path ("0.criteria_id"), and whether the key exists (Arr::has). */
export function valueAt(input: unknown, path: string): { present: boolean; value: unknown } {
  let current: unknown = input;
  for (const key of path.split(".")) {
    if (!isPhpArray(current) || !Object.prototype.hasOwnProperty.call(current, key)) {
      return { present: false, value: undefined };
    }
    current = (current as Record<string, unknown>)[key];
  }
  return { present: true, value: current };
}

function isRequiredFilled(value: unknown): boolean {
  if (value === null || value === undefined) {
    return false;
  }
  if (typeof value === "string") {
    return value.trim() !== "";
  }
  if (isPhpArray(value)) {
    return Object.keys(value).length > 0;
  }
  return true;
}

/** PHP (string) for the `in` rule: true → "1", false and null → "". */
function phpString(value: unknown): string | null {
  if (isPhpArray(value)) {
    return null;
  }
  if (value === true) {
    return "1";
  }
  if (value === false || value === null || value === undefined) {
    return "";
  }
  return String(value);
}

function sizeType(specs: RuleSpec[]): "numeric" | "array" | "string" {
  if (specs.includes("numeric") || specs.includes("integer")) {
    return "numeric";
  }
  return specs.includes("array") ? "array" : "string";
}

function sizeOf(value: unknown, type: "numeric" | "array" | "string"): number {
  if (type === "numeric" && isPhpNumeric(value)) {
    return Number(value);
  }
  if (isPhpArray(value)) {
    return Object.keys(value).length;
  }
  return [...String(value ?? "")].length;
}

function ruleName(spec: RuleSpec): string {
  if (typeof spec === "string") {
    return spec;
  }
  if ("in" in spec) {
    return "in";
  }
  if ("min" in spec) {
    return "min";
  }
  if ("max" in spec) {
    return "max";
  }
  return spec.rule;
}

async function passes(spec: RuleSpec, value: unknown, specs: RuleSpec[]): Promise<boolean> {
  if (typeof spec === "string") {
    switch (spec) {
      case "required":
        return isRequiredFilled(value);
      case "string":
        return typeof value === "string";
      case "numeric":
        return isPhpNumeric(value);
      case "integer":
        return isPhpInteger(value);
      case "array":
        return isPhpArray(value);
      default:
        return true;
    }
  }
  if ("in" in spec) {
    const text = phpString(value);
    return text !== null && spec.in.includes(text);
  }
  if ("min" in spec) {
    return sizeOf(value, sizeType(specs)) >= spec.min;
  }
  if ("max" in spec) {
    return sizeOf(value, sizeType(specs)) <= spec.max;
  }
  return spec.passes(value);
}

function message(attribute: string, spec: RuleSpec, specs: RuleSpec[], messages: Messages): string {
  const name = ruleName(spec);
  const custom = messages[`${attribute}.${name}`];
  if (custom !== undefined) {
    return custom;
  }
  const key = name === "min" || name === "max" ? `${name}.${sizeType(specs)}` : name;
  const template = TEMPLATES[key] ?? "The :attribute field is invalid.";
  const parameter = typeof spec === "object" && "min" in spec ? spec.min : typeof spec === "object" && "max" in spec ? spec.max : "";
  return template
    .replace(":attribute", displayAttribute(attribute))
    .replace(":min", String(parameter))
    .replace(":max", String(parameter));
}

/**
 * Validates like `$request->validate($rules, $messages)`: on success the validated data holds only
 * the attributes that have rules and are present in the input (Laravel's validated()).
 */
export async function validate<T = Record<string, unknown>>(input: unknown, rules: Rules, messages: Messages = {}): Promise<ValidationResult<T>> {
  const errors: ValidationErrors = {};
  const data: Record<string, unknown> = {};

  for (const [attribute, specs] of Object.entries(rules)) {
    const { present, value } = valueAt(input, attribute);

    if (specs.includes("sometimes") && !present) {
      continue;
    }

    for (const spec of specs) {
      const name = ruleName(spec);
      if (name === "sometimes" || name === "nullable") {
        continue;
      }
      const implicit = name === "required";
      // Laravel runs a non-implicit rule only on a present, non-blank value (null too, unless nullable)
      if (!implicit) {
        if (!present || (typeof value === "string" && value.trim() === "") || (value === null && specs.includes("nullable"))) {
          continue;
        }
      }
      if (!(await passes(spec, value, specs))) {
        (errors[attribute] ??= []).push(message(attribute, spec, specs, messages));
        if (implicit) {
          break;
        }
      }
    }

    if (present && !attribute.includes(".")) {
      data[attribute] = value;
    }
  }

  return Object.keys(errors).length > 0 ? { ok: false, errors } : { ok: true, data: data as T };
}

/** Laravel's 422 validation response: the first message, "(and N more errors)", and every error. */
export function validationErrorResponse(errors: ValidationErrors): Response {
  const all = Object.values(errors).flat();
  const rest = all.length - 1;
  const message = rest > 0 ? `${all[0]} (and ${rest} more ${rest === 1 ? "error" : "errors"})` : all[0];
  return Response.json({ message, errors }, { status: 422 });
}

const TRIM = /^[\s﻿​‎]+|[\s﻿​‎]+$/g;
const UNTRIMMED_KEYS = new Set(["current_password", "password", "password_confirmation"]);

/**
 * Laravel's global TrimStrings and ConvertEmptyStringsToNull middleware: every string in the
 * request is trimmed (except the password fields) and an empty string becomes null.
 */
export function cleanInput(value: unknown, key = ""): unknown {
  if (typeof value === "string") {
    const trimmed = UNTRIMMED_KEYS.has(key) ? value : value.replace(TRIM, "");
    return trimmed === "" ? null : trimmed;
  }
  if (Array.isArray(value)) {
    return value.map((item, i) => cleanInput(item, key === "" ? String(i) : `${key}.${i}`));
  }
  if (isPhpArray(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cleanInput(v, key === "" ? k : `${key}.${k}`)]));
  }
  return value;
}
