import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getLocale } from "next-intl/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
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
  if (!staff) redirect("/staff");
  const lang = (await getLocale()) === "ar" ? "ar" : "en";
  return <Till venue={staff.venueName} lang={lang} role={staff.role} />;
}
