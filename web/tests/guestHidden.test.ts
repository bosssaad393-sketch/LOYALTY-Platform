import { describe, expect, it } from "vitest";
import { guestHidden } from "../src/lib/brand";

describe("guest-page rows a client switches off", () => {
  it("hides nothing unless asked", () => {
    expect(guestHidden({})).toEqual([]);
    expect(guestHidden({ BRAND_GUEST_HIDE: "" })).toEqual([]);
  });
  it("reads the list, ignoring case, spaces and names it does not know", () => {
    expect(guestHidden({ BRAND_GUEST_HIDE: " Directions , menu,WIFI" })).toEqual(["directions", "wifi"]);
  });
});
