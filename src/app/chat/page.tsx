import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/data";
import { ChatPanel } from "./chat-panel";

export const metadata: Metadata = { title: "TerraSpec AI" };

export default async function ChatPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?next=/chat");
  }
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-semibold">TerraSpec AI</h1>
      <p className="mb-6 mt-1 text-sm text-muted">
        Ask where to build, how a barangay scores, or how the system works. Powered by Google Gemini and grounded in TerraSpec&apos;s data.
      </p>
      <ChatPanel />
    </div>
  );
}
