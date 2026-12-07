/** Account roles stored in public.profiles.role. */
export type Role = "admin" | "planner" | "viewer";

/** The role the app runs as: "public" when nobody is signed in. */
export type SessionRole = Role | "public";

/** Roles that may use the LGU Admin (staff) mode: Reports, Admin and the staff actions. */
export const STAFF_ROLES: Role[] = ["admin", "planner"];

/** The signed-in user as the shell and the screens see it (Laravel's LGU user payload). */
export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

/** What GET /api/me returns and what useSession() exposes. */
export type SessionInfo = {
  user: SessionUser | null;
  role: SessionRole;
  isStaff: boolean;
};

export const SIGNED_OUT: SessionInfo = { user: null, role: "public", isStaff: false };

export function isRole(value: unknown): value is Role {
  return value === "admin" || value === "planner" || value === "viewer";
}

export function isStaffRole(role: SessionRole | null | undefined): boolean {
  return role === "admin" || role === "planner";
}

/** The Supabase Auth user fields the session needs. */
export type AuthUserFields = { id: string; email?: string | null };

/** The public.profiles fields the session needs: name and role only (its email copy can go stale). */
export type ProfileFields = { full_name?: string | null; role?: unknown } | null;

/**
 * Builds the session from the Supabase Auth user and their profile. The email always comes from
 * Supabase Auth (it is what signing in checks); the profile supplies the name and the role.
 */
export function sessionFromAuth(authUser: AuthUserFields, profile: ProfileFields): SessionInfo {
  const email = authUser.email ?? "";
  const role: Role = isRole(profile?.role) ? profile.role : "viewer";
  const name = (profile?.full_name ?? "").trim() || email.split("@")[0] || "User";

  return { user: { id: authUser.id, name, email, role }, role, isStaff: isStaffRole(role) };
}
