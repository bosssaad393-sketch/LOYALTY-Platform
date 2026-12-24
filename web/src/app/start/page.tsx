import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { showcase } from "@/lib/demo";
import { kitBase } from "@/lib/table/qrKit";
import { QR_QUIET, qrShape } from "@/lib/qr";
import { staffLang } from "@/lib/staffLang";
import { AR } from "@/lib/uiArabic";
import StartLang from "./StartLang";
import "./start.css";

export const metadata: Metadata = { title: "Orbyn", description: "The whole restaurant in one system.", robots: { index: false, follow: false } };
export const instant = false;

/** The showcase's front door: one tap opens each screen, signed in. The buttons are plain links to start/[door]/route.ts. */
export default async function StartPage() {
  await connection();
  if (!showcase()) notFound();
  const lang = await staffLang(), t = (en: string) => (lang === "ar" ? AR[en] ?? en : en);
  const h = await headers();
  const base = kitBase(process.env.PUBLIC_BASE_URL, h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto") ?? "https");
  const qr = qrShape(`${base ?? ""}/start/table`);
  const side = qr.size + QR_QUIET * 2;
  const doors: [string, string, string][] = [
    ["till", t("Till"), t("Orders, tables, bills, payment")],
    ["kitchen", t("Kitchen"), t("Tickets and timers")],
    ["waiter", t("Waiter handheld"), t("Take orders at the table")],
    ["owner", t("Owner dashboard"), t("Sales, menu, guests, offers")],
    ["hr", t("HR"), t("Attendance, rota, leave, wages")],
    ["stock", t("Supplies"), t("Stock, deliveries, recipes")],
    ["card", t("Loyalty card"), t("Join, collect visits, use gifts")],
    ["book", t("Book a table"), t("The request lands on the till")],
  ];
  return (
    <main className="sw" lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <header className="sw-top">
        {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
        <img src="/orbyn-logo-horizontal.svg" alt="Orbyn" width={168} height={46} />
        <StartLang lang={lang} />
      </header>
      <div className="sw-body">
        <section className="sw-main">
          <h1>{t("The whole restaurant in one system")}</h1>
          <p className="sw-lead">{t("Open a screen. An order sent from a phone lands on the till, in the kitchen and in the owner’s numbers.")}</p>
          <a className="sw-table" href="/start/table"><b>{t("Sit at a table")}</b><small>{t("The guest’s phone: menu, order, bill")}</small></a>
          <nav className="sw-doors" aria-label={t("Screens")}>
            {doors.map(([id, title, note]) => <a key={id} href={`/start/${id}`}><b>{title}</b><small>{note}</small></a>)}
          </nav>
          <p className="sw-pins">{t("If a screen asks for a PIN: till 2004, waiter 2580, owner 482615.")}</p>
        </section>
        <aside className="sw-qr">
          <svg viewBox={`0 0 ${side} ${side}`} role="img" aria-label={t("QR code: sit at a table")} shapeRendering="crispEdges">
            <rect width={side} height={side} fill="#eaf7f5" />
            <path transform={`translate(${QR_QUIET} ${QR_QUIET})`} d={qr.d} fill="#04191d" />
          </svg>
          <b>{t("Scan with a phone")}</b>
          <small>{t("You sit at a free table. Order, then watch it arrive on the till here.")}</small>
        </aside>
      </div>
      <footer className="sw-foot">orbyn.co</footer>
    </main>
  );
}
