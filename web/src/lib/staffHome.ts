import "server-only";
import { db } from "./supabase";

// The screen a team member's PIN opens straight away (migration 0061). Before 0061 is applied, or on any read error,
// there is no home screen and sign-in works exactly as before.
export const HOME_SCREENS = ["till", "kitchen", "waiter", "stock"] as const;
export type HomeScreen = (typeof HOME_SCREENS)[number];

export function asHome(v: unknown): HomeScreen | null {
  return typeof v === "string" && (HOME_SCREENS as readonly string[]).includes(v) ? (v as HomeScreen) : null;
}

export async function staffHome(venueId: string, staffId: string): Promise<HomeScreen | null> {
  const r = await Promise.resolve(db().from("staff_users").select("home_screen").eq("id", staffId).eq("venue_id", venueId).maybeSingle()).catch(() => null);
  if (!r || r.error || !r.data) return null;
  return asHome((r.data as { home_screen?: unknown }).home_screen);
}

/** Every member's home screen for one venue, by id. Empty before 0061. */
export async function staffHomes(venueId: string): Promise<Map<string, HomeScreen>> {
  const r = await Promise.resolve(db().from("staff_users").select("id, home_screen").eq("venue_id", venueId)).catch(() => null);
  const out = new Map<string, HomeScreen>();
  if (!r || r.error) return out;
  for (const row of (r.data ?? []) as { id: string; home_screen?: unknown }[]) {
    const h = asHome(row.home_screen);
    if (h) out.set(row.id, h);
  }
  return out;
}

/** Owner only (the caller checks). "not_ready" before 0061. */
export async function setStaffHome(venueId: string, staffId: string, home: HomeScreen | null): Promise<"ok" | "not_found" | "not_ready"> {
  const { data, error } = await db().from("staff_users").update({ home_screen: home }).eq("id", staffId).eq("venue_id", venueId).neq("role", "developer").select("id");
  if (error) return /home_screen/.test(error.message ?? "") ? "not_ready" : Promise.reject(error);
  return (data ?? []).length ? "ok" : "not_found";
}
