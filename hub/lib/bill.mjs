// The bill as a page while the internet is down, laid out like the cloud's (web/src/app/staff/receipt): the till's own
// browser prints it, so it also works on a receipt printer that is plugged into the till with a USB cable.

const bhd = (fils) => (fils / 1000).toFixed(3);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const text = (s) => esc(s).replace(/\n/g, "<br>");
const METHOD = { cash: "Cash / نقداً", card: "Card / بطاقة", benefit: "BenefitPay / بنفت", talabat: "Talabat / طلبات", keeta: "Keeta / كيتا" };
const when = (iso) => new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Bahrain", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

/** `paid` = { method, tenderedFils } once it is settled; `gift` = dishes only, no prices; `print` = straight to paper. */
export function billPage({ venue, receipt = {}, tab, paid = null, at, gift = false, print = true }) {
  const lines = tab.lines ?? [], rate = receipt.rateBp ?? null, inclusive = receipt.inclusive !== false;
  const vat = rate == null ? 0 : Math.round((tab.totalFils * rate) / (10000 + rate));
  const net = tab.totalFils - vat;
  // Discounts and voids are inside the total; a few fils either way is only the VAT's rounding.
  const off = lines.reduce((n, l) => n + l.priceFils * l.qty, 0) - (inclusive ? tab.totalFils : net);
  const row = (k, v, c = "") => `<dt class="${c}">${k}</dt><dd class="${c}">${v}</dd>`;
  const money = gift ? "" : `<dl class="line">${off >= 5 ? row("Discount / خصم", `-${bhd(off)}`) : ""}${rate == null ? "" : row("Total excl. VAT / بدون الضريبة", bhd(net)) + row(`VAT ${rate / 100}% / ض.ق.م`, bhd(vat))}${row("TOTAL BHD / الإجمالي", bhd(tab.totalFils), "tot")}${!paid && tab.paidFils > 0 ? row("Paid / المدفوع", bhd(tab.paidFils)) + row("To pay / المتبقي", bhd(tab.balanceFils), "tot") : ""}</dl>`;
  const change = paid?.tenderedFils ? paid.tenderedFils - tab.balanceFils : 0;
  const settled = !paid || gift ? "" : `<p><b>**الفاتورة مدفوعة**<br>**Paid Order**</b></p><dl class="line">${row(METHOD[paid.method] ?? esc(paid.method), bhd(paid.tenderedFils ?? tab.balanceFils))}${change > 0 ? row("Change / الباقي", bhd(change)) : ""}</dl><p>The receipt number is given when the internet is back.</p>`;
  const title = gift ? "GIFT RECEIPT / إيصال هدية" : !paid ? "BILL - NOT A RECEIPT / فاتورة مبدئية" : rate != null && receipt.vatNumber ? "Tax Invoice / فاتورة ضريبية" : "RECEIPT / إيصال";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(venue)}</title><style>
@page{margin:3mm}body{margin:0;background:#fff;color:#000;font:12px/1.35 Consolas,ui-monospace,monospace}main{width:68mm;margin:0 auto;padding:4mm 0}
h1{font-size:16px;margin:0 0 2px;text-align:center}h2{font-size:11px;margin:6px 0;padding:3px 0;border-block:1px dashed #000;text-align:center}p{margin:4px 0;text-align:center}
dl{display:grid;grid-template-columns:1fr auto;gap:1px 8px;margin:6px 0}dd,dt{margin:0}dd,.m{text-align:right;white-space:nowrap}.line,table{border-top:1px dashed #000;padding-top:4px}.tot{font-weight:700;font-size:14px}
table{width:100%;border-collapse:collapse}td{vertical-align:top;padding:2px 0}.q{width:2.6em}.ar{display:block;direction:rtl}nav{display:flex;gap:8px;justify-content:center;margin-top:16px}button{font:inherit;font-size:15px;padding:10px 18px}@media print{nav{display:none}main{padding:0}}
</style><main><h1>${esc(venue)}</h1>${receipt.header ? `<p>${text(receipt.header)}</p>` : ""}${receipt.vatNumber && !gift ? `<p>VAT No. / الرقم الضريبي: ${esc(receipt.vatNumber)}</p>` : ""}<h2>${title}</h2>
<dl>${row("Table / الطاولة", esc(tab.table))}${row("Date / التاريخ", when(at))}</dl>
<table>${lines.map((l) => `<tr><td class="q">${Number(l.qty)}×</td><td>${esc(l.name)}${l.nameAr ? `<span class="ar">${esc(l.nameAr)}</span>` : ""}</td>${gift ? "" : `<td class="m">${bhd(l.priceFils * l.qty)}</td>`}</tr>`).join("")}</table>
${money}${settled}<p>${receipt.footer ? text(receipt.footer) : "Thank you / شكراً لزيارتكم"}</p>
<nav><button onclick="print()">Print / طباعة</button><button onclick="window.close()">Close / إغلاق</button></nav></main>
<script>${print ? `if(location.hostname==="localhost")addEventListener("afterprint",()=>close(),{once:true});print()` : ""}</script></html>`;
}
