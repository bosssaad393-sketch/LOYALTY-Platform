import { Fragment, type ReactNode } from "react";
import { bhd, vatInside } from "@/lib/till/money";
import type { receiptData } from "@/lib/till/store";
import "./receipt.css";

const METHOD: Record<string, [string, string]> = {
  cash: ["Cash", "نقداً"], card: ["Card", "بطاقة"], benefit: ["BenefitPay", "بنفت"], talabat: ["Talabat", "طلبات"], keeta: ["Keeta", "كيتا"], voucher: ["Voucher", "قسيمة"], gift: ["Gift card", "بطاقة هدية"], debt: ["On account", "على الحساب"], cheque: ["Cheque", "شيك"], wallet: ["Wallet", "محفظة"], mixed: ["Mixed", "مختلط"], tap: ["Online", "إلكتروني"],
};
const methodName = (m: string) => (METHOD[m] ?? (m.startsWith("online") ? METHOD.tap : [m, m]));
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Bahrain", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export type Receipt = NonNullable<Awaited<ReturnType<typeof receiptData>>>;

/** The bill or receipt, 80 mm wide, English and Arabic: printed at the till and shown to the guest from their WhatsApp link. */
/** `gift` = a gift receipt: the dishes and quantities only, no prices, totals or payments. */
export default function ReceiptView({ r, qr, gift = false, children }: { r: Receipt; qr?: string | null; gift?: boolean; children?: ReactNode }) {
  const b = r.bill;
  const taxInvoice = r.closed && b.rateBp != null && !!r.vatNumber;
  const pct = b.rateBp != null ? `${b.rateBp / 100}%` : "";
  const change = r.payments.reduce((s, p) => s + (p.tenderedFils != null ? p.tenderedFils - p.amountFils - (p.tipFils ?? 0) : 0), 0);
  const tips = r.payments.reduce((s, p) => s + (p.tipFils ?? 0), 0);
  if (gift) {
    return (
      <main className="rc">
        <header className="rc-head"><h1>{r.venueName}</h1>{r.header && <p className="rc-pre">{r.header}</p>}<h2>GIFT RECEIPT / إيصال هدية</h2></header>
        <dl className="rc-meta">
          {r.receiptNo != null && <><dt>Check No. / رقم الفاتورة</dt><dd>{r.receiptNo}</dd></>}
          <dt>Date / التاريخ</dt><dd dir="ltr">{when(r.closedAt ?? new Date().toISOString())}</dd>
        </dl>
        <table className="rc-lines"><tbody>
          {r.lines.map((l) => <tr key={`${l.name}|${l.priceFils}`}><td className="q">{l.qty}×</td><td>{l.name}{l.nameAr && <span className="ar">{l.nameAr}</span>}</td></tr>)}
        </tbody></table>
        <footer className="rc-foot">{r.footer ? <p className="rc-pre">{r.footer}</p> : <p>Thank you / شكراً لزيارتكم</p>}</footer>
        {children}
      </main>
    );
  }
  return (
    <main className="rc">
      <header className="rc-head">
        <h1>{r.venueName}</h1>
        {r.header && <p className="rc-pre">{r.header}</p>}
        {r.vatNumber && <p>VAT No. / الرقم الضريبي: <span dir="ltr">{r.vatNumber}</span></p>}
        <h2>
          {!r.closed ? "BILL - NOT A RECEIPT / فاتورة مبدئية" : taxInvoice ? "Tax Invoice / فاتورة ضريبية" : "RECEIPT / إيصال"}
        </h2>
      </header>
      <dl className="rc-meta">
        {r.receiptNo != null && <><dt>Check No. / رقم الفاتورة</dt><dd>{r.receiptNo}</dd></>}
        <dt>Table / الطاولة</dt><dd>{r.table}</dd>
        <dt>Date / التاريخ</dt><dd dir="ltr">{when(r.closedAt ?? new Date().toISOString())}</dd>
      </dl>
      <table className="rc-lines">
        <tbody>
          {r.lines.map((l) => (
            <tr key={`${l.name}|${l.priceFils}`}>
              <td className="q">{l.qty}×</td>
              <td>{l.name}{l.nameAr && <span className="ar">{l.nameAr}</span>}</td>
              <td className="m">{bhd(l.priceFils * l.qty)}{b.rateBp != null && b.inclusive && <span className="lv">VAT {pct} {bhd(vatInside(l.priceFils * l.qty, b.rateBp))}</span>}</td>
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
      {b.rateBp != null && (
        <table className="rc-vat">
          <caption>VAT {pct} Summary / ملخص الضريبة</caption>
          <thead><tr><th>VAT%</th><th>Net</th><th>VAT</th><th>Total</th></tr></thead>
          <tbody>
            <tr><td>{pct}</td><td>{bhd(b.netFils)}</td><td>{bhd(b.vatFils)}</td><td>{bhd(b.totalFils)}</td></tr>
            <tr><td>0%</td><td>{bhd(0)}</td><td>{bhd(0)}</td><td>{bhd(0)}</td></tr>
          </tbody>
        </table>
      )}
      {r.closed && <p className="rc-paid">**الفاتورة مدفوعة**<br />**Paid Order**</p>}
      {r.payments.length > 0 && (
        <dl className="rc-pay">
          {r.payments.map((p, i) => { const [en, ar] = methodName(p.method); return <Fragment key={i}><dt>{en} / {ar}</dt><dd>{bhd(p.tenderedFils ?? p.amountFils)}</dd></Fragment>; })}
          {tips > 0 && <><dt>Tip / إكرامية</dt><dd>{bhd(tips)}</dd></>}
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
        {b.rateBp != null && b.inclusive && !r.footer?.includes("inclusive") && <p>All prices are inclusive of VAT ({pct})</p>}
      </footer>
      {children}
    </main>
  );
}
