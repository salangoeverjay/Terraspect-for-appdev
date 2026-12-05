"use client";

import { useActionState } from "react";
import { Alert } from "@/components/alert";
import { SubmitButton } from "@/components/submit-button";
import { updateName, type AccountFormState } from "./actions";

export function AccountForm({ fullName }: { fullName: string }) {
  const [state, action] = useActionState<AccountFormState, FormData>(updateName, {});
  return (
    <form action={action} className="space-y-4">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.success && <Alert tone="success">{state.success}</Alert>}
      <div>
        <label htmlFor="full_name" className="label">Full name</label>
        <input id="full_name" name="full_name" defaultValue={fullName} required minLength={2} maxLength={80} className="field" />
      </div>
      <SubmitButton>Save name</SubmitButton>
    </form>
  );
}
