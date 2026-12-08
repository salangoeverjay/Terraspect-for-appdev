"use client";

/** Shown when a page fails to load, for example when the database can't be reached. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="page" style={{ maxWidth: 520, textAlign: "center", paddingTop: 80 }}>
      <h1 className="page-title">Something went wrong</h1>
      <p className="page-subtitle">{error.message || "The page could not be loaded."}</p>
      <button type="button" onClick={reset} className="btn btn-brand" style={{ marginTop: 24 }}>
        Try again
      </button>
    </div>
  );
}
