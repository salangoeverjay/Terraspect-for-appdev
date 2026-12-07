import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isRole, isStaffRole, SIGNED_OUT, type Role, type SessionInfo } from "@/lib/roles";

/** A row of public.profiles. */
export type Profile = {
  id: string;
  full_name: string;
  email: string;
  role: Role;
};

/** What requireRole() hands a route handler once the caller is allowed in. */
export type RoleContext = {
  user: User;
  profile: Profile;
  supabase: SupabaseClient;
};

type Lookup = { user: User | null; profile: Profile | null; supabase: SupabaseClient | null };

/** Reads the signed-in Supabase user and their profile from the session cookies. */
async function lookupUser(): Promise<Lookup> {
  if (!isSupabaseConfigured) {
    return { user: null, profile: null, supabase: null };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { user: null, profile: null, supabase };
  }

  const { data } = await supabase.from("profiles").select("id, full_name, email, role").eq("id", user.id).maybeSingle();
  const profile: Profile = {
    id: user.id,
    full_name: (data?.full_name as string | undefined) ?? "",
    email: (data?.email as string | undefined) || user.email || "",
    role: isRole(data?.role) ? data.role : "viewer",
  };

  return { user, profile, supabase };
}

/** The current session for pages and GET /api/me: { user: null, role: "public" } when signed out. */
export async function getSessionInfo(): Promise<SessionInfo> {
  const { user, profile } = await lookupUser();
  if (!user || !profile) {
    return SIGNED_OUT;
  }

  return {
    user: {
      id: user.id,
      name: profile.full_name.trim() || profile.email.split("@")[0] || "User",
      email: profile.email,
      role: profile.role,
    },
    role: profile.role,
    isStaff: isStaffRole(profile.role),
  };
}

/**
 * Route-handler guard, like Laravel's `role:` middleware: returns the user, profile and a Supabase
 * client acting as that user, or a JSON response to send back (401 signed out, 403 wrong role).
 *
 *   const auth = await requireRole(["admin", "planner"]);
 *   if (auth instanceof Response) return auth;
 */
export async function requireRole(roles: Role[]): Promise<RoleContext | NextResponse> {
  const { user, profile, supabase } = await lookupUser();

  if (!user || !profile || !supabase) {
    return NextResponse.json({ message: "Unauthenticated." }, { status: 401 });
  }

  if (!roles.includes(profile.role)) {
    return NextResponse.json({ message: "You do not have permission to do this." }, { status: 403 });
  }

  return { user, profile, supabase };
}

/** Staff-only pages (Reports, Admin): anyone who is not an admin or planner goes to the dashboard. */
export async function requireStaffPage(): Promise<SessionInfo> {
  const session = await getSessionInfo();
  if (!session.isStaff) {
    redirect("/dashboard");
  }

  return session;
}
