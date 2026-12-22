import type { Metadata } from "next";
import { brandName, brandProps } from "@/lib/brand";
import { sampleNote } from "@/lib/demo";
import { loginLook } from "@/lib/loginStyle";
import { currentStaff } from "@/lib/staffAuth";
import { staffLang } from "@/lib/staffLang";
import OwnerApp from "../owner/OwnerApp";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} HR`, robots: { index: false } };
}

// Reads the session cookie on every request.
export const instant = false;

/** The HR dashboard: employee files, attendance, leave, warnings and wages. Signs in with the owner PIN; owner only. */
export default async function HrPage(props: PageProps<"/hr">) {
  const q = await props.searchParams;
  const staff = await currentStaff("owner");
  return <OwnerApp hr lang={await staffLang()} initialTab="hr-people" initialMe={staff ? { name: staff.name, role: staff.role, venue: staff.venueName } : null} look={loginLook("owner", q.look)} brand={brandProps()} sample={sampleNote()} />;
}
