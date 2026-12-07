import { describe, expect, it } from "vitest";
import { cleanInput, isPhpInteger, isPhpNumeric, validate, validationErrorResponse } from "@/lib/admin/validation";

describe("Laravel validation port", () => {
  it("summarises like ValidationException: first message and the count of the others", async () => {
    expect(await validationErrorResponse({ a: ["One."] }).json()).toEqual({ message: "One.", errors: { a: ["One."] } });
    expect(await validationErrorResponse({ a: ["One.", "Two."], b: ["Three."] }).json()).toEqual({
      message: "One. (and 2 more errors)",
      errors: { a: ["One.", "Two."], b: ["Three."] },
    });
  });

  it("stops an attribute after a failed required, but runs every other rule", async () => {
    const result = await validate({ name: 5 }, { name: ["required", "string", { max: 0 }], other: ["required", "string"] });
    expect(result).toEqual({
      ok: false,
      errors: {
        name: ["The name field must be a string.", "The name field must not be greater than 0 characters."],
        other: ["The other field is required."],
      },
    });
  });

  it("skips absent keys for sometimes, null for nullable, and returns only the validated keys", async () => {
    const result = await validate({ note: null, extra: "dropped", count: "3" }, { title: ["sometimes", "string"], note: ["nullable", "string"], count: ["integer", { min: 1 }] });
    expect(result).toEqual({ ok: true, data: { note: null, count: "3" } });
  });

  it("checks numbers like PHP's is_numeric and FILTER_VALIDATE_INT", () => {
    expect([1, 0.5, "1.5", "-2", ".5", "1e3", " 7"].every(isPhpNumeric)).toBe(true);
    expect(["abc", "", "1,5", true, null, Number.NaN].some(isPhpNumeric)).toBe(false);
    expect([1, "12", "-3", "0", true].every(isPhpInteger)).toBe(true);
    expect(["012", "1.0", 1.5, false, null].some(isPhpInteger)).toBe(false);
  });

  it("trims strings and turns empty ones into null, except passwords, like Laravel's middleware", () => {
    expect(cleanInput({ name: "  Ada ", note: "   ", password: "  secret  ", rows: [{ id: " 1 " }], n: 0, ok: false })).toEqual({
      name: "Ada",
      note: null,
      password: "  secret  ",
      rows: [{ id: "1" }],
      n: 0,
      ok: false,
    });
  });
});
