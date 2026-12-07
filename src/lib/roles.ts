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
