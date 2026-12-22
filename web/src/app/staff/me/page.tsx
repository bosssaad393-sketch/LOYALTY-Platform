import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
import { staffDoorOpen } from "@/lib/staffDoor";
import { staffLang } from "@/lib/staffLang";
import Me from "./Me";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} My HR`, robots: { index: false } };
}

export const instant = false;

/** My HR: an employee checks in and out with their own login, sees their leave balance and asks for leave. */
export default async function MePage() {
  await connection();
  const staff = await currentStaff("staff");
  if (!staff) { if (await staffDoorOpen()) redirect("/staff"); notFound(); }
  return <Me lang={await staffLang()} venue={staff.venueName} />;
}
