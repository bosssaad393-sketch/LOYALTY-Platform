import { describe, expect, it } from "vitest";
import { DEFAULT_DIAL, DIAL_CODES, fullMobile } from "../src/lib/dialCodes";

describe("join form country code", () => {
  it("starts on Bahrain and lists the Gulf first", () => {
    expect(DEFAULT_DIAL.code).toBe("+973");
    expect(DIAL_CODES.slice(0, 6).map((c) => c.code)).toEqual(["+973", "+966", "+971", "+965", "+974", "+968"]);
    expect(new Set(DIAL_CODES.map((c) => c.iso)).size).toBe(DIAL_CODES.length);
  });
  it("joins the code and the number into one international number", () => {
    expect(fullMobile("+973", "3300 1234")).toBe("+97333001234");
    expect(fullMobile("+966", "501234567")).toBe("+966501234567");
    expect(fullMobile("+971", "50 123 4567")).toBe("+971501234567");
  });
  it("drops the leading 0 used inside the country", () => {
    expect(fullMobile("+966", "0501234567")).toBe("+966501234567");
    expect(fullMobile("+44", "07700 900123")).toBe("+447700900123");
  });
  it("keeps a number typed with its own + or 00, whatever country is chosen", () => {
    expect(fullMobile("+973", "+966 50 123 4567")).toBe("+966501234567");
    expect(fullMobile("+973", "00966501234567")).toBe("+966501234567");
  });
  it("does not double a code typed again in the number", () => {
    expect(fullMobile("+973", "97333001234")).toBe("+97333001234");
    expect(fullMobile("+966", "966501234567")).toBe("+966501234567");
    expect(fullMobile("+20", "201001234567")).toBe("+201001234567");
  });
  it("keeps a real number that happens to start with the code's digits", () => {
    expect(fullMobile("+91", "9123456789")).toBe("+919123456789");
  });
  it("reads Arabic digits", () => {
    expect(fullMobile("+973", "٣٣٠٠١٢٣٤")).toBe("+97333001234");
  });
  it("needs a country code", () => {
    expect(fullMobile("", "33001234")).toBeNull();
    expect(fullMobile("abc", "33001234")).toBeNull();
  });
  it("refuses a number of the wrong length for the country", () => {
    expect(fullMobile("+973", "330012")).toBeNull();
    expect(fullMobile("+973", "330012345")).toBeNull();
    expect(fullMobile("+966", "5012345")).toBeNull();
  });
  it("refuses letters and empty input", () => {
    expect(fullMobile("+973", "")).toBeNull();
    expect(fullMobile("+973", "call me")).toBeNull();
    expect(fullMobile("+973", "+12")).toBeNull();
  });
});
