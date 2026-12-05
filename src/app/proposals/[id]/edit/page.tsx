import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Alert } from "@/components/alert";
import { getBarangays } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { updateProposal } from "../../actions";
import { ProposalForm } from "../../proposal-form";

export const metadata: Metadata = { title: "Edit proposal" };

export default async function EditProposalPage({ params }: PageProps<"/proposals/[id]/edit">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id)) {
    notFound();
  }

  const supabase = await createClient();
  const [{ data: proposal }, barangays, { data: auth }] = await Promise.all([
    supabase.from("site_proposals").select("*").eq("id", id).maybeSingle(),
    getBarangays(),
    supabase.auth.getUser(),
  ]);
  if (!proposal) {
    notFound();
  }
  const editable = proposal.created_by === auth.user?.id && proposal.status === "pending";

  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-semibold">Edit proposal</h1>
      <div className="card mt-6 p-6">
        {editable ? (
          <ProposalForm
            action={updateProposal.bind(null, id)}
            barangays={barangays}
            submitLabel="Save changes"
            initial={{
              title: proposal.title,
              barangay_id: proposal.barangay_id,
              land_use: proposal.land_use,
              area_ha: Number(proposal.area_ha),
              notes: proposal.notes,
            }}
          />
        ) : (
          <Alert tone="info">Only the person who filed this proposal can edit it, and only while it is pending.</Alert>
        )}
      </div>
    </div>
  );
}
