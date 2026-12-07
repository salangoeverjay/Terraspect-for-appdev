/**
 * Port of App\Services\AnalysisTypeDetector: reads the land use a plain-language question is about.
 *
 * Task 3 ports the same class for POST /api/suitability/nlp; this copy lives in the chat domain because
 * the domains are built in parallel. Merge the two into one module afterwards.
 */
import { asciiLower, utf8Bytes } from "./php-text";

/**
 * Checked in this exact order; the first match wins. Reforestation goes first so "plant trees" is not
 * read as an industrial "plant", and industrial goes before residential so "warehouse" is not read as
 * "house". Keywords match whole words (plurals allowed), so "restore" is not "store" and "report" is
 * not "port". Tree words are mangrove names only, the species TerraSpec recommends.
 */
const KEYWORDS: ReadonlyArray<readonly [string, readonly string[]]> = [
  [
    "reforestation",
    ["tree", "reforest", "reforestation", "forest", "mangrove", "species", "native species", "seedling", "nursery", "watershed", "planting", "plant trees", "greening", "bakawan", "bakhaw", "pagatpat", "api-api", "nipa"],
  ],
  [
    "commercial",
    ["grocery", "store", "mall", "market", "shop", "retail", "restaurant", "cafe", "bakery", "pharmacy", "clinic", "hospital", "school", "hotel", "gasoline", "hardware", "commercial", "business"],
  ],
  ["industrial", ["factory", "warehouse", "plant", "industrial", "industry", "manufacturing", "manufacture", "storage", "logistics", "port"]],
  ["residential", ["house", "subdivision", "condo", "housing", "residential", "residence", "resident", "apartment", "home", "dwelling", "living", "neighborhood"]],
  ["agricultural", ["farm", "crop", "rice", "banana", "coconut", "agricultural", "agriculture", "plantation", "irrigation", "harvest"]],
];

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PATTERNS: ReadonlyArray<readonly [string, RegExp[]]> = KEYWORDS.map(([type, words]) => [
  type,
  words.map((word) => new RegExp(`\\b${escapeRegExp(word)}(s|es)?\\b`)),
]);

export class AnalysisTypeDetector {
  detect(question: string): string {
    // PHP strtolower and a byte-level preg_match, as in the PHP
    const text = asciiLower(utf8Bytes(question));

    for (const [type, patterns] of PATTERNS) {
      if (patterns.some((pattern) => pattern.test(text))) {
        return type;
      }
    }

    return "commercial";
  }
}
