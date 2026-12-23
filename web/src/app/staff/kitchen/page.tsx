import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { staffDoorOpen } from "@/lib/staffDoor";
import { connection } from "next/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
import { sampleKind } from "@/lib/practice";
import { boardIsUnlocked } from "@/lib/boardLock";
import { staffLang } from "@/lib/staffLang";
import Kitchen from "./Kitchen";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} Kitchen` };
}

// Reads the staff session cookie on every request.
export const instant = false;

/** The kitchen (or bar) screen: rounds being made, oldest first. Same sign-in, staff door and tables PIN as the board. */
export default async function KitchenPage() {
  await connection();
  const staff = await currentStaff("staff");
  if (!staff) { if (await staffDoorOpen()) redirect("/staff?go=kitchen"); notFound(); }
  return <Kitchen sample={sampleKind()} venue={staff.venueName} lang={await staffLang()} locked={!(await boardIsUnlocked(staff))} />;
}
