"use client";

import { useEffect, useRef } from "react";

/**
 * Screen-only bar above a print page: opens the print dialog once when the page loads (Laravel sent the
 * PDF straight away) and offers a button to open it again. Hidden when printing.
 */
export function PrintToolbar({ label = "Print / Save as PDF" }: { label?: string }) {
  const printed = useRef(false);

  useEffect(() => {
    // Cleared and set again when React re-runs the effect, so the dialog opens once
    const timer = window.setTimeout(() => {
      if (!printed.current) {
        printed.current = true;
        window.print();
      }
    }, 300);

    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="print-toolbar">
      <style>{`
        .print-toolbar { display:flex; justify-content:flex-end; gap:8px; max-width:210mm; margin:0 auto; padding:16px 36px 0; font-family: 'IBM Plex Sans', system-ui, sans-serif; }
        .print-toolbar button { font: inherit; font-size:13px; font-weight:500; padding:7px 14px; border-radius:6px; border:1px solid #16a34a; background:#16a34a; color:#fff; cursor:pointer; }
        .print-toolbar button:hover { background:#15803d; }
        @media print { .print-toolbar { display:none !important; } }
      `}</style>
      <button type="button" onClick={() => window.print()}>
        {label}
      </button>
    </div>
  );
}
