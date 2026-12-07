import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabaseKey, supabaseUrl } from "./config";

/**
 * Supabase client for the browser (sign in, sign up, sign out, password change). It keeps the
 * session in cookies, so route handlers and pages see the same signed-in user. Null when the
 * project keys are missing.
 */
export function createClient(): SupabaseClient | null {
  return isSupabaseConfigured ? createBrowserClient(supabaseUrl, supabaseKey) : null;
}
