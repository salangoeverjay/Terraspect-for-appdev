/**
 * PHP and Laravel string helpers the AI assistant ports need (Str::ascii, Str::lower, mb_strlen,
 * number_format, float-to-string, empty(), byte-level regex input). Pure, no I/O.
 */
import { phpRound } from "@/lib/core/php";

/** Letters NFKD does not decompose that Str::ascii (voku/portable-ascii) transliterates. */
const ASCII_EXTRAS: Readonly<Record<string, string>> = {
  ß: "ss",
  æ: "ae",
  Æ: "AE",
  œ: "oe",
  Œ: "OE",
  ø: "o",
  Ø: "O",
  đ: "d",
  Đ: "D",
  ł: "l",
  Ł: "L",
  þ: "th",
  Þ: "TH",
  ð: "d",
  Ð: "D",
  ı: "i",
  "‘": "'",
  "’": "'",
  "‚": "'",
  "“": '"',
  "”": '"',
  "„": '"',
  "–": "-",
  "—": "-",
  "…": "...",
  " ": " ",
};

/**
 * Laravel's Str::ascii(): accented letters lose their accents ("Niño" → "Nino"), a few letters and
 * typographic marks are transliterated, and anything else outside ASCII is dropped.
 */
export function strAscii(value: string): string {
  let result = "";
  for (const char of value.normalize("NFKD").replace(/\p{M}/gu, "")) {
    if (char.charCodeAt(0) < 0x80) {
      result += char;
    } else if (ASCII_EXTRAS[char] !== undefined) {
      result += ASCII_EXTRAS[char];
    }
  }

  return result;
}

/** PHP strtolower() (PHP 8.2+): only A-Z are lowered. */
export function asciiLower(value: string): string {
  return value.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

/** PHP mb_strlen(): the number of code points. */
export function mbStrlen(value: string): number {
  let length = 0;
  for (const char of value) {
    void char;
    length++;
  }

  return length;
}

/**
 * The UTF-8 bytes of a string, one character per byte. PHP's preg_* functions without the /u flag
 * work on bytes, so `.` matches one byte and `.{0,10}` counts bytes; run the same regex on this.
 */
export function utf8Bytes(value: string): string {
  return Buffer.from(value, "utf8").toString("latin1");
}

/** PHP number_format($value, $decimals): PHP rounding, "." decimals, "," thousands, never "-0". */
export function numberFormat(value: number, decimals = 0): string {
  const rounded = phpRound(value, decimals);
  const fixed = Math.abs(rounded).toFixed(decimals);
  const [integer, fraction] = fixed.split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const negative = rounded < 0 && /[1-9]/.test(fixed);

  return `${negative ? "-" : ""}${grouped}${fraction !== undefined ? `.${fraction}` : ""}`;
}

/**
 * A value interpolated into a PHP string: floats print with 14 significant digits (precision=14),
 * true is "1", false and null are "", strings are unchanged.
 */
export function phpString(value: unknown): string {
  if (value === null || value === undefined || value === false) {
    return "";
  }
  if (value === true) {
    return "1";
  }
  if (typeof value === "number") {
    if (Number.isNaN(value)) {
      return "NAN";
    }
    if (!Number.isFinite(value)) {
      return value > 0 ? "INF" : "-INF";
    }
    if (Object.is(value, -0)) {
      return "-0";
    }

    return String(Number(value.toPrecision(14)));
  }

  return String(value);
}

/** PHP empty(): null, false, 0, 0.0, "", "0" and [] are empty. */
export function phpEmpty(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === 0 || value === "" || value === "0") {
    return true;
  }
  if (Array.isArray(value)) {
    return value.length === 0;
  }
  if (typeof value === "object") {
    return Object.keys(value).length === 0;
  }

  return false;
}

/** PHP ucfirst() for ASCII words. */
export function ucfirst(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
