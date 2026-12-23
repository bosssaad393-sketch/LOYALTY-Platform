// Opening the tables with no internet (till, waiter, Staff Device): a staff PIN the server took on this device in the
// last 7 days opens them. Only salted, slow hashes are kept, never the PIN. This stops a guest who picks the device up;
// it does not stop someone who copies the storage, because a 4-digit PIN has only 10,000 values. So the 6-digit PINs of
// owners and managers are never kept: they also open the owner screen, from anywhere.

const KEY = "tables-pin";
const DAY = 86_400_000;
const KEEP_MS = 7 * DAY;
/** Staff PINs are 4 digits, owners' and managers' 6 (lib/pin.ts, minPinLength). */
export const STAFF_DIGITS = 4;
const MAX_PINS = 20;
const MAX_WRONG = 5;
const WRONG_MS = 10 * 60_000;
/** Wrong tries in all until the server takes a PIN again: moving the clock forward ends the 10 minutes, not this. */
const MAX_SINCE = 30;
const ROUNDS = 100_000;

type Kept = { salt: string; pins: { h: string; at: number }[]; wrong: number[]; /** Wrong tries since the server last took a PIN. */ since?: number };

function read(): Kept | null {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return k && typeof k.salt === "string" && Array.isArray(k.pins) && Array.isArray(k.wrong) ? k : null;
  } catch { return null; }
}
function save(k: Kept): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(k)); return true; } catch { return false; }
}

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
/** null where the browser has no crypto.subtle (plain http on a LAN address). */
async function hash(pin: string, salt: string): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", text.encode(pin), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: text.encode(salt), iterations: ROUNDS }, key, 256));
}

/** Call only after the server accepted this PIN. */
export async function rememberPin(pin: string): Promise<void> {
  try {
    const salt = read()?.salt ?? hex(crypto.getRandomValues(new Uint8Array(16)));
    const staff = pin.length <= STAFF_DIGITS;
    const h = staff ? await hash(pin, salt) : null;
    if (staff && !h) return;
    const now = Date.now();
    const others = (read()?.pins ?? []).filter((p) => p.h !== h && now - p.at < KEEP_MS);
    // The server just took a PIN, so the wrong tries before it no longer count.
    save({ salt, pins: [...(h ? [{ h, at: now }] : []), ...others].slice(0, MAX_PINS), wrong: [] });
  } catch { /* no offline PIN on this device */ }
}

/** The server said no to this PIN: it no longer opens the device offline either. */
export async function forgetPin(pin: string): Promise<void> {
  try {
    const salt = read()?.salt;
    const h = salt && (await hash(pin, salt));
    const k = read();
    if (h && k?.pins.some((p) => p.h === h)) save({ ...k, pins: k.pins.filter((p) => p.h !== h) });
  } catch { /* nothing kept */ }
}

export async function openOffline(pin: string): Promise<"ok" | "wrong" | "locked" | "none"> {
  const k = read();
  if (!k?.pins.length || !globalThis.crypto?.subtle) return "none";
  const now = Date.now();
  // A try "in the future" still counts, so turning the clock back gives no free tries.
  const wrong = k.wrong.filter((at) => at > now - WRONG_MS);
  const since = k.since ?? 0;
  if (wrong.length >= MAX_WRONG || since >= MAX_SINCE) return "locked";
  // Written before the slow hash, so closing the app half way does not give a free try. Cannot count = do not open.
  if (!save({ ...k, wrong: [...wrong, now], since: since + 1 })) return "none";
  const h = await hash(pin, k.salt).catch(() => null);
  if (!h) return "none";
  if (!k.pins.some((p) => p.h === h && now - p.at < KEEP_MS)) return wrong.length + 1 >= MAX_WRONG ? "locked" : "wrong";
  save({ ...k, wrong });
  return "ok";
}
