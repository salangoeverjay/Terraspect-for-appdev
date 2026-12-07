"use client";

import { useEffect } from "react";
import styles from "./plan.module.css";

/** Opens the browser's print dialog once the plan has loaded, and offers a button to open it again. */
export function PrintButton() {
  useEffect(() => {
    const timer = window.setTimeout(() => window.print(), 400);

    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className={styles.toolbar}>
      <button type="button" className={styles.printButton} onClick={() => window.print()}>
        Print / Save as PDF
      </button>
    </div>
  );
}
