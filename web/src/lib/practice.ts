import { sampleMode, showcase } from "./demo";

// Practice mode (Saad, 18 Dec 2026): staff learn the till on a separate deployment that runs on sample data with the
// venue's own menu (ORBYN_DEMO=1, SAMPLE_MENU=<venue>, PRACTICE_MODE=1). It can never reach the real database
// (demo.ts), so nothing a trainee does is kept, paid or counted. The real deployment only links to it (PRACTICE_URL).

type Env = Record<string, string | undefined>;

/** "practice" on a training deployment, "demo" on any other sample deployment, null on a real one. */
export function sampleKind(env: Env = process.env): "practice" | "demo" | null {
  if (!sampleMode(env) || showcase(env)) return null;
  return env.PRACTICE_MODE === "1" ? "practice" : "demo";
}

/** The training till's address, for the owner's screen on the real deployment (https only). */
export function practiceUrl(env: Env = process.env): string | null {
  const u = (env.PRACTICE_URL ?? "").trim().replace(/\/+$/, "");
  return /^https:\/\/[A-Za-z0-9.-]+(\/[\w./-]*)?$/.test(u) ? u : null;
}
