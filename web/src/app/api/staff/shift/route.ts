import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { closedBills, featureOn, cashMove, closeShift, lastShifts, openBillTables, openShift, openShiftOf, shiftById, shiftReport, tillReady } from "@/lib/till/store";
import { managerApproval } from "@/lib/till/manager";

/** The cashier's shift: the open shift's X report, or a past shift's Z report (?id=), and the last shifts. */
export async function GET(request: Request) {
  return withBoard(async (staff) => {
    // Bills closed in the last 24 hours, to reprint a receipt (INVO's "Settled orders"). Works without 0048 too.
    const settled = await closedBills(staff.venueId, new Date(Date.now() - 24 * 3600_000).toISOString());
    if (!(await tillReady(staff.venueId))) return Response.json({ ready: false, open: null, report: null, past: [], settled });
    const id = new URL(request.url).searchParams.get("id");
    const shift = id && /^[0-9a-f-]{36}$/i.test(id) ? await shiftById(staff.venueId, id) : await openShiftOf(staff.venueId);
    const past = await lastShifts(staff.venueId, 14);
    return Response.json({
      ready: true,
      open: (await openShiftOf(staff.venueId))?.id ?? null,
      report: shift ? await shiftReport(staff.venueId, shift) : null,
      past: past.map((s) => ({ id: s.id, zNo: s.z_no, openedAt: s.opened_at, closedAt: s.closed_at })),
      settled,
      openBills: await openBillTables(staff.venueId),
    });
  });
}

const Fils = z.number().int().min(0).max(100_000_000);
const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open"), floatFils: Fils }),
  z.object({ action: z.literal("cash"), kind: z.enum(["in", "out"]), amountFils: Fils.min(1), reason: z.string().trim().min(3).max(200) }),
  z.object({ action: z.literal("close"), countedCashFils: Fils, note: z.string().trim().max(300).optional(), pin: z.string().regex(/^\d{4,8}$/).optional() }),
]);

/** Open the shift with the float, put cash in or take it out, or close it with the counted cash (Z report; needs a manager). */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the amounts (and give a reason for cash in or out).");
    const d = parsed.data;
    if (!(await featureOn(staff.venueId, "shifts"))) return fail("Shifts are switched off for the venue.", 403);
    if (d.action === "open") {
      const r = await openShift(staff.venueId, staff.id, d.floatFils);
      if (!r.ok) return r.reason === "open" ? fail("A shift is already open.", 409) : fail("Shifts need the till update on the database first (migration 0048).", 409);
      return Response.json({ ok: true, report: await shiftReport(staff.venueId, r.shift) });
    }
    if (d.action === "cash") {
      if ((await cashMove(staff.venueId, staff.id, d.kind, d.amountFils, d.reason)) === "no_shift") return fail("Open the shift first.", 409);
      const s = await openShiftOf(staff.venueId);
      return Response.json({ ok: true, report: s ? await shiftReport(staff.venueId, s) : null });
    }
    const ok = await managerApproval(staff, d.pin, request);
    if (!ok.ok) return fail(ok.error, ok.status);
    const r = await closeShift(staff.venueId, ok.approverId, d.countedCashFils, d.note || null);
    if (!r.ok && r.reason === "open_bills") return Response.json({ error: "Close every open bill before closing the shift.", openBills: r.tables }, { status: 409 });
    if (!r.ok) return fail("No shift is open.", 409);
    return Response.json({ ok: true, report: r.report });
  });
}
