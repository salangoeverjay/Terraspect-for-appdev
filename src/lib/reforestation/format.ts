/** PHP formatting helpers used by the reforestation plan: number_format() and sprintf('%.0f'). */
import { phpRound } from "@/lib/core/php";

/** PHP `number_format($value, $places)`: half away from zero, "," thousands, "." decimals. */
export function numberFormat(value: number, places = 0): string {
  const rounded = phpRound(value, places);
  const [whole, fraction] = Math.abs(rounded).toFixed(places).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const sign = rounded < 0 ? "-" : "";

  return fraction ? `${sign}${grouped}.${fraction}` : `${sign}${grouped}`;
}

/** PHP `sprintf('%.0f', $value)`. */
export function percentText(value: number): string {
  return numberFormat(value, 0).replace(/,/g, "");
}

/** Laravel `now()->toDateTimeString()` in UTC (config app.timezone). */
export function dateTimeString(date: Date): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** `now()->format('F j, Y · g:i A')` in UTC. */
export function planTimestamp(date: Date): string {
  const hours = date.getUTCHours();
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  const minutes = String(date.getUTCMinutes()).padStart(2, "0");

  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()} · ${hour12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}
