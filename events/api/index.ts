// The edge function. The database address and the server's key are given to it by Supabase; they appear nowhere else.
import { api } from "./core.js";

const base = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

async function rpc(name: string, args: unknown) {
  const r = await fetch(`${base}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(args), signal: AbortSignal.timeout(10000) });
  const body = await r.text();
  if (!r.ok) throw new Error(`${name} ${r.status} ${body.slice(0, 300)}`);
  return body ? JSON.parse(body) : null;
}

// deno-lint-ignore no-explicit-any
Deno.serve(api({ rpc, later: (p: Promise<unknown>) => (globalThis as any).EdgeRuntime?.waitUntil(p) }));
