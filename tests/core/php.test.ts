import { describe, expect, it } from "vitest";
import { decimalString, phpRound, phpTrim, toFloat } from "@/lib/core/php";

describe("phpRound", () => {
  it("rounds half away from zero like PHP round()", () => {
    expect(phpRound(0.5, 0)).toBe(1);
    expect(phpRound(-0.5, 0)).toBe(-1);
    expect(phpRound(2.5, 0)).toBe(3);
    expect(phpRound(1.955, 2)).toBe(1.96);
    expect(phpRound(-1.955, 2)).toBe(-1.96);
  });

  it("pre-rounds to 15 significant digits, so decimal midpoints stored just below .5 round up (PHP <= 8.3)", () => {
    // Products the stored Laravel results rounded up: 0.15 * 0.019, 0.1 * 0.6395, 0.3 * 0.8985
    expect(phpRound(0.15 * 0.019, 4)).toBe(0.0029);
    expect(phpRound(0.1 * 0.6395, 4)).toBe(0.064);
    expect(phpRound(0.3 * 0.8985, 4)).toBe(0.2696);
    // 0.285 * 100 = 28.499999999999996 in binary floating point
    expect(phpRound(0.285, 2)).toBe(0.29);
    expect(phpRound(1.005, 2)).toBe(1.01);
    expect(phpRound(0.12345, 4)).toBe(0.1235);
  });

  it("leaves values that already have few enough decimals alone", () => {
    expect(phpRound(0.1, 4)).toBe(0.1);
    expect(phpRound(46.8, 1)).toBe(46.8);
    expect(phpRound(0, 4)).toBe(0);
    expect(phpRound(12, 2)).toBe(12);
  });

  it("rounds to tens with negative places", () => {
    expect(phpRound(1250, -2)).toBe(1300);
    expect(phpRound(1249, -2)).toBe(1200);
  });
});

describe("toFloat", () => {
  it("reads pgsql numeric strings and numbers like PHP (float)", () => {
    expect(toFloat("1553.00")).toBe(1553);
    expect(toFloat(0.25)).toBe(0.25);
    expect(toFloat(null)).toBe(0);
    expect(toFloat(undefined)).toBe(0);
    expect(toFloat("abc")).toBe(0);
    expect(toFloat("12abc")).toBe(12);
  });
});

describe("decimalString", () => {
  it("formats like Laravel's decimal:N cast", () => {
    expect(decimalString(1553, 2)).toBe("1553.00");
    expect(decimalString("609.00", 2)).toBe("609.00");
    expect(decimalString(0.1, 4)).toBe("0.1000");
    expect(decimalString(0.12345, 4)).toBe("0.1235");
  });
});

describe("phpTrim", () => {
  it("strips only PHP's default characters", () => {
    expect(phpTrim(" \t\n\r\0\x0Bhi \n")).toBe("hi");
    expect(phpTrim("\u00a0hi")).toBe("\u00a0hi");
  });
});
