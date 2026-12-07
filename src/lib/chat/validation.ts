/**
 * Port of App\Http\Requests\ChatbotRequest, with Laravel's request preprocessing (TrimStrings,
 * ConvertEmptyStringsToNull) and its validation rules, messages and 422 summary.
 */
import { mbStrlen, phpString } from "./php-text";

export type ChatbotInput = { prompt: string; context: Record<string, unknown> };

export type ValidationErrors = Record<string, string[]>;

export type ChatbotValidation = { ok: true; data: ChatbotInput } | { ok: false; message: string; errors: ValidationErrors };

type Rule = "required" | "sometimes" | "nullable" | "string" | "array" | "numeric" | `max:${number}` | `between:${number},${number}`;

/** ChatbotRequest::rules(), in order. */
const RULES: ReadonlyArray<readonly [string, readonly Rule[]]> = [
  ["prompt", ["required", "string", "max:2000"]],
  ["context", ["sometimes", "array"]],
  ["context.selection", ["sometimes", "string", "max:255"]],
  ["context.zone", ["sometimes", "nullable", "string", "max:100"]],
  ["context.suitability", ["sometimes", "numeric", "between:0,100"]],
  ["context.weights", ["sometimes", "array"]],
  ["context.weights.*", ["sometimes", "numeric", "between:0,1"]],
];

type PhpArray = unknown[] | Record<string, unknown>;

/** A PHP array: a JSON list or object. */
const isPhpArray = (value: unknown): value is PhpArray => typeof value === "object" && value !== null;

const keysOf = (value: PhpArray): string[] => (Array.isArray(value) ? value.map((_, index) => String(index)) : Object.keys(value));

/** Laravel's Str::trim(), as TrimStrings applies it. */
const trimString = (value: string) => value.replace(/^[\s​‎]+|[\s​‎]+$/gu, "");

/** TrimStrings then ConvertEmptyStringsToNull, applied to every string of the input. */
export function prepareInput(value: unknown): unknown {
  if (typeof value === "string") {
    const trimmed = trimString(value);

    return trimmed === "" ? null : trimmed;
  }
  if (Array.isArray(value)) {
    return value.map(prepareInput);
  }
  if (isPhpArray(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, prepareInput(item)]));
  }

  return value;
}

/** Arr::has / data_get on a dot path. */
function lookup(data: unknown, path: string): { present: boolean; value: unknown } {
  let current: unknown = data;
  for (const segment of path.split(".")) {
    if (!isPhpArray(current) || !Object.hasOwn(current, segment)) {
      return { present: false, value: undefined };
    }
    current = (current as Record<string, unknown>)[segment];
  }

  return { present: true, value: current };
}

/** PHP is_numeric(). */
function isNumeric(value: unknown): boolean {
  if (typeof value === "number") {
    return Number.isFinite(value);
  }

  return typeof value === "string" && /^[ \t\n\r\v\f]*[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?[ \t\n\r\v\f]*$/.test(value);
}

/** The rule list with wildcard attributes expanded over the input, in order. */
function expandRules(data: unknown): Array<[string, readonly Rule[], boolean]> {
  const expanded: Array<[string, readonly Rule[], boolean]> = [];
  for (const [attribute, rules] of RULES) {
    if (!attribute.endsWith(".*")) {
      expanded.push([attribute, rules, false]);
      continue;
    }
    const parent = lookup(data, attribute.slice(0, -2));
    if (parent.present && isPhpArray(parent.value)) {
      for (const key of keysOf(parent.value)) {
        expanded.push([`${attribute.slice(0, -1)}${key}`, rules, true]);
      }
    }
  }

  return expanded;
}

/** Validates the request body like ChatbotRequest: the validated input, or Laravel's 422 body. */
export function validateChatbotRequest(body: unknown): ChatbotValidation {
  const data = prepareInput(body);
  const errors: ValidationErrors = {};

  for (const [attribute, rules, wildcard] of expandRules(data)) {
    const { present, value } = lookup(data, attribute);
    if (rules.includes("sometimes") && !present) {
      continue;
    }

    // A wildcard attribute keeps its raw key; others go through str_replace('_', ' ', Str::snake())
    const name = wildcard ? attribute : attribute.replaceAll("_", " ");
    const numericRule = rules.includes("numeric");
    const type = numericRule ? "numeric" : isPhpArray(value) ? "array" : "string";
    const size = (): number => {
      if (numericRule && isNumeric(value)) {
        return Number(value);
      }
      if (isPhpArray(value)) {
        return keysOf(value).length;
      }

      return mbStrlen(phpString(value));
    };
    const fail = (message: string) => {
      (errors[attribute] ??= []).push(message);
    };

    for (const rule of rules) {
      if (rule === "sometimes" || rule === "nullable") {
        continue;
      }
      if (rule === "required") {
        const empty = value === null || value === undefined || (isPhpArray(value) && keysOf(value).length === 0);
        if (empty) {
          fail(`The ${name} field is required.`);
          // A failed required rule stops the other rules of the field
          break;
        }
        continue;
      }
      if (value === null && rules.includes("nullable")) {
        continue;
      }

      if (rule === "string" && typeof value !== "string") {
        fail(`The ${name} field must be a string.`);
      } else if (rule === "array" && !isPhpArray(value)) {
        fail(`The ${name} field must be an array.`);
      } else if (rule === "numeric" && !isNumeric(value)) {
        fail(`The ${name} field must be a number.`);
      } else if (rule.startsWith("max:")) {
        const max = Number(rule.slice(4));
        if (size() > max) {
          fail(
            type === "numeric"
              ? `The ${name} field must not be greater than ${max}.`
              : type === "array"
                ? `The ${name} field must not have more than ${max} items.`
                : `The ${name} field must not be greater than ${max} characters.`,
          );
        }
      } else if (rule.startsWith("between:")) {
        const [min, max] = rule.slice(8).split(",").map(Number);
        const actual = size();
        if (!(actual >= min && actual <= max)) {
          fail(
            type === "numeric"
              ? `The ${name} field must be between ${min} and ${max}.`
              : type === "array"
                ? `The ${name} field must have between ${min} and ${max} items.`
                : `The ${name} field must be between ${min} and ${max} characters.`,
          );
        }
      }
    }
  }

  const messages = Object.values(errors).flat();
  if (messages.length > 0) {
    const more = messages.length - 1;

    return {
      ok: false,
      message: more === 0 ? messages[0] : `${messages[0]} (and ${more} more ${more === 1 ? "error" : "errors"})`,
      errors,
    };
  }

  const context = lookup(data, "context");

  return {
    ok: true,
    data: {
      prompt: lookup(data, "prompt").value as string,
      context: context.present && isPhpArray(context.value) ? (context.value as Record<string, unknown>) : {},
    },
  };
}
