"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type AccountFormState = { error?: string; success?: string };

/** Lets a signed-in user change their own display name (RLS limits the update to their own row). */
export async function updateName(_prev: AccountFormState, formData: FormData): Promise<AccountFormState> {
  const fullName = String(formData.get("full_name") ?? "").trim();
  if (fullName.length < 2 || fullName.length > 80) {
    return { error: "Enter a name of 2 to 80 characters." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "Sign in again." };
  }
  const { error } = await supabase.from("profiles").update({ full_name: fullName }).eq("id", user.id);
  if (error) {
    return { error: error.message };
  }

  revalidatePath("/", "layout");
  return { success: "Name saved." };
}
