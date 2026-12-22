import { describe, expect, it } from "vitest";
import { hrAllowed, roleAllowed } from "@/lib/roles";

describe("the HR login", () => {
  it("opens the HR dashboard and nothing on the owner screens", () => {
    expect((["owner", "hr", "manager", "staff", "developer"] as const).map(hrAllowed)).toEqual([true, true, false, false, false]);
    expect([roleAllowed("hr", false), roleAllowed("hr", true)]).toEqual([false, false]);
  });
});
