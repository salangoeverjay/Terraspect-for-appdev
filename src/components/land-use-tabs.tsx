import Link from "next/link";
import { LAND_USES, LAND_USE_LABELS, type LandUse } from "@/lib/land-uses";

/** Land-use switcher; each tab is a link so the choice lives in the URL. */
export function LandUseTabs({ active, basePath }: { active: LandUse; basePath: string }) {
  return (
    <nav aria-label="Land use" className="flex flex-wrap gap-2">
      {LAND_USES.map((use) => (
        <Link
          key={use}
          href={`${basePath}?use=${use}`}
          aria-current={use === active ? "page" : undefined}
          className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${
            use === active ? "border-brand-700 bg-brand-700 text-white" : "border-line bg-white text-ink hover:bg-brand-50"
          }`}
        >
          {LAND_USE_LABELS[use]}
        </Link>
      ))}
    </nav>
  );
}
