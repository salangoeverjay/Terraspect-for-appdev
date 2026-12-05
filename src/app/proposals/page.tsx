import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@/components/alert";
import { SubmitButton } from "@/components/submit-button";
import { SuitabilityBadge } from "@/components/suitability-badge";
import { getCurrentUser, getRanking } from "@/lib/data";
import { LAND_USE_LABELS, type LandUse } from "@/lib/land-uses";
import { createClient } from "@/lib/supabase/server";
import type { SuitabilityLevel } from "@/lib/suitability";
import { reviewProposal } from "./actions";
import { DeleteButton } from "./delete-button";

export const metadata: Metadata = { title: "Site proposals" };

type ProposalRow = {
  id: number;
  title: string;
  land_use: LandUse;
  area_ha: number;
  notes: string;
  status: "pending" | "approved" | "rejected";
  review_note: string;
  created_by: string;
  created_at: string;
  barangay_id: number;
  barangays: { name: string } | null;
  author: { full_name: string } | null;
};

const SAVED_MESSAGES: Record<string, string> = {
  created: "Proposal filed. A planner will review it.",
  updated: "Proposal updated.",
  deleted: "Proposal deleted.",
  reviewed: "Review saved.",
};
const ERROR_MESSAGES: Record<string, string> = {
  delete: "That proposal could not be deleted. It may already be reviewed, or it isn't yours.",
  review: "That review could not be saved. Only planners and admins can review proposals.",
};
const STATUS_STYLES = {
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  approved: "bg-green-50 text-green-800 border-green-200",
  rejected: "bg-red-50 text-red-800 border-red-200",
};

export default async function ProposalsPage({ searchParams }: PageProps<"/proposals">) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?next=/proposals");
  }
  const { saved, error, status: statusFilter } = await searchParams;
  const isReviewer = user.profile?.role === "admin" || user.profile?.role === "planner";
  const isAdmin = user.profile?.role === "admin";

  const supabase = await createClient();
  let query = supabase
    .from("site_proposals")
    .select("id, title, land_use, area_ha, notes, status, review_note, created_by, created_at, barangay_id, barangays(name), author:profiles!site_proposals_created_by_fkey(full_name)")
    .order("created_at", { ascending: false });
  if (statusFilter === "pending" || statusFilter === "approved" || statusFilter === "rejected") {
    query = query.eq("status", statusFilter);
  }
  const { data, error: loadError } = await query;
  const proposals = (data ?? []) as unknown as ProposalRow[];

  // Suitability of each proposal's barangay for its land use, so reviewers can judge it on evidence.
  const uses = [...new Set(proposals.map((p) => p.land_use))];
  const rankings = new Map(await Promise.all(uses.map(async (use) => [use, await getRanking(use)] as const)));
  const suitabilityOf = (p: ProposalRow) => rankings.get(p.land_use)?.find((r) => r.barangay.id === p.barangay_id);

  const filters = [
    { label: "All", value: undefined },
    { label: "Pending", value: "pending" },
    { label: "Approved", value: "approved" },
    { label: "Rejected", value: "rejected" },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Site proposals</h1>
          <p className="mt-1 text-sm text-muted">
            {isReviewer ? "All proposals from every user. Review the pending ones." : "Your proposals. You can edit or delete them until a planner reviews them."}
          </p>
        </div>
        <Link href="/proposals/new" className="btn-primary">New proposal</Link>
      </div>

      <div className="mt-5 space-y-3">
        {typeof saved === "string" && SAVED_MESSAGES[saved] && <Alert tone="success">{SAVED_MESSAGES[saved]}</Alert>}
        {typeof error === "string" && ERROR_MESSAGES[error] && <Alert tone="error">{ERROR_MESSAGES[error]}</Alert>}
        {loadError && <Alert tone="error">Could not load proposals: {loadError.message}</Alert>}
      </div>

      <nav aria-label="Filter by status" className="mt-5 flex gap-2">
        {filters.map((f) => (
          <Link
            key={f.label}
            href={f.value ? `/proposals?status=${f.value}` : "/proposals"}
            className={`rounded-full border px-3 py-1 text-sm ${statusFilter === f.value ? "border-brand-700 bg-brand-700 text-white" : "border-line bg-white hover:bg-brand-50"}`}
          >
            {f.label}
          </Link>
        ))}
      </nav>

      {proposals.length === 0 ? (
        <div className="card mt-5 p-10 text-center">
          <p className="font-medium">No proposals yet</p>
          <p className="mt-1 text-sm text-muted">File one to suggest a site for development or reforestation.</p>
        </div>
      ) : (
        <ul className="mt-5 space-y-4">
          {proposals.map((p) => {
            const suitability = suitabilityOf(p);
            const isOwner = p.created_by === user.id;
            const canEdit = isOwner && p.status === "pending";
            const canDelete = canEdit || isAdmin;
            return (
              <li key={p.id} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">{p.title}</h2>
                    <p className="mt-0.5 text-sm text-muted">
                      {p.barangays?.name} · {LAND_USE_LABELS[p.land_use]} · {Number(p.area_ha).toLocaleString()} ha
                      {isReviewer && ` · by ${p.author?.full_name || "a user"}`} · {new Date(p.created_at).toLocaleDateString("en-PH")}
                    </p>
                  </div>
                  <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_STYLES[p.status]}`}>{p.status}</span>
                </div>
                {p.notes && <p className="mt-3 whitespace-pre-line text-sm">{p.notes}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-paper px-3 py-2 text-sm">
                  <span className="text-muted">Barangay suitability for this use:</span>
                  {suitability ? (
                    <>
                      <strong>{suitability.percent.toFixed(1)}%</strong>
                      <SuitabilityBadge level={suitability.level as SuitabilityLevel} />
                    </>
                  ) : (
                    <span>Not assessed</span>
                  )}
                </div>
                {p.review_note && (
                  <p className="mt-3 text-sm">
                    <span className="font-medium">Reviewer note:</span> {p.review_note}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {canEdit && <Link href={`/proposals/${p.id}/edit`} className="btn-secondary">Edit</Link>}
                  {canDelete && <DeleteButton id={p.id} />}
                </div>
                {isReviewer && (
                  <form action={reviewProposal.bind(null, p.id)} className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
                    <div>
                      <label htmlFor={`status-${p.id}`} className="label">Decision</label>
                      <select id={`status-${p.id}`} name="status" defaultValue={p.status} className="field w-36">
                        <option value="pending">Pending</option>
                        <option value="approved">Approve</option>
                        <option value="rejected">Reject</option>
                      </select>
                    </div>
                    <div className="min-w-48 flex-1">
                      <label htmlFor={`note-${p.id}`} className="label">Note to the proposer</label>
                      <input id={`note-${p.id}`} name="review_note" defaultValue={p.review_note} maxLength={500} className="field" />
                    </div>
                    <SubmitButton pendingLabel="Saving…">Save review</SubmitButton>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
