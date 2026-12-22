"use client";

import { useCallback, useEffect, useState } from "react";
import { tx } from "@/lib/uiArabic";
import { LangToggle, UiLangProvider, useT, type UiLang } from "@/lib/uiLang";
import "../../owner/dash.css";
import "../console.css";
import "./me.css";

type Data = { linked: false } | { linked: true; name: string; empNo: number; shift: string | null; in: boolean; firstIn: string | null; hours: number; leave: { earned: number; taken: number; left: number }; requests: { id: string; sub: string | null; day: string; dayTo: string | null; status: string }[] };
const LEAVE: [string, string][] = [["annual", tx("Annual")], ["sick", tx("Sick")], ["unpaid", tx("Unpaid")], ["emergency", tx("Emergency")]];
const STATE: Record<string, string> = { pending: tx("Waiting for HR"), approved: tx("Approved"), rejected: tx("Rejected") };
const todayKey = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);

export default function Me({ lang = "en", venue }: { lang?: UiLang; venue: string }) {
  return <UiLangProvider lang={lang}><Screen venue={venue} rtl={lang === "ar"} /></UiLangProvider>;
}

function Screen({ venue, rtl }: { venue: string; rtl: boolean }) {
  const t = useT();
  const [data, setData] = useState<Data | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [today] = useState(todayKey);
  const load = useCallback(async () => {
    const res = await fetch("/api/staff/hr").catch(() => null);
    if (!res) return setMsg(t("No connection. Try again."));
    if (res.status === 401) return window.location.assign("/staff");
    setData(await res.json());
  }, [t]);
  useEffect(() => { const id = setTimeout(load, 0); return () => clearTimeout(id); }, [load]);
  async function send(body: unknown) {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/staff/hr", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setMsg(t((await res?.json().catch(() => null))?.error ?? "No connection. Try again."));
    await load();
    return true;
  }
  return (
    <main className="me" dir={rtl ? "rtl" : "ltr"}>
      <header className="me-head"><div><small>{venue}</small><h1>{t("My HR")}</h1></div><LangToggle className="ow-chip" staff /></header>
      {!data && !msg && <p className="ow-empty">{t("Loading…")}</p>}
      {msg && <p className="ow-msg bad" role="alert">{msg}</p>}
      {data && !data.linked && <p className="ow-empty">{t("HR has not linked your login to an employee file yet.")}</p>}
      {data?.linked && (
        <>
          <section className="oo-card rp-card">
            <div className="oo-card-head"><span className="oo-table">{data.name}</span><span className="oo-state" dir="ltr">#{data.empNo}</span></div>
            <p className="rp-who">{data.in ? t("Checked in at {t}", { t: data.firstIn ?? "" }) : data.firstIn ? t("Checked out") : t("Yet to check in")}{data.shift ? ` · ${t("Shift")} ${data.shift}` : ""}</p>
            <button type="button" className={`ow-btn me-clock${data.in ? " ow-ghost" : ""}`} disabled={busy} onClick={() => send({ action: "clock" })}>{data.in ? t("Check out") : t("Check in")}</button>
          </section>
          <section className="oo-card rp-card oo-calm">
            <div className="oo-card-head"><span className="oo-table">{t("Annual leave")}</span><span className="oo-state" dir="ltr">{data.leave.left}</span></div>
            <dl className="rp-sum"><div><dt>{t("Earned")}</dt><dd>{data.leave.earned}</dd></div><div><dt>{t("Taken")}</dt><dd>{data.leave.taken}</dd></div><div><dt>{t("Days left")}</dt><dd>{data.leave.left}</dd></div></dl>
            <form className="hr-form" onSubmit={async (ev) => { ev.preventDefault(); const form = ev.currentTarget; const f = new FormData(form); if (await send({ action: "leave", sub: f.get("sub"), day: f.get("day"), dayTo: f.get("dayTo"), detail: String(f.get("detail") ?? "") })) form.reset(); }}>
              <label className="ow-field"><span className="ow-lbl">{t("Type")}</span><select className="ow-in ow-select" name="sub">{LEAVE.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
              <label className="ow-field"><span className="ow-lbl">{t("From")}</span><input className="ow-in" type="date" name="day" min={today} defaultValue={today} required /></label>
              <label className="ow-field"><span className="ow-lbl">{t("To")}</span><input className="ow-in" type="date" name="dayTo" min={today} defaultValue={today} required /></label>
              <label className="ow-field"><span className="ow-lbl">{t("Note")}</span><input className="ow-in" name="detail" maxLength={300} /></label>
              <div className="ow-actions"><button className="ow-btn" type="submit" disabled={busy}>{t("Ask for leave")}</button></div>
            </form>
            {data.requests.length > 0 && <table className="rp-table"><tbody>{data.requests.map((r) => <tr key={r.id}><th dir="ltr">{r.day}{r.dayTo && r.dayTo !== r.day ? ` → ${r.dayTo}` : ""}</th><td>{t(LEAVE.find(([k]) => k === r.sub)?.[1] ?? r.sub ?? "")}</td><td>{t(STATE[r.status] ?? r.status)}</td></tr>)}</tbody></table>}
          </section>
        </>
      )}
    </main>
  );
}
