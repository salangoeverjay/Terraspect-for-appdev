"use client";

import { useEffect } from "react";

/**
 * Print / Save as PDF button (hidden when printing). The document title becomes Laravel's PDF file
 * name, which browsers offer as the name of the saved PDF.
 */
export function PrintToolbar({ filename }: { filename: string }) {
  useEffect(() => {
    document.title = filename.replace(/\.pdf$/, "");
  }, [filename]);

  return (
    <div className="rpt-toolbar">
      <span>Use Print and choose “Save as PDF” to download this report.</span>
      <button type="button" onClick={() => window.print()}>
        Print / Save as PDF
      </button>
    </div>
  );
}
