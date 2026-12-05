import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/data";
import { AccountForm } from "./account-form";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?next=/account");
  }
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="text-2xl font-semibold">Your account</h1>
      <p className="mb-6 mt-1 text-sm text-muted">
        {user.email} · <span className="capitalize">{user.profile?.role ?? "viewer"}</span>
      </p>
      <div className="card p-6">
        <AccountForm fullName={user.profile?.full_name ?? ""} />
      </div>
    </div>
  );
}
