"use client";
import { useRef, useState } from "react";
import { api } from "../lib/api";
import type { ChatMessage } from "../lib/chat-view";

type Outgoing = { body: string; clientId: string; error?: string };

export function MessageComposer({ path, signal, onSent }: {
  path: string; signal: (active: boolean) => void; onSent: (message: ChatMessage) => void;
}) {
  const [draft, setDraft] = useState("");
  const [outgoing, setOutgoing] = useState<Outgoing>();
  const sending = useRef(false);
  const field = useRef<HTMLTextAreaElement>(null);
  async function send({ body, clientId }: Outgoing) {
    if (sending.current) return;
    sending.current = true;
    setOutgoing({ body, clientId });
    try {
      const message = await api<ChatMessage>(path, "POST", { body, clientId });
      onSent(message);
      setOutgoing(undefined);
    } catch (failure) {
      setOutgoing({ body, clientId, error: failure instanceof Error ? failure.message : "Send unconfirmed." });
    } finally {
      sending.current = false;
    }
  }
  return <div className="composer">
    {outgoing && <div className="chat-bubble own pending-message" role="status">
      <p className="post-copy">{outgoing.body}</p>
      {outgoing.error ? <>
        <p className="error">Send unconfirmed. {outgoing.error}</p>
        <div className="action-row">
          <button className="secondary" onClick={() => void send(outgoing)}>Retry send</button>
          <button className="text-link" onClick={() => setOutgoing(undefined)}>Dismiss</button>
        </div>
      </> : <small>Sending…</small>}
    </div>}
    <form className="compose-row" onSubmit={event => {
      event.preventDefault();
      if (!draft.trim() || outgoing) return;
      void send({ body: draft.trim(), clientId: crypto.randomUUID() });
      signal(false);
      setDraft("");
      field.current?.focus();
    }}>
      <label><span className="sr-only">Message</span>
        <textarea ref={field} required rows={1} maxLength={6000} value={draft} placeholder="Write a message"
          onBlur={() => signal(false)} onChange={event => { signal(!!event.target.value.trim()); setDraft(event.target.value); }} />
      </label>
      <button className="button" disabled={!!outgoing || !draft.trim()}>Send</button>
    </form>
  </div>;
}
