// The hub's own record of what it did while the internet was down, kept in a file on the venue PC so a restart or a
// power cut loses nothing. One JSON object per line, appended; an entry is sent to the cloud until the cloud answers it.

import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export class Journal {
  constructor(file) {
    this.file = file;
    this.entries = [];
    this.done = new Map();
    if (existsSync(file)) {
      const text = readFileSync(file, "utf8");
      // A power cut mid-write leaves a line without its end: close it, so the next step starts on a line of its own.
      if (text && !text.endsWith("\n")) appendFileSync(file, "\n");
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        try {
          const x = JSON.parse(line);
          if (x.ack) this.done.set(x.ack, x.result);
          else if (x.ref) this.entries.push(x);
        } catch { /* a half-written last line after a power cut: skipped */ }
      }
    }
  }
  add(entry) {
    if (this.entries.some((e) => e.ref === entry.ref)) return false;
    appendFileSync(this.file, JSON.stringify(entry) + "\n", { flush: true }); // an order or a payment: on the disk itself before it is answered
    this.entries.push(entry);
    return true;
  }
  /** Steps the cloud has not answered yet, oldest first. */
  pending() { return this.entries.filter((e) => !this.done.has(e.ref)); }
  ack(ref, result) {
    if (this.done.has(ref)) return;
    appendFileSync(this.file, JSON.stringify({ ack: ref, result, at: new Date().toISOString() }) + "\n", { flush: true });
    this.done.set(ref, result);
  }
  /** Answered steps that were refused (sold out, table gone...), for the hub's status page. */
  refused() { return this.entries.filter((e) => String(this.done.get(e.ref) ?? "").startsWith("refused")).map((e) => ({ ...e, result: this.done.get(e.ref) })); }
  /** Keeps the file short: once everything is answered, older lines are dropped (a copy of the last file is kept). */
  compact() {
    if (!this.entries.length || this.pending().length || !existsSync(this.file)) return;
    renameSync(this.file, this.file + ".last");
    writeFileSync(this.file, "");
    this.entries = [];
    this.done = new Map();
  }
}
