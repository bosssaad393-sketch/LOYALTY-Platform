import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { brandName } from "@/lib/brand";
import { currentStaff } from "@/lib/staffAuth";
import { staffDoorOpen } from "@/lib/staffDoor";
import { boardIsUnlocked } from "@/lib/boardLock";
import { noticeById } from "@/lib/table/notice";
import PrintNow from "../../receipt/[tabId]/PrintNow";
import "../../receipt/receipt.css";
import "../../ticket/[orderId]/ticket.css";

export function generateMetadata(): Metadata {
  return { title: `${brandName()} Kitchen notice` };
}

export const instant = false;

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: "Asia/Bahrain", hour: "2-digit", minute: "2-digit", hour12: false });

/** A kitchen slip that is not a new round: "ORDER CHANGED" (only the differences) or "TABLE MOVED: X to Y". 80 mm, same locks as the ticket. */
export default async function NoticePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const staff = await currentStaff("staff");
  if (!staff) { if (await staffDoorOpen()) redirect("/staff"); notFound(); }
  if (!(await boardIsUnlocked(staff))) redirect("/staff/till");
  const { id } = await params;
  if (!/^[0-9a-z-]{1,40}$/i.test(id)) notFound();
  const q = await searchParams;
  const n = await noticeById(staff.venueId, id);
  if (!n) notFound();
  return (
    <main className="rc kt">
      <p className="kt-brand">ORBYN</p>
      {n.kind === "moved" ? (
        <>
          <p className="kt-alert">TABLE MOVED<span dir="rtl">تغيير الطاولة</span></p>
          <p className="kt-table" dir="ltr">{n.from} → {n.to}</p>
          <p className="kt-meta">Everything for table {n.from} now goes to table {n.to}. Same order, do not cook twice. · <span dir="ltr">{time(n.at)}</span></p>
        </>
      ) : (
        <>
          <p className="kt-alert">ORDER CHANGED<span dir="rtl">تم تعديل الطلب</span></p>
          <p className="kt-table">{n.table}</p>
          <p className="kt-meta"><span dir="ltr">{time(n.at)}</span></p>
          <ul className="kt-lines">
            {n.removed.map((l, i) => <li key={`r${i}`} className="kt-del"><b className="kt-q">−{l.qty}</b><span>CANCEL: {l.name}{l.nameAr && <span className="kt-ar" dir="rtl">{l.nameAr}</span>}</span></li>)}
            {n.changed.map((l, i) => <li key={`c${i}`}><b className="kt-q">{l.from}→{l.to}</b><span>{l.name}{l.nameAr && <span className="kt-ar" dir="rtl">{l.nameAr}</span>}</span></li>)}
          </ul>
        </>
      )}
      <PrintNow auto={q.print === "1"} />
    </main>
  );
}
