import { describe, expect, it } from "vitest";
import { changePasswordError, newPasswordError, signInError, signUpError } from "@/lib/password-rules";

describe("password rules (Laravel's LguAuthController messages)", () => {
  it("accepts a strong new password", () => {
    expect(newPasswordError("Panabo2026City")).toBeNull();
  });

  it("rejects short, single-case and digit-free passwords", () => {
    expect(newPasswordError("")).toBe("The password field is required.");
    expect(newPasswordError("Short1a")).toBe("The password field must be at least 10 characters.");
    expect(newPasswordError("1234567890")).toBe("The password field must contain at least one letter.");
    expect(newPasswordError("lowercase123")).toBe("The password field must contain at least one uppercase and one lowercase letter.");
    expect(newPasswordError("NoNumbersHere")).toBe("The password field must contain at least one number.");
  });

  it("checks the change-password fields in Laravel's order", () => {
    expect(changePasswordError("", "Panabo2026City", "Panabo2026City")).toBe("The current password field is required.");
    expect(changePasswordError("Old2026Password", "", "")).toBe("The password field is required.");
    expect(changePasswordError("Old2026Password", "Panabo2026City", "Panabo2026Cit")).toBe("The password field confirmation does not match.");
    expect(changePasswordError("Panabo2026City", "Panabo2026City", "Panabo2026City")).toBe("The password field and current password must be different.");
    expect(changePasswordError("Old2026Password", "weakpass", "weakpass")).toBe("The password field must be at least 10 characters.");
    expect(changePasswordError("Old2026Password", "Panabo2026City", "Panabo2026City")).toBeNull();
  });

  it("validates sign-in and sign-up input", () => {
    expect(signInError("", "x")).toBe("The email field is required.");
    expect(signInError("not-an-email", "x")).toBe("The email field must be a valid email address.");
    expect(signInError("planner@panabo.gov.ph", "")).toBe("The password field is required.");
    expect(signInError("planner@panabo.gov.ph", "x")).toBeNull();
    expect(signUpError(" ", "planner@panabo.gov.ph", "Panabo2026City")).toBe("The name field is required.");
    expect(signUpError("Ana Cruz", "planner@panabo.gov.ph", "short")).toBe("The password field must be at least 10 characters.");
    expect(signUpError("Ana Cruz", "planner@panabo.gov.ph", "Panabo2026City")).toBeNull();
  });
});
