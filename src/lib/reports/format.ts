// PHP and Laravel formatting the report needs: number_format(), date('F j, Y · g:i A'), Str::slug()
// and the RPT-xxxxxxxx code (strtoupper(substr(md5(...), 0, 8))).
import { createHash } from "node:crypto";
import { phpRound, toFloat } from "@/lib/core/php";

/** PHP number_format($value, $decimals): PHP rounding, "," thousands, "." decimals. */
export function numberFormat(value: unknown, decimals = 0): string {
  const rounded = phpRound(toFloat(value), decimals);
  const [whole, fraction] = Math.abs(rounded).toFixed(decimals).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const sign = rounded < 0 && Number(Math.abs(rounded).toFixed(decimals)) !== 0 ? "-" : "";
  return `${sign}${grouped}${fraction !== undefined ? `.${fraction}` : ""}`;
}

/** PHP's echo of a float or int: 80.0 → "80", 72.35 → "72.35". */
export function phpNumber(value: unknown): string {
  const n = toFloat(value);
  return Object.is(n, -0) ? "-0" : String(n);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Carbon's format('F j, Y · g:i A') in UTC (Laravel's app timezone): "December 8, 2026 · 3:05 PM". */
export function generatedAtLabel(date: Date): string {
  const hours = date.getUTCHours();
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()} · ${hour12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

/** 'RPT-'.strtoupper(substr(md5($type.$barangay.now()->timestamp), 0, 8)). */
export function reportCode(type: string, barangay: string, date: Date): string {
  const timestamp = Math.floor(date.getTime() / 1000);
  return `RPT-${createHash("md5").update(`${type}${barangay}${timestamp}`).digest("hex").slice(0, 8).toUpperCase()}`;
}

/** Laravel's Str::slug(): ASCII, lowercase, "-" between words, "@" as "at". */
export function slug(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/_+/g, "-")
    .replace(/@/g, "-at-")
    .toLowerCase()
    .replace(/[^-\p{L}\p{N}\s]+/gu, "")
    .replace(/[-\s]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The PDF name Laravel gave the download: "{type}-{barangay or all}-{Ymd}.pdf". */
export function reportFilename(type: string, barangay: string, date: Date): string {
  const ymd = date.toISOString().slice(0, 10).replace(/-/g, "");
  return `${slug(type)}-${slug(barangay || "all")}-${ymd}.pdf`;
}

/** PHP ucfirst(). */
export function ucfirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
