import { notFound } from "next/navigation";
import { numericRouteId } from "@/lib/admin/http";
import { createSupabaseCoreData } from "@/lib/core/supabase-data";
import { createSupabaseReportsData } from "@/lib/reports/data";
import { printableReport } from "@/lib/reports/service";
import { requireStaffPage } from "@/lib/server/auth";
import { createClient } from "@/lib/supabase/server";
import { PrintToolbar } from "./print-toolbar";
import { ReportDocument, ReportUnavailable } from "./report-document";

/**
 * /print/report/{id}: a saved report as a print-ready page (Laravel's dompdf report.blade.php).
 * Staff only (admin, planner); RLS also keeps reports from everyone else.
 */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireStaffPage();
  const id = numericRouteId((await params).id);
  if (id === null) {
    notFound();
  }

  const supabase = await createClient();
  const data = createSupabaseReportsData(supabase);
  const row = await data.report(id);
  if (!row) {
    notFound();
  }

  const printable = await printableReport(row, { data, core: createSupabaseCoreData(supabase) });
  if (!printable.ok) {
    return <ReportUnavailable message={printable.message} />;
  }

  return <ReportDocument report={printable.report} toolbar={<PrintToolbar filename={printable.filename} />} />;
}
