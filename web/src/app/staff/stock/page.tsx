import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
import { staffDoorOpen } from "@/lib/staffDoor";
import { boardIsUnlocked } from "@/lib/boardLock";
import { staffLang } from "@/lib/staffLang";
import Stock from "./Stock";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} Stock` };
}

export const instant = false;

/** Stock and recipes (0051): what is on hand, low-stock warnings, deliveries, waste, counts, and each dish's recipe. */
export default async function StockPage() {
  await connection();
  const staff = await currentStaff("staff");
  if (!staff) { if (await staffDoorOpen()) redirect("/staff"); notFound(); }
  // Same PIN lock as the till: no unlock = back to the till, which shows the PIN screen.
  if (!(await boardIsUnlocked(staff))) redirect("/staff/till");
  return <Stock lang={await staffLang()} venue={staff.venueName} isManager={staff.role === "manager" || staff.role === "owner"} />;
}
