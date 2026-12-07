import { describe, expect, it, vi } from "vitest";
import { CONFIRM_FAILED_NOTICE, confirmFailedUrl, confirmNoticeFrom, withoutConfirmParam } from "@/lib/confirm-notice";

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      exchangeCodeForSession: async () => ({ error: new Error("code verifier missing") }),
      verifyOtp: async () => ({ error: null }),
    },
  }),
}));

describe("email confirmation notice", () => {
  it("is shown when the auth callback reports a failed confirmation", () => {
    expect(confirmNoticeFrom("?confirm=failed")).toBe(CONFIRM_FAILED_NOTICE);
    expect(confirmNoticeFrom("?x=1&confirm=failed")).toBe(CONFIRM_FAILED_NOTICE);
    expect(CONFIRM_FAILED_NOTICE).toContain("try signing in");
  });

  it("is not shown otherwise", () => {
    expect(confirmNoticeFrom("")).toBeNull();
    expect(confirmNoticeFrom("?confirm=ok")).toBeNull();
    expect(confirmNoticeFrom("?barangay=Cagangohan")).toBeNull();
  });

  it("drops only the confirm parameter from the address", () => {
    expect(withoutConfirmParam("https://t.example/dashboard?confirm=failed")).toBe("/dashboard");
    expect(withoutConfirmParam("https://t.example/map?barangay=A&confirm=failed#x")).toBe("/map?barangay=A#x");
  });

  it("is what the auth callback asks for when a confirmation link fails", async () => {
    const { GET } = await import("@/app/auth/callback/route");
    const { NextRequest } = await import("next/server");
    const response = await GET(new NextRequest("https://t.example/auth/callback?code=abc"));
    const location = new URL(response.headers.get("location")!);
    expect(location.href).toBe(confirmFailedUrl("https://t.example").href);
    expect(confirmNoticeFrom(location.search)).toBe(CONFIRM_FAILED_NOTICE);
  });
});
