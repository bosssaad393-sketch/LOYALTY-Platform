import { Fragment } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
import { staffDoorOpen } from "@/lib/staffDoor";
import { boardIsUnlocked } from "@/lib/boardLock";
import { receiptData } from "@/lib/till/store";
import { benefitQrOf } from "@/lib/till/benefitQr";
import { bhd } from "@/lib/till/money";
import PrintNow from "./PrintNow";
import "./receipt.css";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} Receipt` };
}

export const instant = false;

const METHOD: Record<string, [string, string]> = {
  cash: ["Cash", "نقداً"], card: ["Card", "بطاقة"], benefit: ["BenefitPay", "بنفت"], talabat: ["Talabat", "طلبات"], keeta: ["Keeta", "كيتا"], mixed: ["Mixed", "مختلط"], tap: ["Online", "إلكتروني"],
};
const methodName = (m: string) => (METHOD[m] ?? (m.startsWith("online") ? METHOD.tap : [m, m]));
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Bahrain", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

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
  const auto = (await searchParams).print === "1";
  // An open bill carries the venue's BenefitPay QR (0057) so the guest can pay from the table.
  const qr = !r.closed && r.bill.totalFils > 0 ? await benefitQrOf(staff.venueId) : null;
  const b = r.bill;
  const taxInvoice = r.closed && b.rateBp != null && !!r.vatNumber;
  const pct = b.rateBp != null ? `${b.rateBp / 100}%` : "";
  const change = r.payments.reduce((s, p) => s + (p.tenderedFils != null ? p.tenderedFils - p.amountFils : 0), 0);
  return (
    <main className="rc">
      <header className="rc-head">
        <h1>{r.venueName}</h1>
        {r.header && <p className="rc-pre">{r.header}</p>}
        {r.vatNumber && <p>VAT No. / الرقم الضريبي: <span dir="ltr">{r.vatNumber}</span></p>}
        <h2>
          {!r.closed ? "BILL - NOT A RECEIPT / فاتورة مبدئية" : taxInvoice ? "SIMPLIFIED TAX INVOICE / فاتورة ضريبية مبسطة" : "RECEIPT / إيصال"}
        </h2>
      </header>
      <dl className="rc-meta">
        {r.receiptNo != null && <><dt>No. / رقم</dt><dd>{r.receiptNo}</dd></>}
        <dt>Table / الطاولة</dt><dd>{r.table}</dd>
        <dt>Date / التاريخ</dt><dd dir="ltr">{when(r.closedAt ?? new Date().toISOString())}</dd>
      </dl>
      <table className="rc-lines">
        <tbody>
          {r.lines.map((l) => (
            <tr key={`${l.name}|${l.priceFils}`}>
              <td className="q">{l.qty}×</td>
              <td>{l.name}{l.nameAr && <span className="ar">{l.nameAr}</span>}</td>
              <td className="m">{bhd(l.priceFils * l.qty)}</td>
            </tr>
          ))}
          {r.adjustments.map((a, i) => (
            <tr key={i} className="adj">
              <td className="q">{a.kind === "void" ? `-${a.qty}` : ""}</td>
              <td>{a.kind === "void" ? `Void / إلغاء: ${a.itemName}` : `Discount / خصم${a.percentBp ? ` ${a.percentBp / 100}%` : ""}`}</td>
              <td className="m">{a.kind === "void" || a.amountFils ? `-${bhd(a.amountFils ?? 0)}` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="rc-sum">
        {(b.voidFils > 0 || b.discountFils > 0) && <><dt>Subtotal / المجموع</dt><dd>{bhd(b.subtotalFils)}</dd></>}
        {b.voidFils > 0 && <><dt>Voids / ملغى</dt><dd>-{bhd(b.voidFils)}</dd></>}
        {b.discountFils > 0 && <><dt>Discount / خصم</dt><dd>-{bhd(b.discountFils)}</dd></>}
        {b.rateBp != null && <><dt>Total excl. VAT / بدون الضريبة</dt><dd>{bhd(b.netFils)}</dd></>}
        {b.rateBp != null && <><dt>VAT {pct} / ض.ق.م</dt><dd>{bhd(b.vatFils)}</dd></>}
        <dt className="tot">TOTAL BHD / الإجمالي</dt><dd className="tot">{bhd(b.totalFils)}</dd>
      </dl>
      {r.payments.length > 0 && (
        <dl className="rc-pay">
          {r.payments.map((p, i) => { const [en, ar] = methodName(p.method); return <Fragment key={i}><dt>{en} / {ar}</dt><dd>{bhd(p.tenderedFils ?? p.amountFils)}</dd></Fragment>; })}
          {change > 0 && <><dt>Change / الباقي</dt><dd>{bhd(change)}</dd></>}
        </dl>
      )}
      {qr && (
        <section className="rc-qr">
          <p>Pay by BenefitPay / ادفع عبر بنفت</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="BenefitPay QR" />
          <p>Show the cashier when paid / أظهر الدفع للكاشير</p>
        </section>
      )}
      <footer className="rc-foot">
        {r.footer ? <p className="rc-pre">{r.footer}</p> : <p>Thank you / شكراً لزيارتكم</p>}
      </footer>
      <PrintNow auto={auto} />
    </main>
  );
}
