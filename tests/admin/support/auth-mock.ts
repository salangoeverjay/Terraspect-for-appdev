// Test double for @/lib/server/auth (which needs Next's cookies): requireRole() answers like the
// real guard (401 signed out, 403 wrong role) from the PGlite profiles, and hands the route a
// Supabase stub acting as the signed-in user, so RLS applies to everything the route writes.
//
//   vi.mock("@/lib/server/auth", async () => (await import("./support/auth-mock")).authModule);
// (tests/admin/admin-reports.test.ts does this for every admin and report suite)
import type { PGlite } from "@electric-sql/pglite";
import { NextResponse } from "next/server";
import { pgliteSupabase } from "./pglite-supabase";

type Role = "admin" | "planner" | "viewer";

export const ADMIN = "00000000-0000-0000-0000-00000000000a";
export const PLANNER = "00000000-0000-0000-0000-00000000000b";
export const VIEWER = "00000000-0000-0000-0000-00000000000c";
export const SECOND_ADMIN = "00000000-0000-0000-0000-00000000000e";

const state: { db: PGlite | null; userId: string | null } = { db: null, userId: null };

/** Signs the test in as `userId` (null: signed out) on `db`. */
export function actAs(db: PGlite, userId: string | null): void {
  state.db = db;
  state.userId = userId;
}

/** Adds the test accounts: Ada Admin, Pia Planner and Vic Viewer (and Sam Second, an admin, when asked). */
export async function addTestUsers(db: PGlite, { secondAdmin = false } = {}): Promise<void> {
  await db.exec(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('${ADMIN}', 'admin@test.local', '{"full_name":"Ada Admin"}'),
      ('${PLANNER}', 'planner@test.local', '{"full_name":"Pia Planner"}'),
      ('${VIEWER}', 'viewer@test.local', '{"full_name":"Vic Viewer"}')
      ${secondAdmin ? `, ('${SECOND_ADMIN}', 'second@test.local', '{"full_name":"Sam Second"}')` : ""};
    update public.profiles set role = 'admin' where id = '${ADMIN}';
    update public.profiles set role = 'planner' where id = '${PLANNER}';
    ${secondAdmin ? `update public.profiles set role = 'admin' where id = '${SECOND_ADMIN}';` : ""}
  `);
}

async function lookup(): Promise<{ id: string; full_name: string; email: string; role: Role } | null> {
  if (!state.db || !state.userId) {
    return null;
  }
  const { rows } = await state.db.query<{ full_name: string; email: string; role: Role }>(
    "select full_name, email, role from public.profiles where id = $1",
    [state.userId],
  );
  return rows[0] ? { id: state.userId, ...rows[0] } : null;
}

export const authModule = {
  async requireRole(roles: Role[]) {
    const profile = await lookup();
    if (!profile || !state.db) {
      return NextResponse.json({ message: "Unauthenticated." }, { status: 401 });
    }
    if (!roles.includes(profile.role)) {
      return NextResponse.json({ message: "You do not have permission to do this." }, { status: 403 });
    }
    return { user: { id: profile.id, email: profile.email }, profile, supabase: pgliteSupabase(state.db, profile.id) };
  },

  async getSessionInfo() {
    const profile = await lookup();
    if (!profile) {
      return { user: null, role: "public", isStaff: false };
    }
    return {
      user: { id: profile.id, name: profile.full_name, email: profile.email, role: profile.role },
      role: profile.role,
      isStaff: profile.role === "admin" || profile.role === "planner",
    };
  },
};
