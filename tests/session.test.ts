import { describe, expect, it } from "vitest";
import { sessionFromAuth } from "@/lib/roles";

describe("session built from Supabase Auth and the profile", () => {
  it("takes the email from Supabase Auth, not from the profile's copy", () => {
    const profileRow = { full_name: "Ana Cruz", role: "planner", email: "old@panabo.gov.ph" };
    const session = sessionFromAuth({ id: "u1", email: "new@panabo.gov.ph" }, profileRow);

    expect(session.user?.email).toBe("new@panabo.gov.ph");
    expect(session).toEqual({
      user: { id: "u1", name: "Ana Cruz", email: "new@panabo.gov.ph", role: "planner" },
      role: "planner",
      isStaff: true,
    });
  });

  it("treats admins and planners as staff, viewers as not", () => {
    expect(sessionFromAuth({ id: "a", email: "a@x.ph" }, { full_name: "A", role: "admin" }).isStaff).toBe(true);
    expect(sessionFromAuth({ id: "v", email: "v@x.ph" }, { full_name: "V", role: "viewer" }).isStaff).toBe(false);
  });

  it("falls back to a viewer named after the email when the profile is missing or odd", () => {
    expect(sessionFromAuth({ id: "u2", email: "juan@panabo.gov.ph" }, null)).toEqual({
      user: { id: "u2", name: "juan", email: "juan@panabo.gov.ph", role: "viewer" },
      role: "viewer",
      isStaff: false,
    });
    expect(sessionFromAuth({ id: "u3", email: null }, { full_name: " ", role: "superuser" }).user).toEqual({
      id: "u3",
      name: "User",
      email: "",
      role: "viewer",
    });
  });
});
