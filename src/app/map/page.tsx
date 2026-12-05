import type { Metadata } from "next";
import Link from "next/link";
import { LandUseTabs } from "@/components/land-use-tabs";
import { SuitabilityMap } from "@/components/suitability-map";
import { getRanking } from "@/lib/data";
import { LAND_USE_LABELS, parseLandUse } from "@/lib/land-uses";
import { colorFor } from "@/lib/suitability";

export const metadata: Metadata = { title: "Suitability map" };

export default async function MapPage({ searchParams }: PageProps<"/map">) {
  const landUse = parseLandUse((await searchParams).use);
  const ranking = await getRanking(landUse);
  const top = ranking.filter((r) => !r.excluded).slice(0, 5);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Suitability map</h1>
          <p className="mt-1 text-sm text-muted">Tap a barangay to see its score. Grey barangays were not assessed for this use.</p>
        </div>
        <LandUseTabs active={landUse} basePath="/map" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_280px]">
        <SuitabilityMap
          landUseLabel={LAND_USE_LABELS[landUse]}
          barangays={ranking.map((r) => ({
            mapName: r.barangay.map_name,
            name: r.barangay.name,
            percent: r.percent,
            level: r.level,
            color: colorFor(r.level),
            rank: r.rank,
          }))}
        />
        <aside className="card h-fit p-5">
          <h2 className="font-semibold">Top barangays</h2>
          {top.length === 0 ? (
            <p className="mt-2 text-sm text-muted">No barangay has enough usable land for this use.</p>
          ) : (
            <ol className="mt-3 space-y-2.5">
              {top.map((r) => (
                <li key={r.barangay.id} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    <span className="mr-2 text-muted">{r.rank}.</span>
                    {r.barangay.name}
                  </span>
                  <span className="font-semibold">{r.percent.toFixed(1)}%</span>
                </li>
              ))}
            </ol>
          )}
          <Link href={`/suitability?use=${landUse}`} className="btn-secondary mt-5 w-full">See the full ranking</Link>
        </aside>
      </div>
    </div>
  );
}
