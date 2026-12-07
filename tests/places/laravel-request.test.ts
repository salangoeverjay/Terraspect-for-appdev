import { describe, expect, it } from "vitest";
import { isPhpInteger, laravelTrim, parseQuery, phpIsNumeric, PhpArray, readInput, ValidationErrors } from "@/lib/places/laravel-request";

const parse = (query: string) => JSON.parse(JSON.stringify(parseQuery(new URLSearchParams(query))));

describe("parseQuery (PHP parse_str + TrimStrings + ConvertEmptyStringsToNull)", () => {
  it("builds lists, indexed and keyed arrays", () => {
    expect(parse("zones[]=GR&zones[]=C")).toEqual({ zones: ["GR", "C"] });
    expect(parse("zones[1]=GR&zones[]=C")).toEqual({ zones: { 1: "GR", 2: "C" } });
    expect(parse("zones[a]=GR")).toEqual({ zones: { a: "GR" } });
    expect(parse("a[b][]=1&a[b][]=2")).toEqual({ a: { b: ["1", "2"] } });
  });

  it("lets a later plain value replace an array and the other way round", () => {
    expect(parse("zones[]=GR&zones=C")).toEqual({ zones: "C" });
    expect(parse("zones=C&zones[]=GR")).toEqual({ zones: ["GR"] });
  });

  it("turns dots and spaces in names into underscores and keeps an unclosed bracket as '_'", () => {
    expect(parse("min.area ha=1")).toEqual({ min_area_ha: "1" });
    expect(parse("a[b=1")).toEqual({ a_b: "1" });
  });

  it("trims strings and turns empty ones into null, inside arrays too", () => {
    expect(parse("hazard=%20flood%0A&zones[]=&q=%E2%80%8B")).toEqual({ hazard: "flood", zones: [null], q: null });
  });

  it("is a PhpArray whose list check follows PHP", () => {
    const list = parseQuery(new URLSearchParams("x[]=1&x[]=2")).get("x");
    expect(list).toBeInstanceOf(PhpArray);
    expect((list as PhpArray).isList()).toBe(true);
  });
});

describe("PHP value checks", () => {
  it("laravelTrim strips invisible characters as Str::trim does", () => {
    expect(laravelTrim(" ﻿ hi ​\t")).toBe("hi");
  });

  it("phpIsNumeric follows is_numeric", () => {
    for (const yes of ["1", "-1.5", ".5", "5.", "1e3", " 7", "7 ", 3]) {
      expect(phpIsNumeric(yes)).toBe(true);
    }
    for (const no of ["", "abc", "0x1A", "1e", ".", null, true, "1 2"]) {
      expect(phpIsNumeric(no)).toBe(false);
    }
  });

  it("isPhpInteger follows filter_var(FILTER_VALIDATE_INT)", () => {
    for (const yes of ["12", "+12", "-3", "0", "9223372036854775807", "-9223372036854775808", 4]) {
      expect(isPhpInteger(yes)).toBe(true);
    }
    for (const no of ["012", "1.0", "1e2", "abc", "9223372036854775808", "-9223372036854775809", 1.5, null]) {
      expect(isPhpInteger(no)).toBe(false);
    }
  });
});

describe("ValidationErrors", () => {
  it("summarises like ValidationException::summarize", () => {
    const errors = new ValidationErrors();
    errors.add("question", "The :attribute field must be a string.");
    expect(errors.toResult().body.message).toBe("The question field must be a string.");
    errors.add("question", "The :attribute field must be at least 3 characters.");
    expect(errors.toResult().body.message).toBe("The question field must be a string. (and 1 more error)");
    errors.add("min_area_ha", "The :attribute field must be a number.");
    expect(errors.toResult()).toStrictEqual({
      status: 422,
      body: {
        message: "The question field must be a string. (and 2 more errors)",
        errors: {
          question: ["The question field must be a string.", "The question field must be at least 3 characters."],
          min_area_ha: ["The min area ha field must be a number."],
        },
      },
    });
  });
});

describe("readInput (the POST body Laravel reads)", () => {
  // An empty PHP array encodes as []
  const read = async (contentType: string | null, body: string, query = "") => {
    const headers = contentType === null ? undefined : { "Content-Type": contentType };
    return JSON.parse(JSON.stringify(await readInput(new Request(`http://localhost/api/map/interpret${query}`, { method: "POST", headers, body }))));
  };

  it("reads JSON when the Content-Type contains /json or +json, case-sensitively like isJson()", async () => {
    expect(await read("application/json", '{"question":" hi there "}')).toEqual({ question: "hi there" });
    expect(await read("application/vnd.api+json; charset=utf-8", '{"question":"x"}')).toEqual({ question: "x" });
    expect(await read("Application/JSON", '{"question":"x"}')).toEqual([]);
  });

  it("reads a form body only for application/x-www-form-urlencoded", async () => {
    expect(await read("application/x-www-form-urlencoded; charset=UTF-8", "question=show+farmland")).toEqual({ question: "show farmland" });
    expect(await read("text/plain", "question=show+farmland")).toEqual([]);
    expect(await read(null, "question=show+farmland")).toEqual([]);
  });

  it("fills keys the body lacks from the query string", async () => {
    expect(await read("text/plain", "ignored", "?question=from+query")).toEqual({ question: "from query" });
    expect(await read("application/json", '{"question":"body"}', "?question=query&extra=1")).toEqual({ question: "body", extra: "1" });
  });
});
