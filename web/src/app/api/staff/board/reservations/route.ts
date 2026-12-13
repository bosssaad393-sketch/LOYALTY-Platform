import { fail } from "@/lib/staffApi";
import { withBoard } from "@/lib/boardLock";
import { featureOn } from "@/lib/till/store";
import { bahrainDay, ReserveAction } from "@/lib/table/reservations";
import { createStaffReservation, dayReservations, moveReservation, seatReservation, setReservationTable } from "@/lib/table/reservationsDb";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (request: Request) => {
  const d = new URL(request.url).searchParams.get("day") ?? "";
  return DAY.test(d) ? d : bahrainDay();
};
const answer = async (venueId: string, day: string) => Response.json({ day, reservations: await dayReservations(venueId, day) }, { headers: { "cache-control": "no-store" } });

const WHY: Record<string, [string, number]> = {
  not_found: ["Booking not found, or it already moved on.", 404],
  not_ready: ["Reservations on the till need the update on the database first (migration 0050).", 409],
  bad_time: ["Check the date and time.", 400],
  bad_table: ["Table not found.", 404],
  clash: ["That table is already booked within two hours of this time. Pick another table.", 409],
};

/** The diary for one Bahrain day (?day=YYYY-MM-DD, today by default). Any staff with the tables open. */
export async function GET(request: Request) {
  return withBoard(async (staff) => {
    if (!(await featureOn(staff.venueId, "reservations"))) return fail("Reservations are switched off for the venue.", 403);
    return answer(staff.venueId, dayOf(request));
  });
}

/** Take a booking, hold or free a table, seat the guests, confirm or decline a request, no-show, cancel. Any staff. */
export async function POST(request: Request) {
  return withBoard(async (staff) => {
    const parsed = ReserveAction.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return fail("Check the name, mobile, guests (1 to 30), date and time.");
    if (!(await featureOn(staff.venueId, "reservations"))) return fail("Reservations are switched off for the venue.", 403);
    const a = parsed.data;
    const r = a.action === "create" ? await createStaffReservation(staff, a)
      : a.action === "table" ? await setReservationTable(staff, a.id, a.tableId)
      : a.action === "seat" ? await seatReservation(staff, a.id, a.tableId)
      : await moveReservation(staff, a.id, a.action);
    if (r !== "ok") return fail(...WHY[r]);
    return answer(staff.venueId, a.action === "create" ? a.date : dayOf(request));
  });
}
