// Admin > Users (AdminController::users, storeUser, updateUser, deleteUser), admins only.
// Users are Supabase Auth accounts plus public.profiles (Ruling R3). Without a service-role key the
// app cannot create accounts or set passwords: people sign up themselves and an admin then sets
// their name and role here. Deleting goes through the admin_delete_user() database function.
import type { SupabaseClient } from "@supabase/supabase-js";
import { modelNotFound, unwrap } from "./http";
import { validate, validationErrorResponse } from "./validation";

export const ROLES = ["admin", "planner", "viewer"] as const;

/** POST /api/admin/users answer: accounts come from sign-up, not from this screen. */
export const ADD_USER_MESSAGE =
  "Accounts cannot be created here. Ask the person to create their own account in the TerraSpec sign-in dialog (\"Create one\"): it then appears in the user list as a viewer, and you can edit it to set their role.";

export const LAST_ADMIN_MESSAGE = "At least one administrator account must remain.";
export const OWN_ROLE_MESSAGE = "You cannot remove your own administrator role.";
export const OWN_ACCOUNT_MESSAGE = "You cannot delete your own account.";
export const EMAIL_UNCHANGEABLE_MESSAGE = "The email address cannot be changed here.";
export const PASSWORD_UNSETTABLE_MESSAGE = "Passwords cannot be set here: each user changes their own password after signing in.";

const FORBIDDEN_MESSAGE = "You do not have permission to do this.";

type ProfileRow = { id: string; full_name: string; email: string; role: string; created_at?: string };

/** A profile in Laravel's user shape ({id, name, email, role}). */
function userJson(row: ProfileRow): { id: string; name: string; email: string; role: string } {
  return { id: row.id, name: row.full_name, email: row.email, role: row.role };
}

async function findProfile(supabase: SupabaseClient, id: string): Promise<ProfileRow | null> {
  return unwrap(await supabase.from("profiles").select("id, full_name, email, role").eq("id", id).maybeSingle()) as ProfileRow | null;
}

async function adminCount(supabase: SupabaseClient): Promise<number> {
  const { count, error } = await supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin");
  if (error) {
    throw new Error(error.message);
  }
  return count ?? 0;
}

/** GET /api/admin/users: every account by name (the id is the Supabase Auth UUID). */
export async function listUsers(supabase: SupabaseClient): Promise<Response> {
  const rows = unwrap(await supabase.from("profiles").select("id, full_name, email, role, created_at").order("full_name")) as ProfileRow[];
  return Response.json(rows.map((row) => ({ ...userJson(row), created_at: row.created_at })));
}

/** POST /api/admin/users: always 422 (see ADD_USER_MESSAGE). */
export function storeUser(): Response {
  return Response.json({ message: ADD_USER_MESSAGE }, { status: 422 });
}

/** The database's refusal of a profile update, as Laravel's answer; null for any other error. */
export function profileUpdateRefusal(message: string): Response | null {
  if (message.includes("The last admin cannot lose the admin role")) {
    return Response.json({ message: LAST_ADMIN_MESSAGE }, { status: 422 });
  }
  if (message.includes("Only an admin can change roles")) {
    return Response.json({ message: FORBIDDEN_MESSAGE }, { status: 403 });
  }
  return null;
}

/** admin_delete_user()'s refusals, as Laravel's answers; null for any other error. */
export function deleteRefusal(message: string, id: string): Response | null {
  if (message.includes("You cannot delete your own account")) {
    return Response.json({ message: OWN_ACCOUNT_MESSAGE }, { status: 422 });
  }
  if (message.includes("The last admin cannot be deleted")) {
    return Response.json({ message: LAST_ADMIN_MESSAGE }, { status: 422 });
  }
  if (message.includes("User not found")) {
    return modelNotFound("User", id);
  }
  if (message.includes("Only an admin can delete users")) {
    return Response.json({ message: FORBIDDEN_MESSAGE }, { status: 403 });
  }
  return null;
}

/** PUT /api/admin/users/{id}: change the name and role. Email and password belong to the account. */
export async function updateUser(supabase: SupabaseClient, callerId: string, id: string, input: unknown): Promise<Response> {
  const user = await findProfile(supabase, id);
  if (!user) {
    return modelNotFound("User", id);
  }

  const result = await validate<{ name: string; role: string }>(
    input,
    {
      name: ["required", "string", { max: 255 }],
      email: ["sometimes", { rule: "unchanged", passes: (value) => value === user.email }],
      role: ["required", { in: ROLES }],
      password: ["nullable", { rule: "unsettable", passes: () => false }],
    },
    { "email.unchanged": EMAIL_UNCHANGEABLE_MESSAGE, "password.unsettable": PASSWORD_UNSETTABLE_MESSAGE },
  );
  if (!result.ok) {
    return validationErrorResponse(result.errors);
  }
  const { name, role } = result.data;

  if (user.role === "admin" && role !== "admin") {
    if ((await adminCount(supabase)) <= 1) {
      return Response.json({ message: LAST_ADMIN_MESSAGE }, { status: 422 });
    }
    if (id === callerId) {
      return Response.json({ message: OWN_ROLE_MESSAGE }, { status: 422 });
    }
  }

  // profiles has no updated_at column, and the API may update only full_name and role
  const { data, error } = await supabase.from("profiles").update({ full_name: name, role }).eq("id", id).select("id, full_name, email, role").maybeSingle();
  if (error) {
    const refusal = profileUpdateRefusal(error.message);
    if (refusal) {
      return refusal;
    }
    throw new Error(error.message);
  }
  if (!data) {
    return modelNotFound("User", id);
  }

  return Response.json({ message: "User updated.", data: userJson(data as ProfileRow) });
}

/** DELETE /api/admin/users/{id}: never your own account, never the last admin. */
export async function deleteUser(supabase: SupabaseClient, callerId: string, id: string): Promise<Response> {
  const user = await findProfile(supabase, id);
  if (!user) {
    return modelNotFound("User", id);
  }
  if (id === callerId) {
    return Response.json({ message: OWN_ACCOUNT_MESSAGE }, { status: 422 });
  }
  if (user.role === "admin" && (await adminCount(supabase)) <= 1) {
    return Response.json({ message: LAST_ADMIN_MESSAGE }, { status: 422 });
  }

  const { error } = await supabase.rpc("admin_delete_user", { target: id });
  if (error) {
    const refusal = deleteRefusal(error.message, id);
    if (refusal) {
      return refusal;
    }
    throw new Error(error.message);
  }

  return Response.json({ message: "User deleted." });
}
