import { colorFor, type SuitabilityLevel } from "@/lib/suitability";

export function SuitabilityBadge({ level }: { level: SuitabilityLevel }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm">
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorFor(level) }} aria-hidden />
      {level}
    </span>
  );
}
