// The Laravel validator subset: rules, messages, wildcard order and the request-input middleware.
import { describe, expect, it } from "vitest";
import { cleanInput, isInteger, isNumeric, jsonInput, queryInput, validate } from "@/lib/suitability/validation";

describe("request input", () => {
  it("trims strings and turns empty ones into null (TrimStrings, ConvertEmptyStringsToNull)", () => {
    expect(cleanInput({ a: "  x ", b: "   ", c: [" 1", ""], d: { e: "​q" }, f: 3 })).toEqual({ a: "x", b: null, c: ["1", null], d: { e: "q" }, f: 3 });
  });

  it("parses the query string like PHP: last value wins, key[] collects", () => {
    expect(queryInput(new URLSearchParams("analysis_type=a&analysis_type=b&x[]=1&x[]=2&y="))).toEqual({ analysis_type: "b", x: ["1", "2"], y: null });
  });

  it("reads a JSON body over the query string; a non-object body counts as empty", async () => {
    const post = (body: string) => new Request("http://localhost/api/x?query=from-url&other=1", { method: "POST", body });
    expect(await jsonInput(post('{"query":" from body "}'))).toEqual({ query: "from body", other: "1" });
    expect(await jsonInput(post("not json"))).toEqual({ query: "from-url", other: "1" });
    expect(await jsonInput(post("[1,2]"))).toEqual({ query: "from-url", other: "1" });
  });
});

describe("PHP type checks", () => {
  it("is_numeric", () => {
    for (const value of [1, 0.5, "1", " 1", "1 ", "-1.5", ".5", "5.", "1e3", "+2"]) {
      expect(isNumeric(value), String(value)).toBe(true);
    }
    for (const value of ["", "abc", "1/3", "0x1A", true, null, [], "1e", Number.NaN]) {
      expect(isNumeric(value), String(value)).toBe(false);
    }
  });

  it("FILTER_VALIDATE_INT", () => {
    for (const value of [4, "4", "+4", "-4", "0", 4.0, " 4 ", true]) {
      expect(isInteger(value), String(value)).toBe(true);
    }
    for (const value of ["4.5", 4.5, "04", "abc", "", false, null, [4]]) {
      expect(isInteger(value), String(value)).toBe(false);
    }
  });
});

describe("validate", () => {
  it("stops at a failed required rule, keeps checking after other failures", async () => {
    const result = await validate({ use_subtype: 12345 }, { query: ["required", "string", "max:5"], use_subtype: ["nullable", "string", "max:2"] });
    expect(result).toStrictEqual({
      message: "The query field is required. (and 2 more errors)",
      errors: {
        query: ["The query field is required."],
        use_subtype: ["The use subtype field must be a string.", "The use subtype field must not be greater than 2 characters."],
      },
    });
  });

  it("skips nullable fields that are null and sometimes fields that are absent", async () => {
    expect(await validate({ zone_unit_id: null }, { zone_unit_id: ["nullable", "integer"], analysis_type: ["sometimes", "in:a"] })).toBeNull();
  });

  it("expands wildcards in data order and uses the attribute type for size messages", async () => {
    const rules = { matrix: ["required", "array", "min:2"], "matrix.*": ["required", "array"], "matrix.*.*": ["required", "numeric", "min:0.0001", "max:9"] };
    expect(await validate({ matrix: [[1, "x"], 5, [10, 0, null]] }, rules)).toStrictEqual({
      message: "The matrix.1 field must be an array. (and 4 more errors)",
      errors: {
        "matrix.1": ["The matrix.1 field must be an array."],
        "matrix.0.1": ["The matrix.0.1 field must be a number."],
        "matrix.2.0": ["The matrix.2.0 field must not be greater than 9."],
        "matrix.2.1": ["The matrix.2.1 field must be at least 0.0001."],
        "matrix.2.2": ["The matrix.2.2 field is required."],
      },
    });
    expect((await validate({ matrix: [[1]] }, rules))?.errors.matrix).toEqual(["The matrix field must have at least 2 items."]);
    expect((await validate({ matrix: "ab" }, rules))?.errors.matrix).toEqual(["The matrix field must be an array."]);
    expect((await validate({ matrix: [] }, rules))?.errors.matrix).toEqual(["The matrix field is required."]);
  });

  it("uses custom messages, wildcard keys included", async () => {
    const result = await validate(
      { matrix: [[1, 1], [1]] },
      { matrix: ["required", "array", "size:3"], "matrix.*": ["required", "array", "size:2"] },
      { messages: { "matrix.size": "Rows!", "matrix.*.size": "Columns!" } },
    );
    expect(result?.errors).toStrictEqual({ matrix: ["Rows!"], "matrix.1": ["Columns!"] });
  });

  it("runs exists lookups and the in rule on strings", async () => {
    const exists = { zone_unit_id: async (value: unknown) => value === "4" };
    expect(await validate({ analysis_type: "commercial", zone_unit_id: "4" }, { analysis_type: ["required", "in:commercial,residential"], zone_unit_id: ["required", "integer", "exists"] }, { exists })).toBeNull();
    expect((await validate({ analysis_type: ["commercial"] }, { analysis_type: ["required", "in:commercial"] }))?.message).toBe("The selected analysis type is invalid.");
  });
});
