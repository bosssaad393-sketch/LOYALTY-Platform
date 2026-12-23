import { staffLang } from "@/lib/staffLang";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { staffDoorOpen } from "@/lib/staffDoor";
import { connection } from "next/server";
import { brandName, brandProps } from "@/lib/brand";
import { appIcons } from "@/lib/appIcons";
import { currentStaff } from "@/lib/staffAuth";
import { sampleKind } from "@/lib/practice";
import { boardIsUnlocked } from "@/lib/boardLock";
import Device from "./Device";

export function generateMetadata(): Metadata {
  const title = `${brandName()} Staff Device`;
  return { title, manifest: "/device.webmanifest", icons: { apple: appIcons(brandProps().slug).apple }, appleWebApp: { capable: true, title, statusBarStyle: "black-translucent" } };
}

// Reads the staff session cookie on every request.
export const instant = false;

/** Staff Device: the handheld's own app (Sunmi V2s). Same sign-in and tables PIN as the till. */
export default async function DevicePage() {
  await connection();
  const staff = await currentStaff("staff");
  if (!staff) { if (await staffDoorOpen()) redirect("/staff?go=device"); notFound(); }
  const lang = await staffLang();
  return <Device sample={sampleKind()} venue={staff.venueName} staffName={staff.name} role={staff.role} lang={lang} locked={!(await boardIsUnlocked(staff))} />;
}
