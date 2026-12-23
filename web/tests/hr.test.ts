import { describe, expect, it } from "vitest";
import { EmployeeInput, RecordInput, endOfService, expiriesOf, parseAttlog, hoursOf, labourCostOn, leaveBalance, parseDoc, payslipOf, rotaOf, summaryOf, weekOf, type Employee, type HrRecord } from "../src/lib/hr";

const rec = (x: Partial<HrRecord>): HrRecord => ({ id: "r", employeeId: "e", kind: "attendance", sub: null, day: "2026-12-10", dayTo: null, timeIn: null, timeOut: null, amountFils: null, score: null, title: null, detail: null, hasFile: false, source: "manual", status: "approved", at: "", ...x });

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
      rec({ kind: "review", score: 4 }), rec({ kind: "review", score: 5 }), rec({ kind: "onboarding", sub: "uniform" }), rec({ kind: "onboarding", sub: "till_login" }),
    ], "2026-01-01", "2026-12-22");
    expect(s).toMatchObject({ daysPresent: 2, daysAbsent: 1, daysLate: 1, hours: 16.5, leaveDays: 3, sickDays: 3, warnings: 1, paidFils: 280000, documents: 1, contractDaysLeft: 19, contractEndingSoon: true, avgScore: 4.5, onboarded: 2 });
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
  it("works out papers to renew, the rota, leave balance, a payslip, end of service and the day's staff cost", () => {
    const e = { id: "e", status: "active", hiredOn: "2022-12-22", leftOn: null, leaveDays: 30, wageFils: 300000, allowanceFils: 60000, shiftStart: "08:00", shiftEnd: "16:00", dayOff: 5, visaExpiry: "2027-01-05", passportExpiry: "2026-12-01", cprExpiry: "2028-01-01", permitExpiry: null, healthExpiry: null, contractEnd: null } as unknown as Employee;
    expect(expiriesOf(e, "2026-12-22").map((x) => [x.doc, x.daysLeft])).toEqual([["passportExpiry", -21], ["visaExpiry", 14]]);
    const records = [
      rec({ day: "2026-12-20", timeIn: "08:05", timeOut: "16:00" }), rec({ day: "2026-12-21", timeIn: "08:40", timeOut: "16:00" }),
      rec({ kind: "leave", sub: "annual", day: "2026-06-01", dayTo: "2026-06-10" }), rec({ kind: "leave", sub: "annual", day: "2026-12-28", dayTo: "2026-12-30", status: "pending" }),
      rec({ kind: "leave", sub: "unpaid", day: "2026-11-29", dayTo: "2026-12-02" }), rec({ sub: "absent", day: "2026-12-15" }),
      rec({ kind: "wage", sub: "overtime", amountFils: 20000 }), rec({ kind: "wage", sub: "advance", amountFils: 50000 }), rec({ kind: "wage", sub: "salary", amountFils: 100000 }),
    ];
    expect(weekOf("2026-12-22")[0]).toBe("2026-12-20");
    expect(rotaOf(e, records, weekOf("2026-12-22"), "2026-12-24").map((c) => c.state)).toEqual(["present", "late", "no_show", "no_show", "planned", "off", "planned"]);
    expect(leaveBalance(e, records, "2026-12-22")).toEqual({ earned: 120, taken: 10, left: 110 });
    // 2 unpaid days fall in December and 1 absent day: 3 x 10.000.
    expect(payslipOf(e, records, "2026-12")).toMatchObject({ basicFils: 300000, allowanceFils: 60000, overtimeFils: 20000, advanceFils: 50000, unpaidDays: 2, absentDays: 1, daysOffFils: 30000, paidFils: 100000, netFils: 300000 });
    // 4 years: 3 x half a month + 1 full month = 2.5 months' wage; 110 leave days x 10.000.
    expect(endOfService(e, records, "2026-12-22")).toEqual({ months: 48, indemnityFils: 750000, leaveLeft: 110, leaveFils: 1100000, totalFils: 1850000 });
    expect([labourCostOn([e], "2026-12-22"), labourCostOn([e], "2022-01-01")]).toEqual([12000, 0]);
    expect(parseAttlog("2\t2026-12-22 08:03:11\t0\t1\t0\t0\r\nrubbish\n17\t2026-12-22 16:00:59\t1\t1\n<script>\t2026-12-22 09:00:00\n")).toEqual([{ pin: 2, day: "2026-12-22", time: "08:03" }, { pin: 17, day: "2026-12-22", time: "16:00" }]);
  });
});
