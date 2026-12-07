import { describe, expect, it } from "vitest";
import { safeRedirectUrl } from "@/lib/safe-redirect";

const origin = "https://terraspec.example";

describe("auth callback redirect target", () => {
  it("keeps a path on this site", () => {
    expect(safeRedirectUrl("/suitability", origin).href).toBe(`${origin}/suitability`);
    expect(safeRedirectUrl("/map?barangay=Cagangohan", origin).href).toBe(`${origin}/map?barangay=Cagangohan`);
  });

  it.each(["/\\evil.com", "/\\evil.com/x", "//evil.com", "https://evil.com", "javascript:alert(1)"])(
    "sends %s to the dashboard",
    (next) => {
      expect(safeRedirectUrl(next, origin).href).toBe(`${origin}/dashboard`);
    },
  );

  it("uses the dashboard when next is missing", () => {
    expect(safeRedirectUrl(null, origin).href).toBe(`${origin}/dashboard`);
    expect(safeRedirectUrl("", origin).href).toBe(`${origin}/dashboard`);
  });
});
