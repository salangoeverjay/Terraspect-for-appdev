"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { LAND_USES, type LandUse } from "@/lib/land-uses";
import { createClient } from "@/lib/supabase/server";

export type ProposalFormState = { error?: string };

type ProposalInput = { barangay_id: number; land_use: LandUse; title: string; area_ha: number; notes: string };

/** Validates the proposal form; returns the clean values or an error message. */
function readProposal(formData: FormData): ProposalInput | string {
  const title = String(formData.get("title") ?? "").trim();
  const barangayId = Number(formData.get("barangay_id"));
  const landUse = String(formData.get("land_use") ?? "");
  const area = Number(formData.get("area_ha"));
  const notes = String(formData.get("notes") ?? "").trim();

  if (title.length < 3 || title.length > 120) {
    return "Give the proposal a title of 3 to 120 characters.";
  }
  if (!Number.isInteger(barangayId) || barangayId <= 0) {
    return "Choose a barangay.";
  }
  if (!LAND_USES.includes(landUse as LandUse)) {
    return "Choose a land use.";
  }
  if (!Number.isFinite(area) || area <= 0) {
    return "Enter the site area in hectares (more than 0).";
  }
  if (notes.length > 2000) {
    return "Keep the notes under 2,000 characters.";
  }

  return { barangay_id: barangayId, land_use: landUse as LandUse, title, area_ha: area, notes };
}

export async function createProposal(_prev: ProposalFormState, formData: FormData): Promise<ProposalFormState> {
  const input = readProposal(formData);
  if (typeof input === "string") {
    return { error: input };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("site_proposals").insert(input);
  if (error) {
    return { error: error.message };
  }

  revalidatePath("/proposals");
  redirect("/proposals?saved=created");
}

export async function updateProposal(id: number, _prev: ProposalFormState, formData: FormData): Promise<ProposalFormState> {
  const input = readProposal(formData);
  if (typeof input === "string") {
    return { error: input };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.from("site_proposals").update(input).eq("id", id).select("id");
  if (error) {
    return { error: error.message };
  }
  if (!data?.length) {
    return { error: "You can't edit this proposal." };
  }

  revalidatePath("/proposals");
  redirect("/proposals?saved=updated");
}

export async function deleteProposal(id: number): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("site_proposals").delete().eq("id", id).select("id");

  revalidatePath("/proposals");
  redirect(error || !data?.length ? "/proposals?error=delete" : "/proposals?saved=deleted");
}

export async function reviewProposal(id: number, formData: FormData): Promise<void> {
  const status = String(formData.get("status") ?? "");
  const note = String(formData.get("review_note") ?? "").trim().slice(0, 500);
  if (!["approved", "rejected", "pending"].includes(status)) {
    redirect("/proposals?error=review");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.from("site_proposals").update({ status, review_note: note }).eq("id", id).select("id");

  revalidatePath("/proposals");
  redirect(error || !data?.length ? "/proposals?error=review" : "/proposals?saved=reviewed");
}
