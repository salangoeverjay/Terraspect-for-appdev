"use client";

import { useActionState, useState } from "react";
import { Alert } from "@/components/alert";
import { SubmitButton } from "@/components/submit-button";
import type { LandUse } from "@/lib/land-uses";
import { weightTotal } from "@/lib/suitability";
import { saveWeights, type WeightsFormState } from "./actions";

type WeightRow = { criterionId: number; name: string; description: string; weight: number };

/** Editor for one land use's AHP weights, with a live total that must reach 1.00. */
export function WeightsForm({ landUse, rows }: { landUse: LandUse; rows: WeightRow[] }) {
  const [state, action] = useActionState<WeightsFormState, FormData>(saveWeights.bind(null, landUse), {});
  const [values, setValues] = useState(() => Object.fromEntries(rows.map((r) => [r.criterionId, r.weight.toFixed(2)])));
  const total = weightTotal(Object.values(values).map(Number));
  const valid = total === 1;

  return (
    <form action={action} className="space-y-4">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.success && <Alert tone="success">{state.success}</Alert>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="py-2 font-medium">Criterion</th>
              <th className="w-32 py-2 text-right font-medium">Weight (0–1)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.criterionId} className="border-t border-line">
                <td className="py-2 pr-4">
                  <label htmlFor={`weight-${r.criterionId}`} className="font-medium">{r.name}</label>
                  <p className="text-xs text-muted">{r.description}</p>
                </td>
                <td className="py-2 text-right">
                  <input
                    id={`weight-${r.criterionId}`}
                    name={`weight-${r.criterionId}`}
                    type="number"
                    step="0.01"
                    min="0"
                    max="1"
                    required
                    value={values[r.criterionId]}
                    onChange={(e) => setValues((v) => ({ ...v, [r.criterionId]: e.target.value }))}
                    className="field w-24 text-right tabular-nums"
                  />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-line">
              <td className="py-2 font-semibold">Total</td>
              <td className={`py-2 pr-3 text-right font-semibold tabular-nums ${valid ? "text-green-700" : "text-red-700"}`} aria-live="polite">
                {total.toFixed(2)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {!valid && <p className="text-sm text-red-700">The weights must add up to exactly 1.00 before you can save.</p>}
      <SubmitButton pendingLabel="Saving weights…" className={`btn-primary ${valid ? "" : "pointer-events-none opacity-50"}`}>
        Save weights
      </SubmitButton>
    </form>
  );
}
