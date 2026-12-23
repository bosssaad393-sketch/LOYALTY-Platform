import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
import { staffDoorOpen } from "@/lib/staffDoor";
import { boardIsUnlocked } from "@/lib/boardLock";
import { kitchenTicket } from "@/lib/table/ticketDb";
import PrintNow from "../../receipt/[tabId]/PrintNow";
import "../../receipt/receipt.css";
import "./ticket.css";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} Kitchen ticket` };
}

export const instant = false;

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Bahrain", hour: "2-digit", minute: "2-digit", hour12: false });

/**
 * One round as a kitchen ticket for the 80 mm printer: big table number, time, dishes with their options and notes, in
 * English and Arabic. ?sections=<ids> prints only a station's dishes; ?print=1 opens the print box at once (with
 * Chrome's kiosk printing it prints straight away). Same locks as the till; only the signed-in person's venue.
 */
export default async function TicketPage({ params, searchParams }: PageProps<"/staff/ticket/[orderId]">) {
  await connection();
  const staff = await currentStaff("staff");
  if (!staff) { if (await staffDoorOpen()) redirect("/staff"); notFound(); }
  if (!(await boardIsUnlocked(staff))) redirect("/staff/till");
  const { orderId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) notFound();
  const q = await searchParams;
  const sections = String(q.sections ?? "").split(",").filter((s) => /^[0-9a-f-]{36}$/i.test(s)).slice(0, 40);
  const invo = String(q.invo ?? "").replace(/[^0-9A-Za-z-]/g, "").slice(0, 12);
  const tk = await kitchenTicket(staff.venueId, orderId, sections);
  if (!tk) notFound();
  return (
    <main className="rc kt">
      <p className="kt-brand">ORBYN{invo ? ` · INVO #${invo}` : ""}</p>
      <p className="kt-table">{tk.table}</p>
      <p className="kt-meta">Round {tk.round} · <span dir="ltr">{time(tk.at)}</span>{tk.source === "guest" ? " · QR" : ""}</p>
      {tk.lines.length === 0 ? <p className="kt-none">Nothing for this station / لا شيء لهذا القسم</p> : (
        <ul className="kt-lines">
          {tk.lines.map((l, i) => (
            <li key={i}>
              <b className="kt-q">{l.qty}×</b>
              <span>
                {l.seat ? <span className="kt-seat">S{l.seat} </span> : null}{l.name}
                {l.nameAr && <span className="kt-ar" dir="rtl">{l.nameAr}</span>}
                {l.options?.map((o, k) => (
                  <span key={k} className={`kt-opt${o.no ? " no" : ""}`} dir="auto">{o.qty > 1 ? `${o.qty}× ` : ""}{o.no ? `NO ${o.en}` : o.en}{o.ar ? ` / ${o.no ? "بدون " : ""}${o.ar}` : ""}</span>
                ))}
                {l.note && <span className="kt-note" dir="auto">» {l.note}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="kt-meta kt-end">{tk.lines.reduce((n, l) => n + l.qty, 0)} items / أصناف</p>
      <PrintNow auto={q.print === "1"} />
    </main>
  );
}
