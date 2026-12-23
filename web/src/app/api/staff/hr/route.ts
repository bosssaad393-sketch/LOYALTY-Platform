import { z } from "zod";
import { hoursOf, leaveBalance } from "@/lib/hr";
import { addRecord, checkInOut, employeeOfLogin, recordsOf } from "@/lib/hrDb";
import { fail, withStaff } from "@/lib/staffApi";

const today = () => new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
const NO_FILE = "HR has not linked your login to an employee file yet.";

/** My HR: the signed-in person's own attendance today, leave balance and leave requests. Nothing about anyone else, no wage. */
export async function GET() {
  return withStaff(async (staff) => {
    const e = await employeeOfLogin(staff.venueId, staff.id);
    if (!e) return Response.json({ linked: false }, { headers: { "cache-control": "no-store" } });
    const records = await recordsOf(staff.venueId, { employeeId: e.id });
    const day = today();
    const att = records.filter((r) => r.kind === "attendance" && r.day === day && r.timeIn);
    return Response.json({
      linked: true, name: e.name, empNo: e.empNo, shift: e.shiftStart && e.shiftEnd ? `${e.shiftStart}–${e.shiftEnd}` : null,
      in: att.some((r) => !r.timeOut), firstIn: att.map((r) => r.timeIn!).sort()[0] ?? null, hours: Math.round(att.reduce((n, r) => n + hoursOf(r), 0) * 100) / 100,
      leave: leaveBalance(e, records, day),
      requests: records.filter((r) => r.kind === "leave").slice(0, 10).map((r) => ({ id: r.id, sub: r.sub, day: r.day, dayTo: r.dayTo, status: r.status })),
    }, { headers: { "cache-control": "no-store" } });
  });
}

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("clock") }),
  z.object({ action: z.literal("leave"), sub: z.enum(["annual", "sick", "unpaid", "emergency"]), day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), dayTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), detail: z.string().trim().max(300).optional() }),
]);

/** Checks myself in or out, or sends a leave request that waits for HR. */
export async function POST(request: Request) {
  return withStaff(async (staff) => {
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the details.");
    const e = await employeeOfLogin(staff.venueId, staff.id);
    if (!e) return fail(NO_FILE, 409);
    if (parsed.data.action === "clock") return Response.json({ ok: true, now: await checkInOut(staff.venueId, staff.id, e.id) });
    const { sub, day, dayTo, detail } = parsed.data;
    if (dayTo < day || day < today()) return fail("Check the dates.");
    await addRecord(staff.venueId, staff.id, { employeeId: e.id, kind: "leave", sub, day, dayTo, detail: detail || null }, "pending");
    return Response.json({ ok: true });
  });
}
