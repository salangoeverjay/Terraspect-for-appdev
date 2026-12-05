import type { Metadata } from "next";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Sign up" };

export default function SignupPage() {
  return (
    <div className="mx-auto max-w-sm px-4 py-16">
      <h1 className="text-2xl font-semibold">Create an account</h1>
      <p className="mb-6 mt-1 text-sm text-muted">New accounts start as Viewers and can file site proposals.</p>
      <div className="card p-6">
        <SignupForm />
      </div>
    </div>
  );
}
