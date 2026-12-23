// Every ticket is written to disk before it is sent and taken off once the printer has it, so a crash or a printer that
// is off (or out of cable) never loses one. Waiting tickets are tried again until the printer answers, each printer in
// its own order. A ticket older than KEEP_MS is dropped: that food is long gone.
// A printer that hangs up on a ticket may have printed it or not. The ticket comes again as a COPY, each time after
// twice the wait (a printer that always hangs up must not print it all evening), and the ones behind it go on meanwhile.
import { readFileSync } from "node:fs";
import { copyTicket } from "./escpos.mjs";
import { saveFile } from "./save.mjs";

export const KEEP_MS = 3 * 60 * 60_000;
const AGAIN_MS = 5000;

export class Paper {
  /** `send(printer, bytes)` answers true when the printer took it, "broke" when it hung up on it, false when it was not reached. */
  constructor(file, send, log = () => {}) {
    this.file = file; this.send = send; this.log = log; this.sending = new Set();
    try { this.waiting = JSON.parse(readFileSync(file, "utf8")); } catch { this.waiting = []; }
  }
  // A full disk must not stop the paper: the ticket is still in memory and still goes to the printer.
  save() { try { saveFile(this.file, JSON.stringify(this.waiting)); } catch (e) { this.log("Could not save the waiting tickets:", e.message); } }

  /** Saves the ticket (before the first await), then prints it behind any older one. True when it is on paper. */
  async print(printer, bytes, now = Date.now()) {
    const w = { printer, b64: Buffer.from(bytes).toString("base64"), at: now };
    this.waiting.push(w);
    this.save();
    await this.drain(printer.name, now);
    const kept = this.waiting.includes(w);
    if (kept && !this.sending.has(printer.name)) this.log(`Ticket kept for "${printer.name}". It prints when the printer answers.`);
    return !kept;
  }

  /** One printer's tickets, oldest first and one at a time; stops when the printer cannot be reached. */
  async drain(name, now) {
    if (this.sending.has(name)) return; // the pass already running also takes what was just added
    this.sending.add(name);
    try {
      const old = (x) => now - x.at > KEEP_MS;
      for (let w; (w = this.waiting.find((x) => x.printer.name === name && (old(x) || !(x.next > now)))); ) {
        if (old(w)) this.log(`Dropped an old ticket for "${name}".`);
        else {
          const bytes = Buffer.from(w.b64, "base64");
          const took = await this.send(w.printer, w.broke ? copyTicket(bytes, w.printer.role === "receipt") : bytes);
          if (!took) return;
          if (took === "broke") {
            w.broke = (w.broke ?? 0) + 1;
            w.next = now + AGAIN_MS * 2 ** (w.broke - 1);
            this.save();
            continue;
          }
          for (const x of this.waiting) if (x.printer.name === name) delete x.next; // it prints again: no more waiting
        }
        this.waiting = this.waiting.filter((x) => x !== w);
        this.save();
      }
    } catch (e) {
      this.log(`Printer "${name}" failed:`, e.message);
    } finally { this.sending.delete(name); }
  }

  /** One pass over what waits, every printer at once. */
  async retry(now = Date.now()) {
    await Promise.all([...new Set(this.waiting.map((w) => w.printer.name))].map((name) => this.drain(name, now)));
  }
}
