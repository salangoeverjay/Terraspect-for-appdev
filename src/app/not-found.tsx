import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page" style={{ maxWidth: 520, textAlign: "center", paddingTop: 80 }}>
      <h1 className="page-title">Page not found</h1>
      <p className="page-subtitle">That page or record doesn&apos;t exist, or you don&apos;t have access to it.</p>
      <Link href="/dashboard" className="btn btn-brand" style={{ marginTop: 24 }}>
        Go to the dashboard
      </Link>
    </div>
  );
}
