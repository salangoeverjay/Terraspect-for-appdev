/**
 * Port of App\Services\AnalysisTypeDetector: reads the land use a plain-language question is about.
 * One detector for the chat, its chips and live calculation, and POST /api/suitability/nlp.
 */
import type { AnalysisType } from "@/lib/core/types";

/**
 * Checked in this exact order; the first match wins. Reforestation goes first so "plant trees" is not read
 * as an industrial "plant", and industrial goes before residential so "warehouse" is not read as "house".
 * Keywords match whole words (plurals allowed), so "restore" is not "store" and "report" is not "port".
 */
export const ANALYSIS_TYPE_KEYWORDS: Readonly<Record<AnalysisType, readonly string[]>> = {
  reforestation: [
    "tree", "reforest", "reforestation", "forest", "mangrove", "species", "native species",
    "seedling", "nursery", "watershed", "planting", "plant trees", "greening",
    "bakawan", "bakhaw", "pagatpat", "api-api", "nipa",
  ],
  commercial: [
    "grocery", "store", "mall", "market", "shop", "retail",
    "restaurant", "cafe", "bakery", "pharmacy", "clinic",
    "hospital", "school", "hotel", "gasoline", "hardware", "commercial", "business",
  ],
  industrial: [
    "factory", "warehouse", "plant", "industrial", "industry",
    "manufacturing", "manufacture", "storage", "logistics", "port",
  ],
  residential: [
    "house", "subdivision", "condo", "housing", "residential", "residence", "resident",
    "apartment", "home", "dwelling", "living", "neighborhood",
  ],
  agricultural: [
    "farm", "crop", "rice", "banana", "coconut",
    "agricultural", "agriculture", "plantation", "irrigation", "harvest",
  ],
};

/** PHP 8.2+ strtolower(): ASCII letters only. */
export function asciiLower(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");

const PATTERNS: [AnalysisType, RegExp][] = Object.entries(ANALYSIS_TYPE_KEYWORDS).flatMap(([type, words]) =>
  words.map((word): [AnalysisType, RegExp] => [type as AnalysisType, new RegExp(`\\b${escape(word)}(s|es)?\\b`)]),
);

export class AnalysisTypeDetector {
  detect(question: string): AnalysisType {
    const text = asciiLower(question);

    for (const [type, pattern] of PATTERNS) {
      if (pattern.test(text)) {
        return type;
      }
    }

    return "commercial";
  }
}
