import { KINDS, RecordInput, type Kind } from "@/lib/hr";
import { z } from "zod";
import { addRecord, answerLeave, recordsOf } from "@/lib/hrDb";
import { withOwner } from "@/lib/ownerApi";
import { isDay } from "@/lib/ownerReportsDb";
import { fail } from "@/lib/staffApi";

/** HR records: one employee's whole file (?employee=) or one kind across the team (?kind=&from=&to=). Owner only. */
export async function GET(request: Request) {
  return withOwner(async (staff) => {
    const q = new URL(request.url).searchParams;
    const kind = KINDS.find((k) => k === q.get("kind")) as Kind | undefined;
    const employeeId = q.get("employee") ?? undefined;
    if (employeeId && !/^[0-9a-f-]{36}$/i.test(employeeId)) return fail("Employee not found.", 404);
    return Response.json({ records: await recordsOf(staff.venueId, { employeeId, kind, from: isDay(q.get("from")) ? q.get("from")! : undefined, to: isDay(q.get("to")) ? q.get("to")! : undefined }) }, { headers: { "cache-control": "no-store" } });
  }, true);
}

/** Adds a leave, warning, wage, attendance day, document or note to an employee's file. */
export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = RecordInput.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the details.");
    const r = await addRecord(staff.venueId, staff.id, parsed.data);
    if (r === "not_found") return fail("Employee not found.", 404);
    if (r === "bad_file") return fail("Please attach a PDF, JPEG or PNG up to 3 MB.");
    return Response.json({ ok: true });
  }, true);
}

/** HR approves or rejects a leave request an employee sent. */
export async function PATCH(request: Request) {
  return withOwner(async (staff) => {
    const parsed = z.object({ id: z.uuid(), status: z.enum(["approved", "rejected"]) }).safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the details.");
    return (await answerLeave(staff.venueId, parsed.data.id, parsed.data.status)) ? Response.json({ ok: true }) : fail("This request was already answered.", 409);
  }, true);
}
