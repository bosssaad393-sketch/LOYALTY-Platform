import { staffLang } from "@/lib/staffLang";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { staffDoorOpen } from "@/lib/staffDoor";
import { connection } from "next/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
import { sampleKind } from "@/lib/practice";
import { boardIsUnlocked } from "@/lib/boardLock";
import Till from "./Till";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} Till` };
}

// Reads the staff session cookie on every request.
export const instant = false;

/** The tablet by the till: every table at a glance, the table's rounds beside it, and the guest card scanner on top. */
export default async function TillPage() {
  await connection();
  const staff = await currentStaff("staff");
  // Not signed in: a browser that was let in goes to sign in, any other sees "not found" (lib/staffDoor.ts).
  if (!staff) { if (await staffDoorOpen()) redirect("/staff?go=till"); notFound(); }
  const lang = await staffLang();
  // The tables need a PIN of their own on top of the sign-in (lib/boardLock.ts): no unlock = the PIN screen, no data.
  return <Till sample={sampleKind()} venue={staff.venueName} lang={lang} role={staff.role} locked={!(await boardIsUnlocked(staff))} />;
}
