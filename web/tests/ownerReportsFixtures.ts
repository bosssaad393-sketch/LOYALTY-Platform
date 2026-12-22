export * from "../src/lib/ownerReports";
import type { RBill, RLine, RShift, RStaff } from "../src/lib/ownerReports";

const bill = (id: string, closedAt: string, shiftId: string | null, closedBy: string | null, totalFils: number): RBill => ({ id, closedAt, shiftId, closedBy, method: "cash", covers: null, subtotalFils: totalFils, discountFils: 0, voidFils: 0, vatFils: 0, totalFils });

export function rangeFix() {
  const staff: RStaff[] = [{ id: "a", name: "Ali", role: "manager", active: true }, { id: "s", name: "Sara", role: "staff", active: true }];
  const shifts: RShift[] = [
    { id: "z1", zNo: 1, openedAt: "2026-12-22T05:00:00Z", closedAt: "2026-12-22T12:00:00Z", openedBy: "a", closedBy: "a", floatFils: 0, countedCashFils: 3000 },
    { id: "z2", zNo: 2, openedAt: "2026-12-22T12:30:00Z", closedAt: null, openedBy: "s", closedBy: null, floatFils: 0, countedCashFils: null },
  ];
  const bills: RBill[] = [bill("t1", "2026-12-22T08:00:00Z", "z1", "a", 3000), bill("t2", "2026-12-22T09:00:00Z", null, "s", 4000), bill("t3", "2026-12-22T19:30:00Z", null, null, 2000), bill("t4", "2026-12-21T09:00:00Z", null, "a", 1000)];
  const lines: RLine[] = [
    { tabId: "t1", orderId: "o1", createdBy: "a", servedBy: "s", name: "Karak", nameAr: null, qty: 2, fils: 2000, section: "Drinks", sectionAr: "مشروبات" },
    { tabId: "t1", orderId: "o2", createdBy: null, servedBy: "s", name: "Eggs", nameAr: null, qty: 1, fils: 1000, section: "Food", sectionAr: null },
  ];
  return { bills, lines, shifts, staff };
}
export type { RBill, RLine, RShift };
