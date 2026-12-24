// The printed sign with the one QR code. node tools/sign.mjs <address> <out.html>, then print the page to A4.
import { readFileSync, writeFileSync } from "node:fs";
import { qr } from "../site/qr.js";
import { scene } from "./scene.mjs";

const [, , address = "https://events.orbyn.co", out = "sign.html"] = process.argv;
const b64 = (p) => readFileSync(new URL(p, import.meta.url)).toString("base64");
const rows = qr(address), n = rows.length;
const code = `<svg class="qr" viewBox="-4 -4 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><rect x="-4" y="-4" width="${n + 8}" height="${n + 8}" fill="#fffdf8"/><path fill="#012b1b" d="${rows.flatMap((r, y) => r.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("")}"/></svg>`;
const street = scene({ W: 2100, H: 2970, cy: 1500, half: 760, up: 950, down: 800, near: 1.72, panels: 6, arch: { r: 610, top: 640, foot: 2300 }, id: "a" }).svg;
const step = (no, ar, en) => `<li><b>${no}</b><span><strong lang="ar">${ar}</strong><em lang="en" dir="ltr">${en}</em></span></li>`;

writeFileSync(out, `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>Al Roshinah: scan to order</title><style>
@font-face { font-family: Naskh; src: url(data:font/woff2;base64,${b64("../site/fonts/naskh.woff2")}); font-weight: 400 700; }
@font-face { font-family: Baskerville; src: url(data:font/woff2;base64,${b64("../site/fonts/baskerville.woff2")}); font-weight: 400 700; }
@page { size: 210mm 297mm; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { width: 210mm; height: 297mm; position: relative; overflow: hidden; background: #013220; color: #013220; font-family: Baskerville, Naskh, serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
[lang=ar] { font-family: Naskh, serif; }
body > svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.arch { position: absolute; left: 44mm; width: 122mm; top: 74mm; text-align: center; color: #faf8f3; }
.arch img { width: 50mm; display: block; margin: 0 auto 1mm; } .arch .at { font: 700 17pt/1.5 Naskh; color: #e0c98a; }
.arch h1 { font: 700 38pt/1.3 Naskh; } .arch h1 + p { font-size: 14pt; margin-bottom: 4mm; }
.qr { width: 92mm; height: 92mm; display: block; margin: 0 auto; }
.sheet { position: absolute; left: 0; right: 0; bottom: 0; height: 74mm; background: #faf8f3; padding: 7mm 14mm 0; border-top: 1.2mm solid #c9a96e; }
.dish { display: flex; justify-content: space-between; align-items: center; }
.dish h2 { font: 700 34pt/1.25 Naskh; } .dish h2 span { font: 400 19pt/1 Baskerville; margin-right: 4mm; }
.dish p { font: 700 16pt/1.4 Naskh; } .dish p span { font: 400 12pt/1 Baskerville; margin-right: 3mm; }
.dish .price { text-align: center; direction: ltr; font: 700 34pt/1 Baskerville; } .price small { font-size: 13pt; margin-right: 2.5mm; }
ol { list-style: none; display: grid; grid-template-columns: repeat(3, 1fr); gap: 6mm; border-top: .3mm solid #cbbf9f; margin-top: 4mm; padding-top: 4mm; }
li { display: flex; gap: 3mm; align-items: flex-start; } li b { font: 700 24pt/1 Naskh; color: #a63a1b; } strong { display: block; font-size: 14.5pt; line-height: 1.35; } em { display: block; font-style: normal; white-space: nowrap; font-size: 9pt; line-height: 1.4; text-align: right; }
footer { position: absolute; bottom: 4.5mm; left: 14mm; right: 14mm; display: flex; justify-content: space-between; align-items: baseline; font-size: 8.5pt; } footer [lang=ar] { font-size: 12pt; font-weight: 700; }
</style></head><body>${street}
<div class="arch"><img src="data:image/png;base64,${b64("../site/logo.png")}" alt="Al Roshinah"><p class="at">في هوا المنامة</p><h1>امسح واطلب</h1><p lang="en" dir="ltr">Scan to see the menu and order</p>${code}</div>
<div class="sheet"><div class="dish"><div><h2>تيكا تاكو<span lang="en" dir="ltr">Tikka Taco</span></h2><p>حار أو غير حار<span lang="en" dir="ltr">Spicy or Not Spicy</span></p></div><p class="price"><small>BHD</small>2.000</p></div>
<ol>${step("١", "امسح الرمز واختر", "Scan the code and choose")}${step("٢", "قل رقمك وادفع عندنا", "Tell us your number and pay")}${step("٣", "ننبّهك عندما يجهز", "We tell you when it is ready")}</ol>
<footer><span lang="ar">بطاقة ولاء الروشنة في نفس الرمز</span><span lang="en" dir="ltr">Your Al Roshinah loyalty card is in the same code</span><span lang="en" dir="ltr">Powered by Orbyn</span></footer></div>
</body></html>`);
