import { z } from "zod";
import { db } from "@/lib/supabase";
import { fail } from "@/lib/staffApi";
import { withOwner } from "@/lib/ownerApi";
import { generatePin, pinProblem, setPin } from "@/lib/pin";
import { waitingIds } from "@/lib/teamInvite";
import { listBranches } from "@/lib/branchesDb";
import { HOME_SCREENS, setStaffHome, staffHomes } from "@/lib/staffHome";

export async function GET() {
  return withOwner(async (staff) => {
    const { data, error } = await db().from("staff_users").select("id, name, role, active, pin_lookup, branch_id").eq("venue_id", staff.venueId).neq("role", "developer").order("created_at");
    if (error) throw error;
    const [waiting, homes] = await Promise.all([waitingIds(staff.venueId), staffHomes(staff.venueId)]);
    const team = (data ?? []).map((s) => ({ home: homes.get(s.id as string) ?? null, id: s.id, name: s.name, role: s.role, active: s.active, hasPin: !!s.pin_lookup, branchId: (s as { branch_id?: string | null }).branch_id ?? null, me: s.id === staff.id, waiting: waiting.has(s.id as string) }));
    return Response.json({ team });
  }, true);
}

const Invite = z.object({ name: z.string().trim().min(1).max(60), role: z.enum(["staff", "manager", "hr"]), pin: z.string().max(8).optional(), branchId: z.uuid().nullable().optional(), home: z.enum(HOME_SCREENS).nullable().optional() });

/** Adds a team member and returns a one-time PIN to hand over in person. No email or password. */
export async function POST(request: Request) {
  return withOwner(async (staff) => {
    const parsed = Invite.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Enter a name and a role.");
    const { name, role } = parsed.data;
    const chosen = parsed.data.pin?.trim();
    if (chosen) {
      const problem = pinProblem(chosen, role);
      if (problem) return fail(problem);
    }
    // The branch this person works at (0022). It must be one of this venue's own places.
    const branchId = parsed.data.branchId ?? null;
    if (branchId && !(await listBranches(staff.venueId, { includeInactive: true })).some((b) => b.id === branchId)) return fail("That branch is not one of yours.");
    const { data, error } = await db().from("staff_users").insert({ venue_id: staff.venueId, name, role, active: true, ...(branchId ? { branch_id: branchId } : {}) }).select("id").single();
    if (error || !data) throw error ?? new Error("insert failed");
    let pin = "";
    if (chosen) {
      if ((await setPin(staff.venueId, data.id as string, chosen, staff.id)) !== true) {
        await db().from("staff_users").delete().eq("id", data.id as string).eq("venue_id", staff.venueId);
        return fail("That PIN is already in use. Choose another.", 409);
      }
      pin = chosen;
    }
    for (let i = 0; i < 5 && !pin; i++) {
      pin = generatePin(role);
      if ((await setPin(staff.venueId, data.id as string, pin, staff.id)) === true) break;
      pin = "";
    }
    if (!pin) throw new Error("could not make a free PIN");
    // The screen this PIN opens (0061). Before 0061 the member is still added, without one.
    if (parsed.data.home) await setStaffHome(staff.venueId, data.id as string, parsed.data.home).catch(() => "not_ready");
    await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: "staff_added", detail: { name, role } });
    return Response.json({ name, role, pin }, { headers: { "cache-control": "no-store" } });
  }, true);
}

const Toggle = z.object({ id: z.uuid(), active: z.boolean() });
const Move = z.object({ id: z.uuid(), branchId: z.uuid().nullable() });
const Home = z.object({ id: z.uuid(), home: z.enum(HOME_SCREENS).nullable() });

export async function PATCH(request: Request) {
  return withOwner(async (staff) => {
    const body = await request.json().catch(() => null);
    // { id, home }: the screen this person's PIN opens (0061), null = the device decides.
    const home = Home.safeParse(body);
    if (home.success && "home" in (body as object)) {
      const r = await setStaffHome(staff.venueId, home.data.id, home.data.home);
      if (r === "not_ready") return fail("This needs a database update first.", 409);
      if (r === "not_found") return fail("Team member not found.", 404);
      await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: "staff_home_changed", detail: { staff: home.data.id, home: home.data.home } });
      return Response.json({ ok: true });
    }
    // { id, branchId }: put a team member at one branch (null = may work at every branch).
    const move = Move.safeParse(body);
    if (move.success && !("active" in (body as object))) {
      const { id, branchId } = move.data;
      if (branchId && !(await listBranches(staff.venueId, { includeInactive: true })).some((b) => b.id === branchId)) return fail("That branch is not one of yours.");
      const { data, error } = await db().from("staff_users").update({ branch_id: branchId }).eq("id", id).eq("venue_id", staff.venueId).neq("role", "developer").select("id");
      if (error) throw error;
      if (!(data ?? []).length) return fail("Team member not found.", 404);
      await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: "staff_branch_changed", detail: { staff: id, branch: branchId } });
      return Response.json({ ok: true });
    }
    const parsed = Toggle.safeParse(body);
    if (!parsed.success) return fail("Team member missing.");
    if (parsed.data.id === staff.id) return fail("You can't deactivate yourself.");
    const { error } = await db().from("staff_users").update({ active: parsed.data.active }).eq("id", parsed.data.id).eq("venue_id", staff.venueId).neq("role", "owner");
    if (error) throw error;
    await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: parsed.data.active ? "staff_activated" : "staff_deactivated", detail: { staff: parsed.data.id } });
    return Response.json({ ok: true });
  }, true);
}

const Decline = z.object({ id: z.uuid() });

/** Turns down someone waiting for approval and removes them. Only people who joined by link and were never approved. */
export async function DELETE(request: Request) {
  return withOwner(async (staff) => {
    const parsed = Decline.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Team member missing.");
    if (!(await waitingIds(staff.venueId)).has(parsed.data.id)) return fail("This person is not waiting for approval.", 404);
    const { error } = await db().from("staff_users").delete().eq("id", parsed.data.id).eq("venue_id", staff.venueId).eq("active", false);
    if (error) throw error;
    await db().from("audit_log").insert({ venue_id: staff.venueId, actor: staff.id, action: "staff_join_declined", detail: { staff: parsed.data.id } });
    return Response.json({ ok: true });
  }, true);
}
