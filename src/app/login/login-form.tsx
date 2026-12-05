"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signIn, type FormState } from "@/app/auth/actions";
import { Alert } from "@/components/alert";
import { SubmitButton } from "@/components/submit-button";

export function LoginForm({ next, notice }: { next: string; notice?: string }) {
  const [state, action] = useActionState<FormState, FormData>(signIn, {});
  return (
    <form action={action} className="space-y-4">
      {notice && <Alert tone="info">{notice}</Alert>}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <input type="hidden" name="next" value={next} />
      <div>
        <label htmlFor="email" className="label">Email</label>
        <input id="email" name="email" type="email" autoComplete="email" required className="field" />
      </div>
      <div>
        <label htmlFor="password" className="label">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className="field" />
      </div>
      <SubmitButton pendingLabel="Signing in…" className="btn-primary w-full">Sign in</SubmitButton>
      <p className="text-center text-sm text-muted">
        No account yet? <Link href="/signup" className="font-medium text-brand-700 hover:underline">Sign up</Link>
      </p>
    </form>
  );
}
