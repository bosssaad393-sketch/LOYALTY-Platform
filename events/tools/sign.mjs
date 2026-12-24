// The printed sign with the one QR code, in three designs. node tools/sign.mjs <1|2|3> <out.html> [address], then print to A4.
import { readFileSync, writeFileSync } from "node:fs";
import { qr } from "../site/qr.js";
import { scene } from "./scene.mjs";

const [, , design = "1", out = "sign.html", address = "https://events.orbyn.co"] = process.argv;
const b64 = (p) => readFileSync(new URL(p, import.meta.url)).toString("base64");
const rows = qr(address), n = rows.length;
const code = `<svg class="qr" viewBox="-4 -4 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><rect x="-4" y="-4" width="${n + 8}" height="${n + 8}" fill="#fffdf8"/><path fill="#012b1b" d="${rows.flatMap((r, y) => r.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("")}"/></svg>`;
const logo = (c) => `<img class="logo" src="data:image/png;base64,${b64(`./logo-print-${c}.png`)}" alt="Al Roshinah">`;
const en = (t, tag = "span") => `<${tag} lang="en" dir="ltr">${t}</${tag}>`;
const dish = `<div class="dish"><div><h2>تيكا تاكو</h2>${en("Tikka Taco", "p")}</div><div><p class="or">حار أو غير حار</p>${en("Spicy or Not Spicy", "p")}</div><p class="price" dir="ltr"><small>BHD</small>2.000</p></div>`;
const ways = `<div class="ways"><section><h3>تبي تطلب؟ ${en("To order")}</h3><p>امسح واختر، ثم ادفع عندنا</p>${en("Scan, choose, then pay at the stall", "p")}</section>
<section><h3>طلبت؟ ${en("Already ordered?")}</h3><p>امسح واكتب رقمك، وتعرف متى يجهز</p>${en("Scan, type your number, see when it is ready", "p")}</section></div>`;
const foot = `<footer><span>بطاقة ولاء الروشنة في نفس الرمز</span>${en("Your Al Roshinah loyalty card is in the same code")}${en("Powered by Orbyn")}</footer>`;
const weave = (w, count, ground, ink, gold) => `<svg class="weave" viewBox="0 0 ${w} ${count * w}">${Array.from({ length: count }, (_, i) => { const c = w / 2, y = i * w + c, d = (r, fill) => `<path d="M${c} ${y - r}L${c + r * 0.8} ${y}L${c} ${y + r}L${c - r * 0.8} ${y}Z" fill="${fill}"/>`; return d(w * 0.47, ink) + d(w * 0.29, ground) + d(w * 0.15, gold); }).join("")}</svg>`;

const base = `@font-face { font-family: Naskh; src: url(data:font/woff2;base64,${b64("../site/fonts/naskh.woff2")}); font-weight: 400 700; }
@font-face { font-family: Baskerville; src: url(data:font/woff2;base64,${b64("../site/fonts/baskerville.woff2")}); font-weight: 400 700; }
@page { size: 210mm 297mm; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { width: 210mm; height: 297mm; position: relative; overflow: hidden; font-family: Naskh, serif; color: #013220; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
[lang=en], .price { font-family: Baskerville, serif; } .logo, .qr { display: block; }
.dish { display: flex; justify-content: space-between; align-items: center; } .dish h2 { font: 700 34pt/1.15 Naskh; } .dish h2 + p { font-size: 15pt; line-height: 1.2; text-align: right; } .dish .or { font: 700 18pt/1.3 Naskh; } .dish .or + p { font-size: 11.5pt; text-align: right; } .price { font-size: 36pt; font-weight: 700; line-height: 1; white-space: nowrap; } .price small { font-size: 13pt; margin-right: 2.5mm; }
.ways { display: grid; grid-template-columns: 1fr 1fr; gap: 10mm; } .ways h3 { font: 700 21pt/1.3 Naskh; white-space: nowrap; } .ways h3 span { font-size: 12.5pt; font-weight: 400; margin-right: 2mm; } .ways p { font-size: 14pt; font-weight: 700; line-height: 1.45; text-wrap: balance; } .ways p[lang] { font-size: 9.6pt; font-weight: 400; text-align: right; white-space: nowrap; }
footer { position: absolute; bottom: 6mm; left: 14mm; right: 14mm; display: flex; justify-content: space-between; align-items: baseline; font-size: 11.5pt; font-weight: 700; } footer [lang] { font-size: 8.5pt; font-weight: 400; }`;

const designs = {
  // The covered street of the souq, with the code in the lit arch.
  1: () => [`body { background: #013220; } body > svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.arch { position: absolute; left: 44mm; width: 122mm; top: 72mm; text-align: center; color: #faf8f3; } .arch .logo { width: 50mm; margin: 0 auto 1mm; } .at { font: 700 17pt/1.5 Naskh; color: #e0c98a; } .arch h1 { font: 700 35pt/1.3 Naskh; } .arch h1 + p { font-size: 13pt; margin-bottom: 3.5mm; } .qr { width: 92mm; margin: 0 auto; }
.sheet { position: absolute; inset: auto 0 0; height: 79mm; background: #faf8f3; padding: 6mm 14mm 0; border-top: 1.2mm solid #c9a96e; } .ways { border-top: .3mm solid #cbbf9f; margin-top: 4mm; padding-top: 3mm; } .ways h3 { color: #a63a1b; }`,
  `${scene({ W: 2100, H: 2970, cy: 1480, half: 760, up: 950, down: 800, near: 1.72, panels: 6, arch: { r: 610, top: 620, foot: 2250 }, id: "a" }).svg}
<div class="arch">${logo("light")}<p class="at">في هوا المنامة</p><h1>اطلب وتابع طلبك</h1>${en("Scan to order and to follow your order", "p")}${code}</div><div class="sheet">${dish}${ways}${foot}</div>`],

  // Their own name is written in squares, like the code itself: the two are set as one wall of squares.
  2: () => [`body { background: #faf8f3; padding: 15mm 15mm 0; } .logo { width: 180mm; } .mid { display: grid; grid-template-columns: 118mm 1fr; gap: 9mm; margin-top: 9mm; direction: ltr; } .qr { width: 118mm; outline: 1.6mm solid #013220; }
.side { direction: rtl; display: flex; flex-direction: column; justify-content: space-between; height: 118mm; } .side .at { font: 700 21pt/1.3 Naskh; color: #a63a1b; } .side h1 { font: 700 40pt/1.2 Naskh; } .side h1 + p { font-size: 12.5pt; line-height: 1.4; text-align: right; }
.side .dish { display: block; border-top: 1.6mm solid #013220; padding-top: 3mm; } .side .dish h2 { font-size: 27pt; } .side .dish .or { font-size: 15pt; margin-top: 1mm; } .side .dish .or + p { font-size: 11pt; } .side .price { font-size: 30pt; margin-top: 4mm; text-align: right; }
.band { position: absolute; inset: auto 0 0; height: 84mm; background: #013220; color: #faf8f3; padding: 11mm 15mm 0; } .ways h3 { color: #e0c98a; font-size: 32pt; } .ways h3 span { display: block; font-size: 15pt; margin: 0 0 3mm; text-align: right; } .ways p { font-size: 17pt; } .ways p[lang] { font-size: 11pt; white-space: normal; } .ways section + section { border-right: .4mm solid #3c6653; padding-right: 8mm; } footer { left: 15mm; right: 15mm; }`,
  `${logo("green")}<div class="mid">${code}<div class="side"><div><p class="at">في هوا المنامة</p><h1>امسح<br>واطلب</h1>${en("Scan to order<br>and to follow it", "p")}</div>${dish}</div></div><div class="band">${ways}${foot}</div>`],

  // Walk around the souq while it is made: the phone shows the page that tells them.
  3: () => [`body { background: #013220; color: #faf8f3; padding: 14mm 38mm 0 15mm; } .weave { position: absolute; right: 0; top: 0; width: 25mm; height: 297mm; background: #f4ead2; border-left: 1.2mm solid #c9a96e; }
.logo { width: 62mm; margin-left: auto; margin-right: 0; } .head { display: flex; justify-content: space-between; align-items: center; } .at { font: 700 19pt/1 Naskh; color: #e0c98a; } h1 { font: 700 68pt/1.25 Naskh; margin-top: 5mm; } h1 + p { font-size: 18pt; line-height: 1.35; text-align: right; }
.two { display: grid; grid-template-columns: 98mm 1fr; gap: 9mm; align-items: center; margin-top: 8mm; direction: ltr; } .qr { width: 98mm; }
.phone { width: 50mm; height: 98mm; border-radius: 7mm; border: 1.6mm solid #c9a96e; background: #f3efe6; color: #013220; text-align: center; direction: rtl; padding: 10mm 3mm 0; } .phone .logo { width: 28mm; margin: 0 auto 6mm; } .phone b { display: block; font: 700 21pt/1.3 Naskh; } .phone span { font-size: 10pt; } .phone strong { display: block; font: 600 66pt/1.15 Baskerville; margin-top: 3mm; } .phone i { display: block; font: 700 13pt/1.4 Naskh; border-top: .4mm solid #c9a96e; margin: 3mm 3mm 0; padding-top: 2mm; }
.dish { margin-top: 10mm; border-top: .4mm solid #3c6653; padding-top: 6mm; } .dish .or, .dish h2 { font-size: 26pt; } .dish .or { font-size: 16pt; } .price { font-size: 30pt; color: #e0c98a; } .ways { margin-top: 6mm; border-top: .4mm solid #3c6653; padding-top: 5mm; gap: 8mm; } .ways h3 { color: #e0c98a; font-size: 26pt; } .ways h3 span { display: block; font-size: 13pt; margin: 0 0 2mm; text-align: right; } .ways p { font-size: 15pt; } .ways p[lang] { font-size: 10.5pt; white-space: normal; } footer { left: 15mm; right: 38mm; } footer span:first-child { font-size: 10.5pt; } footer [lang] { font-size: 7.6pt; }`,
  `${weave(100, 12, "#f4ead2", "#0b4a33", "#c08a3e")}<div class="head">${logo("light")}<p class="at">في هوا المنامة</p></div><h1>اطلب وتمشّى</h1>${en("Order, then walk around the souq", "p")}
<div class="two">${code}<div class="phone">${logo("green")}<b>طلبك جاهز</b>${en("Your order is ready")}<strong dir="ltr">24</strong><i>تفضل لاستلامه</i></div></div>${dish}${ways}${foot}`],
};
const [css, body] = designs[design]();
writeFileSync(out, `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>Al Roshinah: scan to order and follow</title><style>${base}\n${css}</style></head><body>${body}</body></html>`);
