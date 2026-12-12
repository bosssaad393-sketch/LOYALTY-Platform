import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { staffDoorOpen } from "@/lib/staffDoor";
import { connection } from "next/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
import { boardIsUnlocked } from "@/lib/boardLock";
import { staffLang } from "@/lib/staffLang";
import Board from "./Board";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} Tables` };
}

// Reads the staff session cookie on every request.
export const instant = false;

export default async function BoardPage() {
  await connection();
  const staff = await currentStaff("staff");
  // Not signed in: a browser that was let in goes to sign in, any other sees "not found" (lib/staffDoor.ts).
  if (!staff) { if (await staffDoorOpen()) redirect("/staff"); notFound(); }
  // The tables need a PIN of their own on top of the sign-in (lib/boardLock.ts): no unlock = the PIN screen, no data.
  return <Board venue={staff.venueName} lang={await staffLang()} locked={!(await boardIsUnlocked(staff))} />;
}
