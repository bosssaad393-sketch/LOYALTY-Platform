import { staffLang } from "@/lib/staffLang";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { staffDoorOpen } from "@/lib/staffDoor";
import { connection } from "next/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
import { sampleKind } from "@/lib/practice";
import { boardIsUnlocked } from "@/lib/boardLock";
import Waiter from "./Waiter";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} Waiter` };
}

// Reads the staff session cookie on every request.
export const instant = false;

/** Waiter mode: the small order-taking handheld. Same sign-in and tables PIN as the till. */
export default async function WaiterPage() {
  await connection();
  const staff = await currentStaff("staff");
  if (!staff) { if (await staffDoorOpen()) redirect("/staff?go=waiter"); notFound(); }
  const lang = await staffLang();
  return <Waiter sample={sampleKind()} venue={staff.venueName} lang={lang} locked={!(await boardIsUnlocked(staff))} />;
}
