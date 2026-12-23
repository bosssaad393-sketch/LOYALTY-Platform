import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
import { staffDoorOpen } from "@/lib/staffDoor";
import { boardIsUnlocked } from "@/lib/boardLock";
import { receiptData } from "@/lib/till/store";
import { benefitQrOf } from "@/lib/till/benefitQr";
import PrintNow from "./PrintNow";
import ReceiptView from "../ReceiptView";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} Receipt` };
}

export const instant = false;

/**
 * The printed bill (open tab) or receipt (closed tab), sized for an 80 mm receipt printer, English and Arabic.
 * With VAT set up it is a simplified tax invoice (Bahrain NBR: seller, VAT number, date, items, VAT and total).
 * Same locks as the till: staff sign-in and the tables PIN; only the signed-in person's venue.
 */
export default async function ReceiptPage({ params, searchParams }: PageProps<"/staff/receipt/[tabId]">) {
  await connection();
  const staff = await currentStaff("staff");
  if (!staff) { if (await staffDoorOpen()) redirect("/staff"); notFound(); }
  if (!(await boardIsUnlocked(staff))) redirect("/staff/till");
  const { tabId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(tabId)) notFound();
  const r = await receiptData(staff.venueId, tabId);
  if (!r) notFound();
  const sp = await searchParams;
  const auto = sp.print === "1";
  const gift = sp.gift === "1";
  // An open bill carries the venue's BenefitPay QR (0057) so the guest can pay from the table.
  const qr = !r.closed && r.bill.totalFils > 0 ? await benefitQrOf(staff.venueId) : null;
  return (
    <ReceiptView r={r} qr={gift ? null : qr} gift={gift}>
      <PrintNow auto={auto} />
    </ReceiptView>
  );
}
