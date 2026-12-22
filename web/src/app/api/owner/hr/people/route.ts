import { EmployeeInput } from "@/lib/hr";
import { listEmployees, recordsOf, saveEmployee } from "@/lib/hrDb";
import { withOwner } from "@/lib/ownerApi";
import { fail } from "@/lib/staffApi";

const NOT_READY = "HR files are not switched on for this venue yet.";

/** HR: every employee file, with this year's records so the screen can sum them. Owner only. */
export async function GET() {
  return withOwner(async (staff) => {
    const list = await listEmployees(staff.venueId);
    if (!list) return fail(NOT_READY, 503);
    const year = `${new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 4)}-01-01`;
    return Response.json({ ...list, records: await recordsOf(staff.venueId, { from: year }) }, { headers: { "cache-control": "no-store" } });
  }, true);
}

/** Adds an employee file, or changes one (with id). */
export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = EmployeeInput.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the details. A CPR number has 9 digits.");
    const r = await saveEmployee(staff.venueId, parsed.data);
    if (r === "not_ready") return fail(NOT_READY, 503);
    if (r === "duplicate_cpr") return fail("Another employee already has this CPR number.", 409);
    if (r === "not_found") return fail("Employee not found.", 404);
    return Response.json({ ok: true });
  }, true);
}
