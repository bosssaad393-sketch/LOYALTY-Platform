import { boardJson } from "@/lib/boardWire";
import { z } from "zod";
import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { readBoard } from "@/lib/table/db";
import { addAdjustment, featureOn } from "@/lib/till/store";
import { managerApproval } from "@/lib/till/manager";

const Reason = z.string().trim().min(3).max(200);
const Pin = z.string().regex(/^\d{4,8}$/).optional();
const Input = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("discount"), tabId: z.uuid(), amountFils: z.number().int().min(1).max(10_000_000).optional(), percentBp: z.number().int().min(1).max(10000).optional(), reason: Reason, pin: Pin })
    .refine((d) => (d.amountFils == null) !== (d.percentBp == null), "An amount or a percent."),
  z.object({ kind: z.literal("void"), tabId: z.uuid(), itemName: z.string().min(1).max(120), priceFils: z.number().int().min(0).max(10_000_000), qty: z.number().int().min(1).max(99), reason: Reason, pin: Pin }),
]);

/** A discount or a voided dish on an open bill. Needs a manager or owner (signed in, or their PIN typed now); written to the log. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = Input.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the discount or the dish, and give a reason (at least 3 letters).");
    if (!(await featureOn(staff.venueId, parsed.data.kind === "void" ? "voids" : "discounts"))) return fail("This is switched off for the venue.", 403);
    const ok = await managerApproval(staff, parsed.data.pin, request);
    if (!ok.ok) return fail(ok.error, ok.status);
    const { tabId, pin: _pin, ...a } = parsed.data;
    void _pin;
    const r = await addAdjustment(staff.venueId, tabId, a, staff.id, ok.approverId);
    if (r === "not_found") return fail("Bill not found or already closed.", 404);
    if (r === "not_ready") return fail("Discounts and voids need the till update on the database first (migration 0048).", 409);
    if (r === "too_many") return fail("That dish is not on the bill that many times.", 409);
    return boardJson(request, await readBoard(staff.venueId));
  });
}
