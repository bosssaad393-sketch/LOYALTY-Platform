import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
import { staffDoorOpen } from "@/lib/staffDoor";
import { boardIsUnlocked } from "@/lib/boardLock";
import { staffLang } from "@/lib/staffLang";
import Shift from "./Shift";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} Shift` };
}

export const instant = false;

/** The cashier's shift: open with the float, cash in and out, X report, close with the counted cash (Z report), reprint receipts. */
export default async function ShiftPage() {
  await connection();
  const staff = await currentStaff("staff");
  if (!staff) { if (await staffDoorOpen()) redirect("/staff"); notFound(); }
  // Same PIN lock as the till: no unlock = back to the till, which shows the PIN screen.
  if (!(await boardIsUnlocked(staff))) redirect("/staff/till");
  return <Shift lang={await staffLang()} venue={staff.venueName} isManager={staff.role === "manager" || staff.role === "owner"} />;
}
