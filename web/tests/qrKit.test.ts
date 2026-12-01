import { describe, expect, it } from "vitest";
import jsQR from "jsqr";
import QRCode from "qrcode";
import { QR_QUIET, qrPath } from "../src/lib/qr";
import { KIT_LOOKS, KIT_PLATE_MM, codeWidthMm, counterCard, isLocalBase, kitBase, kitCards, kitInk, kitLook, kitSize, labelFit, qrShape, sheets, shortHost } from "../src/lib/table/qrKit";

// The printable QR kit: which address goes into the codes, which cards are printed, and that a printed code reads back
// as exactly the table's link. Invented tables only.

const tables = [
  { id: "t10", label: "10", token: "tok-ten-aaaaaaaaaaaa" },
  { id: "t2", label: "2", token: "tok-two-aaaaaaaaaaaa" },
  { id: "tt", label: "Terrace 1", token: "tok-ter-aaaaaaaaaaaa" },
];

describe("the address in the codes", () => {
  it("uses the public address when it is set, without a trailing slash", () => {
    expect(kitBase("https://orbyn.example.test/", "other.example.test", "https")).toBe("https://orbyn.example.test");
  });
  it("falls back to the address the page was opened on, https only", () => {
    expect(kitBase(undefined, "orbyn.example.test", "https")).toBe("https://orbyn.example.test");
    expect(kitBase(undefined, "orbyn.example.test", "http")).toBeNull();
    expect(kitBase("http://not-https.example.test", "orbyn.example.test", "https")).toBe("https://orbyn.example.test");
  });
  it("never puts this computer into a code when the public address is set", () => {
    for (const host of ["localhost:3031", "127.0.0.1:3031", "[::1]:3031"]) {
      const base = kitBase("https://roshinah.example.test", host, "http")!;
      expect(base).toBe("https://roshinah.example.test");
      expect(isLocalBase(base)).toBe(false);
      for (const c of kitCards(base, "roshinah", tables)) expect(c.url.startsWith("https://roshinah.example.test/")).toBe(true);
    }
  });
  it("keeps only a plain https address from the setting", () => {
    expect(kitBase(" https://orbyn.example.test/app/ ", null, null)).toBe("https://orbyn.example.test/app");
    for (const bad of ["https://orbyn.example.test/?x=1", "https://orbyn.example.test/#top", "https://user:pw@orbyn.example.test", "https://orbyn.example.test/a b", "https://", "ftp://orbyn.example.test", "orbyn.example.test"])
      expect(kitBase(bad, null, null)).toBeNull();
  });
  it("says when the codes would point at this computer", () => {
    expect(isLocalBase("http://localhost:3031")).toBe(true);
    expect(isLocalBase("http://127.0.0.1:3031")).toBe(true);
    expect(isLocalBase("https://localhost.example.test")).toBe(false);
    expect(isLocalBase("https://orbyn.example.test")).toBe(false);
  });
  it("allows this computer for design work, and refuses a forged host", () => {
    expect(kitBase(undefined, "localhost:3030", "http")).toBe("http://localhost:3030");
    expect(kitBase(undefined, "evil.example/path", "https")).toBeNull();
    expect(kitBase(undefined, "localhost.evil.example", "http")).toBeNull();
    expect(kitBase(undefined, null, "https")).toBeNull();
  });
});

describe("the cards", () => {
  it("prints every table in name order, then the counter card for the rewards sign-up", () => {
    const cards = kitCards("https://o.test", "orbyn", tables);
    expect(cards.map((c) => (c.kind === "table" ? c.label : "join"))).toEqual(["2", "10", "Terrace 1", "join"]);
    expect(cards[0].url).toBe("https://o.test/t/tok-two-aaaaaaaaaaaa");
    expect(cards.at(-1)!.url).toBe("https://o.test/counter/orbyn");
  });
  it("prints one table on its own, without the counter card", () => {
    const cards = kitCards("https://o.test", "orbyn", tables, "t10");
    expect(cards).toEqual([{ kind: "table", id: "t10", label: "10", url: "https://o.test/t/tok-ten-aaaaaaaaaaaa" }]);
    expect(kitCards("https://o.test", "orbyn", tables, "gone")).toEqual([]);
  });
  it("puts four cards on a sheet", () => {
    expect(sheets([1, 2, 3, 4, 5, 6, 7, 8, 9]).map((s) => s.length)).toEqual([4, 4, 1]);
    expect(sheets([])).toEqual([]);
  });
  it("has three looks, ivory unless one of them is asked for by name", () => {
    expect(KIT_LOOKS).toEqual(["niche", "ivory", "palm"]);
    for (const l of KIT_LOOKS) expect(kitLook(l)).toBe(l);
    // The two looks the kit had before, and anything else a link may carry.
    for (const other of ["dark", "light", "anything", "NICHE", " palm", "", undefined, null, 3, ["niche"], { look: "palm" }]) expect(kitLook(other)).toBe("ivory");
  });
  it("prints four A6 cards on a sheet unless the large till card is asked for", () => {
    expect(kitSize("a5")).toBe("a5");
    for (const other of ["a6", "A5", "a4", undefined, ["a5"]]) expect(kitSize(other)).toBe("a6");
    expect(counterCard("https://o.test", "orbyn")).toEqual({ kind: "join", id: "join", url: "https://o.test/counter/orbyn" });
    expect(counterCard("https://o.test", "orbyn")).toEqual(kitCards("https://o.test", "orbyn", tables).at(-1));
  });
  it("writes a token or a venue with odd characters safely into the link", () => {
    const odd = [{ id: "x", label: "X", token: "a b/c?d#e&f=g%h+i\u00e9" }];
    const [table, till] = kitCards("https://o.test", "caf\u00e9 & bar", odd);
    expect(table.url).toBe("https://o.test/t/a%20b%2Fc%3Fd%23e%26f%3Dg%25h%2Bi%C3%A9");
    const u = new URL(table.url);
    expect(u.search).toBe("");
    expect(u.hash).toBe("");
    expect(u.pathname.split("/")).toHaveLength(3);
    expect(decodeURIComponent(u.pathname.split("/")[2])).toBe(odd[0].token);
    expect(till.url).toBe("https://o.test/counter/caf%C3%A9%20%26%20bar");
  });
  it("sets a table's name smaller the longer it is", () => {
    expect(["7", "12", "VIP", "A-12", "Terrace 12", "Garden terrace 12", "The long private dining room upstairs"].map(labelFit)).toEqual(["xl", "xl", "l", "l", "m", "s", "xs"]);
    expect(labelFit("  7  ")).toBe("xl");
    expect(labelFit("\u0637\u0627\u0648\u0644\u0629 \u0661")).toBe("m");
  });
  it("inks the code in the venue's colour only when that colour is dark", () => {
    expect(kitInk("#013220")).toBe("#013220");
    expect(kitInk("#04191D")).toBe("#04191d");
    for (const light of ["#faf8f3", "#c9a96e", "#14f1e9", "#808080", "green", "", undefined]) expect(kitInk(light)).toBe("#101415");
  });
  it("shows the address people would recognise under the code", () => {
    expect(shortHost("https://loyalty-platform-steel.vercel.app")).toBe("loyalty-platform-steel.vercel.app");
  });
});

/** Draws the kit's path onto a pixel grid with the quiet zone the page leaves, and reads it like a phone camera would. */
function scan(size: number, d: string, ink: [number, number, number] = [0, 0, 0], paper: [number, number, number] = [255, 255, 255], scale = 6): string | undefined {
  const side = (size + QR_QUIET * 2) * scale;
  const px = new Uint8ClampedArray(side * side * 4);
  for (let i = 0; i < px.length; i += 4) { px[i] = paper[0]; px[i + 1] = paper[1]; px[i + 2] = paper[2]; px[i + 3] = 255; }
  for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
    const [x0, y, w] = [Number(m[1]), Number(m[2]), Number(m[3])];
    for (let x = x0; x < x0 + w; x++)
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++) {
          const i = (((y + QR_QUIET) * scale + dy) * side + (x + QR_QUIET) * scale + dx) * 4;
          px[i] = ink[0]; px[i + 1] = ink[1]; px[i + 2] = ink[2];
        }
  }
  // dontInvert: the kit never prints a light-on-dark code, so the reader is not asked to try one.
  return jsQR(px, side, side, { inversionAttempts: "dontInvert" })?.data;
}

/** The dark modules a path covers, as a size x size grid of 0 and 1. */
function covered(size: number, d: string): number[] {
  const grid = new Array<number>(size * size).fill(0);
  for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)) {
    const [x0, y, w, back] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
    expect(back).toBe(w);
    for (let x = x0; x < x0 + w; x++) grid[y * size + x]++;
  }
  return grid;
}

describe("the printed code", () => {
  const base = "https://roshinah.example.test";
  const [table, , , till] = kitCards(base, "roshinah", tables);
  const odd = kitCards(base, "roshinah", [{ id: "x", label: "X", token: "a b/c?d#e&f=g%h+i\u00e9" }])[0];

  it("reads back as exactly the link, for a table card and for the till card", () => {
    expect(table.url).toBe("https://roshinah.example.test/t/tok-two-aaaaaaaaaaaa");
    expect(till.url).toBe("https://roshinah.example.test/counter/roshinah");
    for (const url of [table.url, till.url, odd.url]) {
      const { size, d } = qrShape(url);
      expect(scan(size, d)).toBe(url);
    }
  });
  it("still reads in the kit's own colours: the venue's dark green on the ivory plate", () => {
    for (const url of [table.url, till.url]) {
      const { size, d } = qrShape(url);
      expect(scan(size, d, [1, 50, 32], [250, 248, 243])).toBe(url);
      expect(scan(size, d, [16, 20, 21], [250, 248, 243], 3)).toBe(url);
    }
  });
  it("is the same every time, at error level Q, and covers exactly the dark modules", () => {
    for (const url of [table.url, till.url, odd.url]) {
      const { modules } = QRCode.create(url, { errorCorrectionLevel: "Q" });
      const shape = qrShape(url);
      expect(qrShape(url)).toEqual(shape);
      expect(shape.size).toBe(modules.size);
      expect(shape.d).toBe(qrPath(modules.size, modules.data));
      expect(covered(shape.size, shape.d)).toEqual(Array.from(modules.data, (v) => (v ? 1 : 0)));
    }
  });
  it("leaves the standard's four modules of quiet zone", () => {
    expect(QR_QUIET).toBe(4);
  });
  it("is at least 40 mm wide on the A6 card, and its modules are not too fine to print", () => {
    const longest = `${base}/t/${"x".repeat(64)}`;
    for (const url of [table.url, till.url, odd.url, "https://orbyn.co/counter/kaya", longest]) {
      const { size } = qrShape(url);
      const width = codeWidthMm(size);
      expect(width).toBeGreaterThanOrEqual(40);
      expect(width).toBeLessThan(KIT_PLATE_MM);
      expect(width / size).toBeGreaterThanOrEqual(0.6);
    }
    expect(codeWidthMm(33, 52)).toBeCloseTo((52 * 33) / 41, 6);
  });
});
