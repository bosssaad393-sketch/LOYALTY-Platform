"use client";

import { useEffect, useRef, useState } from "react";

export type TalkWords = { title: string; sub: string; connecting: string; listening: string; speaking: string; end: string; endLabel: string; mic: string; failed: string };
/**
 * What the assistant may do on a table's ordering page. Every answer is a plain sentence she hears back: it is the only
 * thing she knows about the order, so it always says what is in the order now, or exactly what went wrong.
 */
export type TalkOrder = {
  /** The live menu, numbered, told to her once when the call starts. */
  brief: () => string;
  /** Sets how many of a numbered item are in the order (0 takes it out), with an optional short note for the kitchen. */
  update: (items: { number: number; quantity: number; note?: string }[]) => string;
  /** Sends the order as it is on the screen to the staff's board. */
  send: () => Promise<string>;
};
type Call = { endSession(): Promise<void>; sendContextualUpdate(text: string): void };
type State = "idle" | "connecting" | "live" | "mic" | "failed";

/** What she is told when she asks for a waiter. The words after the colon are for her, never read out. */
export const WAITER_SENT = (table: string) => `SENT: the staff have been told that table ${table} needs a waiter. Tell the guest in one short line that someone is coming to the table.`;
export const WAITER_NOT_SENT = "NOT SENT: the call for a waiter did not go through. Tell the guest honestly, and ask them to wave to a member of staff.";
const NO_TABLE = "NOT SENT: this page does not know the guest's table, so a waiter cannot be sent from here. Tell the guest to ask any member of staff, or to call the branch.";
/** At a table (0031): she can send a waiter. `call` is the page's own way of calling one, when it has one. */
export type TalkTable = { token: string; label: string; call?: () => Promise<boolean> };

const NOT_AT_TABLE = "Not possible here: this page is not a table's ordering page. Tell the guest to scan the QR code on their table and tap 'Order from your table', or to order with the waiter.";

/** What she sent as an order update, read defensively: the model's JSON is never trusted to have the right shape. */
function orderItems(raw: unknown): { number: number; quantity: number; note?: string }[] {
  const list = (raw as { items?: unknown } | null)?.items;
  if (!Array.isArray(list)) return [];
  return list.flatMap((x) => {
    const number = Number((x as { number?: unknown })?.number);
    const quantity = Number((x as { quantity?: unknown })?.quantity);
    const note = (x as { note?: unknown })?.note;
    if (!Number.isInteger(number) || !Number.isInteger(quantity)) return [];
    return [{ number, quantity, note: typeof note === "string" ? note : undefined }];
  });
}

/**
 * One row of a guest page: talk to the venue's voice assistant. Nothing is loaded and the microphone is not asked for
 * until the guest taps. The call runs in the language the page is in, and ends when the guest presses End, leaves the
 * page, or the assistant says goodbye. The assistant (an ElevenLabs agent) holds the venue's facts; this row carries
 * the sound and, on a table's ordering page, lets her fill and send the order the guest sees on the screen.
 */
export default function TalkRow({ agentId, language, words, order, table }: { agentId: string; language: "ar" | "en"; words: TalkWords; order?: TalkOrder; table?: TalkTable }) {
  const [state, setState] = useState<State>("idle");
  const [speaking, setSpeaking] = useState(false);
  const call = useRef<Call | null>(null);
  const wanted = useRef(false);
  // The page's latest order functions: a call that is already running must act on the order as it is now.
  const live = useRef(order);
  const at = useRef(table);
  useEffect(() => { live.current = order; at.current = table; });

  /** "I'll send a waiter to your table": the same call the Waiter button makes, so it lands on the staff's board. */
  async function callWaiter(): Promise<string> {
    const t = at.current;
    if (!t) return NO_TABLE;
    const ok = t.call
      ? await t.call().catch(() => false)
      : await fetch(`/api/table/${encodeURIComponent(t.token)}/request`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "waiter" }) }).then((r) => r.ok).catch(() => false);
    return ok ? WAITER_SENT(t.label) : WAITER_NOT_SENT;
  }

  const hangUp = () => {
    wanted.current = false;
    const c = call.current;
    call.current = null;
    void c?.endSession().catch(() => undefined);
  };
  useEffect(() => {
    // Leaving the page (or putting it in the background on a phone) ends the call: no open microphone left behind.
    const hidden = () => {
      if (document.visibilityState === "hidden" && call.current) { hangUp(); setState("idle"); }
    };
    document.addEventListener("visibilitychange", hidden);
    return () => { document.removeEventListener("visibilitychange", hidden); hangUp(); };
  }, []);

  async function start() {
    if (wanted.current) return;
    wanted.current = true;
    setSpeaking(false);
    setState("connecting");
    try {
      // Ask for the microphone first, so a "no" is told apart from a connection that failed.
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
      probe.getTracks().forEach((track) => track.stop());
    } catch {
      wanted.current = false;
      setState("mic");
      return;
    }
    try {
      const { Conversation } = await import("@elevenlabs/client");
      const session = await Conversation.startSession({
        agentId,
        connectionType: "webrtc",
        overrides: { agent: { language } },
        clientTools: {
          update_order: (params: unknown) => (live.current ? live.current.update(orderItems(params)) : NOT_AT_TABLE),
          send_order: async () => (live.current ? live.current.send() : NOT_AT_TABLE),
          call_waiter: callWaiter,
        },
        onModeChange: ({ mode }) => setSpeaking(mode === "speaking"),
        onDisconnect: () => {
          call.current = null;
          wanted.current = false;
          setState((s) => (s === "live" || s === "connecting" ? "idle" : s));
        },
        onError: () => { hangUp(); setState("failed"); },
      });
      // The guest pressed End (or left) while it was still connecting.
      if (!wanted.current) { void session.endSession().catch(() => undefined); return; }
      call.current = session;
      if (live.current) session.sendContextualUpdate(live.current.brief());
      else if (at.current) session.sendContextualUpdate(`AT A TABLE. The guest is sitting at table ${at.current.label}. You cannot take the order on this page, but you can send a waiter with call_waiter.`);
      setState("live");
    } catch {
      wanted.current = false;
      setState("failed");
    }
  }

  if (state === "connecting" || state === "live") {
    return (
      <div className="hub-row hub-talk on">
        <span className={`hub-talk-dot${state === "live" ? " live" : ""}${state === "live" && speaking ? " say" : ""}`} aria-hidden="true" />
        <span className="hub-tx" role="status"><b>{state === "connecting" ? words.connecting : speaking ? words.speaking : words.listening}</b></span>
        <button type="button" className="hub-talk-end" aria-label={words.endLabel} onClick={() => { hangUp(); setState("idle"); }}>{words.end}</button>
      </div>
    );
  }
  return (
    <button type="button" className="hub-row hub-talk" onClick={start}>
      <svg className="hub-ic" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3.5a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
      </svg>
      <span className="hub-tx"><b>{words.title}</b><small role={state === "idle" ? undefined : "alert"}>{state === "mic" ? words.mic : state === "failed" ? words.failed : words.sub}</small></span>
      <svg className="hub-go" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
    </button>
  );
}
