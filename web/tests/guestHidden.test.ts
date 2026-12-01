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

import { brandVoiceFor } from "../src/lib/brand";

describe("the voice assistant kept to some tables", () => {
  const A = "agent_3501abcdefghij";
  it("shows everywhere when no table list is set, and nowhere without an agent", () => {
    expect(brandVoiceFor("7", { BRAND_VOICE_AGENT: A })?.agentId).toBe(A);
    expect(brandVoiceFor(null, { BRAND_VOICE_AGENT: A })?.agentId).toBe(A);
    expect(brandVoiceFor("1", { BRAND_VOICE_AGENT: "off", BRAND_VOICE_TABLES: "1" })).toBeNull();
  });
  it("shows only on the listed tables, and not on pages that belong to no table", () => {
    const env = { BRAND_VOICE_AGENT: A, BRAND_VOICE_TABLES: " 1 , o-3 " };
    expect(brandVoiceFor("1", env)?.agentId).toBe(A);
    expect(brandVoiceFor("O-3", env)?.agentId).toBe(A);
    expect(brandVoiceFor("2", env)).toBeNull();
    expect(brandVoiceFor("11", env)).toBeNull();
    expect(brandVoiceFor(null, env)).toBeNull();
    expect(brandVoiceFor(undefined, env)).toBeNull();
  });
});
