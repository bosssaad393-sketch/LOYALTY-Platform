// Sample-data mode: the whole product runs on invented guests so it can be shown to a business before they sign up.
// On while developing with LOYALTY_FAKE_DB=1, or on a hosted demo with ORBYN_DEMO=1 (an explicit switch: that deployment
// then never touches a real database, and what people change in it is kept in memory only).

type Env = Record<string, string | undefined>;

export function sampleMode(env: Env = process.env): boolean {
  return env.ORBYN_DEMO === "1" || (env.LOYALTY_FAKE_DB === "1" && env.NODE_ENV !== "production");
}

/** The PINs of the sample owner and the sample staff member. Shown on the sign-in screen in sample mode, and only there. */
export const SAMPLE_OWNER_PIN = "482615";
export const SAMPLE_STAFF_PIN = "2004";
/** Sample mode with a visit-card venue (fakeDb.ts): the till of the partner counter that only redeems vouchers. */
export const SAMPLE_PARTNER_PIN = "7391";
/** The sample Sunmi waiter handheld PIN (0061 home screen = waiter): opens the waiter screen straight away. */
export const SAMPLE_WAITER_PIN = "2580";

/**
 * Sample mode only: the developer screen signs in with an email and password (a real deployment checks them with the
 * database's own login service, which a sample has not got). These two are shown on the developer sign-in screen, like
 * the sample PINs, and open the sample developer and nothing else.
 */
export const SAMPLE_DEV_EMAIL = "developer@sample.orbyn.co";
export const SAMPLE_DEV_PASSWORD = "orbyn-sample";
export const SAMPLE_DEV_ID = "00000000-0000-4000-8000-000000000901";

/** The Orbyn showcase (lib/showcase.ts): shown to people as the finished product, so no screen says it is a sample. */
export const showcase = (env: Env = process.env): boolean => sampleMode(env) && env.SAMPLE_MENU?.trim().toLowerCase() === "orbyn";

export type SampleNote = { ownerPin: string; staffPin: string; devEmail: string; devPassword: string } | null;

export function sampleNote(env: Env = process.env): SampleNote {
  return sampleMode(env) && !showcase(env) ? { ownerPin: SAMPLE_OWNER_PIN, staffPin: SAMPLE_STAFF_PIN, devEmail: SAMPLE_DEV_EMAIL, devPassword: SAMPLE_DEV_PASSWORD } : null;
}

/**
 * The secret that signs sessions, PINs, QR proofs and invite links: STAFF_SESSION_SECRET, else the database key.
 * A hosted demo (ORBYN_DEMO=1) may run with neither: it then uses a fixed, public value. That is safe only because a
 * demo never opens a real database (sampleMode above) and its sample PINs are printed on the sign-in screen anyway,
 * so the value protects nothing. A real deployment has no such fallback: without a secret, sign-in stays closed.
 */
export const SAMPLE_SECRET = "orbyn-sample-mode-public-value-not-a-secret";

export function serverSecret(env: Env = process.env): string | undefined {
  return env.STAFF_SESSION_SECRET ?? env.SUPABASE_SERVICE_ROLE_KEY ?? (env.ORBYN_DEMO === "1" ? SAMPLE_SECRET : undefined);
}
