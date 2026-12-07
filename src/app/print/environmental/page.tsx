import type { Metadata } from "next";
import { environmentalData, reportMeta } from "@/lib/places/environmental";
import { placesSource } from "@/lib/places/server";
import { EnvironmentalReport } from "./environmental-report";
import { PrintToolbar } from "./print-toolbar";

export const dynamic = "force-dynamic";

/** The browser suggests the document title as the PDF file name: the name Laravel's download used. */
export async function generateMetadata(): Promise<Metadata> {
  return { title: reportMeta(new Date()).file_name, robots: { index: false } };
}

/**
 * /print/environmental: the city-wide environmental assessment (Laravel GET /environmental/report, a dompdf
 * download) as a print-ready page. Public, like the Laravel route.
 */
export default async function EnvironmentalReportPage() {
  const data = await environmentalData(await placesSource());
  const meta = reportMeta(new Date());

  return (
    <>
      <PrintToolbar />
      <EnvironmentalReport data={data} meta={meta} />
    </>
  );
}
