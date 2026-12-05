"use client";

import { useEffect, useRef, useState } from "react";
import { Alert } from "@/components/alert";
import { MAX_MESSAGE_LENGTH, type ChatMessage } from "@/lib/chat";

const SUGGESTIONS = [
  "Where is the best place to build a store?",
  "Is Cagangohan good for a subdivision?",
  "Which barangays are not suitable for industry, and why?",
  "How does TerraSpec compute a suitability score?",
];

/** Renders the assistant's answer: paragraphs, "- " bullet lists and **bold**, without injecting HTML. */
function FormattedText({ text }: { text: string }) {
  const bold = (line: string) =>
    line.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>,
    );

  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flushList = () => {
    if (list.length) {
      blocks.push(
        <ul key={`ul-${blocks.length}`} className="my-1.5 list-disc space-y-1 pl-5">
          {list.map((item, i) => (
            <li key={i}>{bold(item)}</li>
          ))}
        </ul>,
      );
      list = [];
    }
  };

  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)$/);
    if (bullet) {
      list.push(bullet[1]);
      continue;
    }
    flushList();
    if (line.trim() !== "") {
      blocks.push(
        <p key={`p-${blocks.length}`} className="my-1.5">
          {bold(line)}
        </p>,
      );
    }
  }
  flushList();
  return <>{blocks}</>;
}

export function ChatPanel() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, pending]);

  async function send(question: string) {
    const content = question.trim();
    if (content === "" || pending) {
      return;
    }
    const conversation: ChatMessage[] = [...messages, { role: "user", content }];
    setMessages(conversation);
    setDraft("");
    setError(null);
    setPending(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: conversation }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.reply !== "string") {
        throw new Error(data.error ?? "TerraSpec AI is unavailable right now.");
      }
      setMessages([...conversation, { role: "assistant", content: data.reply }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "TerraSpec AI is unavailable right now.");
      setMessages(messages); // put the conversation back as it was
      setDraft(content); // keep the question so it can be sent again
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="card flex h-[70vh] min-h-[460px] flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6" aria-live="polite">
        {messages.length === 0 && (
          <div className="mx-auto max-w-lg py-6 text-center">
            <p className="font-medium">Ask about land use in Panabo City</p>
            <p className="mt-1 text-sm text-muted">Answers come only from TerraSpec&apos;s data and current AHP weights.</p>
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => send(s)} className="rounded-lg border border-line bg-paper px-3 py-2 text-left text-sm hover:bg-brand-50">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed ${
                m.role === "user" ? "bg-brand-700 text-white" : "border border-line bg-paper"
              }`}
            >
              {m.role === "user" ? <p className="whitespace-pre-line">{m.content}</p> : <FormattedText text={m.content} />}
            </div>
          </div>
        ))}
        {pending && (
          <div className="flex justify-start">
            <div className="rounded-2xl border border-line bg-paper px-4 py-2.5 text-sm text-muted">TerraSpec AI is thinking…</div>
          </div>
        )}
        <div ref={bottom} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
        className="space-y-2 border-t border-line p-3 sm:p-4"
      >
        {error && <Alert tone="error">{error}</Alert>}
        <div className="flex gap-2">
          <label htmlFor="question" className="sr-only">Your question</label>
          <textarea
            id="question"
            rows={1}
            value={draft}
            maxLength={MAX_MESSAGE_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(draft);
              }
            }}
            placeholder="e.g. Where should a warehouse go?"
            className="field resize-none"
          />
          <button type="submit" className="btn-primary" disabled={pending || draft.trim() === ""}>
            Send
          </button>
        </div>
        <div className="flex justify-between text-xs text-muted">
          <span>Decision support only. The City Planning and Development Office has the final say.</span>
          {messages.length > 0 && (
            <button type="button" onClick={() => setMessages([])} className="underline" disabled={pending}>
              New chat
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
