import type { Metadata } from "next";
import { LandUseTabs } from "@/components/land-use-tabs";
import { SuitabilityBadge } from "@/components/suitability-badge";
import { getRanking } from "@/lib/data";
import { LAND_USE_LABELS, parseLandUse } from "@/lib/land-uses";
import { SUITABILITY_CLASSES } from "@/lib/suitability";

export const metadata: Metadata = { title: "Suitability ranking" };

export default async function SuitabilityPage({ searchParams }: PageProps<"/suitability">) {
  const landUse = parseLandUse((await searchParams).use);
  const ranking = await getRanking(landUse);
  const counts = SUITABILITY_CLASSES.map((c) => ({ ...c, count: ranking.filter((r) => r.level === c.level).length }));

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{LAND_USE_LABELS[landUse]} suitability</h1>
          <p className="mt-1 text-sm text-muted">
            {ranking.length} barangays assessed. Open a row to see how its score is built.
            {landUse === "reforestation" && " Reforestation covers only the barangays with verified reforestation sites."}
          </p>
        </div>
        <LandUseTabs active={landUse} basePath="/suitability" />
      </div>

      <dl className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {counts.map((c) => (
          <div key={c.level} className="card p-4">
            <dt className="flex items-center gap-2 text-sm text-muted">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.color }} aria-hidden />
              {c.level}
            </dt>
            <dd className="mt-1 text-2xl font-semibold">{c.count}</dd>
          </div>
        ))}
      </dl>

      <div className="card mt-6 divide-y divide-line">
        {ranking.map((r) => (
          <details key={r.barangay.id} className="group">
            <summary className="grid cursor-pointer list-none grid-cols-[2.5rem_1fr_auto] items-center gap-3 px-4 py-3 hover:bg-brand-50 sm:grid-cols-[2.5rem_1fr_10rem_5rem]">
              <span className="text-sm text-muted">{r.rank}</span>
              <span>
                <span className="font-medium">{r.barangay.name}</span>
                <span className="block text-xs text-muted">
                  {r.barangay.unit_type} · {r.usableAreaHa.toLocaleString()} ha usable of {Number(r.barangay.area_ha).toLocaleString()} ha
                </span>
              </span>
              <span className="hidden sm:block">
                <SuitabilityBadge level={r.level} />
              </span>
              <span className="text-right font-semibold">{r.percent.toFixed(1)}%</span>
            </summary>
            <div className="bg-paper px-4 pb-4 pt-2">
              <p className="mb-2 sm:hidden">
                <SuitabilityBadge level={r.level} />
              </p>
              {r.excluded && (
                <p className="mb-3 text-sm text-red-700">
                  Under 5% of the land is usable for {LAND_USE_LABELS[landUse].toLowerCase()} use, so the score is set to 0.
                </p>
              )}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px] text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="py-1.5 font-medium">Criterion</th>
                      <th className="py-1.5 text-right font-medium">Score (0–1)</th>
                      <th className="py-1.5 text-right font-medium">Weight</th>
                      <th className="py-1.5 text-right font-medium">Weighted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.breakdown.map((b) => (
                      <tr key={b.criterionId} className="border-t border-line">
                        <td className="py-1.5">{b.name}</td>
                        <td className="py-1.5 text-right tabular-nums">{b.score.toFixed(2)}</td>
                        <td className="py-1.5 text-right tabular-nums">{b.weight.toFixed(2)}</td>
                        <td className="py-1.5 text-right tabular-nums">{b.weighted.toFixed(3)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
