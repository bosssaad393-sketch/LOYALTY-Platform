import { staffLang } from "@/lib/staffLang";
import type { Metadata } from "next";
import { currentStaff } from "@/lib/staffAuth";
import { loginLook } from "@/lib/loginStyle";
import { brandName, brandProps } from "@/lib/brand";
import { appIcons } from "@/lib/appIcons";
import { isStampVenue, isVisitVenue } from "@/lib/venueKind";
import { tableFloorOn } from "@/lib/tableOrders";
import { notFound, redirect } from "next/navigation";
import { staffDoorOpen } from "@/lib/staffDoor";
import { staffHome } from "@/lib/staffHome";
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
  const { look, go } = await searchParams;
  const staff = await currentStaff("staff");
  if (staff && go === "device") redirect("/device");
  if (staff && (go === "till" || go === "kitchen" || go === "waiter" || go === "stock")) redirect(`/staff/${go}`);
  // Signed in with a PIN that has its own screen (0061): that screen, every time.
  const home = staff ? await staffHome(staff.venueId, staff.id) : null;
  if (home) redirect(`/staff/${home}`);
  const lang = await staffLang();
  const [stampVenue, visitVenue] = await Promise.all([isStampVenue(brandProps().slug), isVisitVenue(brandProps().slug)]);
  return <StaffApp lang={lang} stampVenue={stampVenue} visitVenue={visitVenue} tableBoard={!stampVenue && (!visitVenue || (staff ? await tableFloorOn(staff.venueId) : false))} brand={brandProps()} look={loginLook("staff", look)} initialMe={staff ? { name: staff.name, role: staff.role, venue: staff.venueName } : null} />;
}
