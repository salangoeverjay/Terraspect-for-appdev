import type { Metadata } from "next";
import { getBarangays } from "@/lib/data";
import { createProposal } from "../actions";
import { ProposalForm } from "../proposal-form";

export const metadata: Metadata = { title: "New proposal" };

export default async function NewProposalPage() {
  const barangays = await getBarangays();
  return (
    <div className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-semibold">New site proposal</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Suggest a site. A planner will approve or reject it.</p>
      <div className="card p-6">
        <ProposalForm action={createProposal} barangays={barangays} submitLabel="File proposal" />
      </div>
    </div>
  );
}
