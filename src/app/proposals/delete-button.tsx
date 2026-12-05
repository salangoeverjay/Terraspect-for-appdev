"use client";

import { useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { deleteProposal } from "./actions";

/** Two-step delete: the first click asks for confirmation in place. */
export function DeleteButton({ id }: { id: number }) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button type="button" className="btn-danger" onClick={() => setConfirming(true)}>
        Delete
      </button>
    );
  }

  return (
    <form action={deleteProposal.bind(null, id)} className="flex items-center gap-2">
      <span className="text-sm text-red-700">Delete for good?</span>
      <SubmitButton className="btn bg-red-600 text-white hover:bg-red-700" pendingLabel="Deleting…">Yes, delete</SubmitButton>
      <button type="button" className="btn-secondary" onClick={() => setConfirming(false)}>Keep</button>
    </form>
  );
}
