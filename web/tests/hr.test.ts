import { describe, expect, it } from "vitest";
import { EmployeeInput, RecordInput, hoursOf, parseDoc, summaryOf, type HrRecord } from "../src/lib/hr";

const rec = (x: Partial<HrRecord>): HrRecord => ({ id: "r", employeeId: "e", kind: "attendance", sub: null, day: "2026-12-10", dayTo: null, timeIn: null, timeOut: null, amountFils: null, title: null, detail: null, hasFile: false, source: "manual", at: "", ...x });

describe("HR files", () => {
  it("sums attendance, leave, warnings and wages, and flags a contract about to end", () => {
    const s = summaryOf({ contractEnd: "2027-01-10", wageFils: 300000 }, [
      rec({ sub: "present", timeIn: "08:00", timeOut: "16:30" }),
      rec({ sub: "late", day: "2026-12-11", timeIn: "18:00", timeOut: "02:00" }),
      rec({ sub: "absent", day: "2026-12-12" }),
      rec({ kind: "leave", sub: "sick", day: "2026-12-14", dayTo: "2026-12-16" }),
      rec({ kind: "warning", sub: "written" }),
      rec({ kind: "wage", sub: "salary", amountFils: 300000 }), rec({ kind: "wage", sub: "deduction", amountFils: 20000 }),
      rec({ kind: "wage", sub: "salary", amountFils: 300000, day: "2025-12-01" }),
      rec({ kind: "document", day: "2025-01-01" }),
    ], "2026-01-01", "2026-12-22");
    expect(s).toMatchObject({ daysPresent: 2, daysAbsent: 1, daysLate: 1, hours: 16.5, leaveDays: 3, sickDays: 3, warnings: 1, paidFils: 280000, documents: 1, contractDaysLeft: 19, contractEndingSoon: true });
    expect(hoursOf({ timeIn: "09:00", timeOut: null })).toBe(0);
  });

  it("checks what is typed in: a CPR has 9 digits, the type must fit the record, a document is a real PDF or picture", () => {
    expect(EmployeeInput.safeParse({ name: "Majda", cpr: "12345", department: "waiter", status: "active" }).success).toBe(false);
    expect(EmployeeInput.safeParse({ name: "Majda", cpr: "900112345", department: "waiter", status: "active", hireSource: " " }).data).toMatchObject({ hireSource: null });
    const id = "6f1c2a52-0f5e-4b7e-9a39-0c3a6c0d2a11";
    expect(RecordInput.safeParse({ employeeId: id, kind: "leave", sub: "written", day: "2026-12-01" }).success).toBe(false);
    expect(RecordInput.safeParse({ employeeId: id, kind: "leave", sub: "annual", day: "2026-12-05", dayTo: "2026-12-01" }).success).toBe(false);
    const pdf = `data:application/pdf;base64,${Buffer.from("%PDF-1.7 test").toString("base64")}`;
    expect(parseDoc(pdf)?.ext).toBe("pdf");
    expect(parseDoc(`data:application/pdf;base64,${Buffer.from("<html>not a pdf</html>").toString("base64")}`)).toBeNull();
  });
});
