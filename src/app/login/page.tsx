import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, confirm } = await searchParams;
  const nextPath = typeof next === "string" ? next : "/proposals";
  const notice = confirm === "failed" ? "That confirmation link has expired or was already used. Try signing in." : undefined;

  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="text-2xl font-semibold">Sign in</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Sign in to file and track site proposals.</p>
      <div className="card p-6">
        <LoginForm next={nextPath} notice={notice} />
      </div>
    </div>
  );
}
