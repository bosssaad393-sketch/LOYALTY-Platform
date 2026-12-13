import type { Metadata } from "next";
import { currentStaff } from "@/lib/staffAuth";
import { loginLook } from "@/lib/loginStyle";
import { brandName, brandProps } from "@/lib/brand";
import { appIcons } from "@/lib/appIcons";
import { getLocale } from "next-intl/server";
import { isStampVenue } from "@/lib/venueKind";
import { notFound } from "next/navigation";
import { staffDoorOpen } from "@/lib/staffDoor";
import StaffApp from "./StaffApp";

export function generateMetadata(): Metadata {
  const title = `${brandName()} Staff`;
  return { title, manifest: "/staff.webmanifest", icons: { apple: appIcons(brandProps().slug).apple }, appleWebApp: { capable: true, title, statusBarStyle: "black-translucent" } };
}

// Reads the staff session cookie on every request.
export const instant = false;

export default async function StaffPage({ searchParams }: PageProps<"/staff">) {
  // Typing the address is not enough: a browser that was never let in sees "not found" (lib/staffDoor.ts).
  if (!(await staffDoorOpen())) notFound();
  const { look } = await searchParams;
  const staff = await currentStaff("staff");
  const lang = (await getLocale()) === "ar" ? "ar" : "en";
  const stampVenue = await isStampVenue(brandProps().slug);
  return <StaffApp lang={lang} stampVenue={stampVenue} brand={brandProps()} look={loginLook("staff", look)} initialMe={staff ? { name: staff.name, role: staff.role, venue: staff.venueName } : null} />;
}
