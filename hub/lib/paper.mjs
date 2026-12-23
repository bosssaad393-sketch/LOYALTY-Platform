// Tickets a printer did not take (switched off, no paper, cable out). They are kept, on disk too, and tried again until
// the printer answers, so a kitchen never misses a round. A ticket older than KEEP_MS is dropped: that food is long gone.
import { readFileSync, writeFileSync } from "node:fs";

export const KEEP_MS = 3 * 60 * 60_000;

export class Paper {
  /** `send(printer, bytes)` answers true when the printer took it. */
  constructor(file, send, log = () => {}) {
    this.file = file; this.send = send; this.log = log; this.busy = false;
    try { this.waiting = JSON.parse(readFileSync(file, "utf8")); } catch { this.waiting = []; }
  }
  save() { writeFileSync(this.file, JSON.stringify(this.waiting)); }

  /** Prints now. When older tickets already wait for this printer it joins the end, so rounds come out in order. */
  async print(printer, bytes, now = Date.now()) {
    const behind = this.waiting.some((w) => w.printer.name === printer.name);
    if (!behind && (await this.send(printer, bytes))) return true;
    this.waiting.push({ printer, b64: Buffer.from(bytes).toString("base64"), at: now });
    this.save();
    this.log(`Ticket kept for "${printer.name}". It prints when the printer answers.`);
    return false;
  }

  /** One pass over what waits. A printer that fails is skipped for the rest of the pass, so its order is kept. */
  async retry(now = Date.now()) {
    if (this.busy || !this.waiting.length) return;
    this.busy = true;
    try {
      const off = new Set();
      for (const w of [...this.waiting]) {
        if (off.has(w.printer.name)) continue;
        const old = now - w.at > KEEP_MS;
        if (old) this.log(`Dropped an old ticket for "${w.printer.name}".`);
        else if (!(await this.send(w.printer, Buffer.from(w.b64, "base64")))) { off.add(w.printer.name); continue; }
        this.waiting = this.waiting.filter((x) => x !== w);
        this.save();
      }
    } finally { this.busy = false; }
  }
}
