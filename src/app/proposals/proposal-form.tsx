"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert } from "@/components/alert";
import { SubmitButton } from "@/components/submit-button";
import { LAND_USES, LAND_USE_LABELS } from "@/lib/land-uses";
import type { ProposalFormState } from "./actions";

type Values = { title: string; barangay_id: number | ""; land_use: string; area_ha: number | ""; notes: string };

/** Create/edit form for a site proposal. */
export function ProposalForm({
  action,
  barangays,
  initial,
  submitLabel,
}: {
  action: (prev: ProposalFormState, formData: FormData) => Promise<ProposalFormState>;
  barangays: { id: number; name: string }[];
  initial?: Values;
  submitLabel: string;
}) {
  const [state, formAction] = useActionState(action, {});
  const values: Values = initial ?? { title: "", barangay_id: "", land_use: "commercial", area_ha: "", notes: "" };

  return (
    <form action={formAction} className="space-y-4">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <div>
        <label htmlFor="title" className="label">Title</label>
        <input id="title" name="title" defaultValue={values.title} required minLength={3} maxLength={120} className="field" placeholder="e.g. Public market extension" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="barangay_id" className="label">Barangay</label>
          <select id="barangay_id" name="barangay_id" defaultValue={values.barangay_id} required className="field">
            <option value="" disabled>Choose a barangay</option>
            {barangays.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="land_use" className="label">Land use</label>
          <select id="land_use" name="land_use" defaultValue={values.land_use} required className="field">
            {LAND_USES.map((use) => (
              <option key={use} value={use}>{LAND_USE_LABELS[use]}</option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="area_ha" className="label">Site area (hectares)</label>
        <input id="area_ha" name="area_ha" type="number" step="0.01" min="0.01" defaultValue={values.area_ha} required className="field" />
      </div>
      <div>
        <label htmlFor="notes" className="label">Notes</label>
        <textarea id="notes" name="notes" rows={4} maxLength={2000} defaultValue={values.notes} className="field" placeholder="Why this site, access roads, landowner, and so on" />
      </div>
      <div className="flex flex-wrap gap-3">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Link href="/proposals" className="btn-secondary">Cancel</Link>
      </div>
    </form>
  );
}
