#!/usr/bin/env node
// One-time set-up of the venue hub on this PC: signs in as the venue owner, makes a hub key and writes config.json.
// Run:  node setup.mjs   (needs Node 22+, nothing to install). The password is typed here and is never stored or printed.
import { createInterface } from "node:readline/promises";
import { existsSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "config.json");
const cloud = (process.argv[2] ?? "https://roshinah.orbyn.co").replace(/\/$/, "");
if (existsSync(out) && !process.argv.includes("--force")) { console.error("config.json already exists. Run again with --force to replace it (a new key is made)."); process.exit(1); }

const rl = createInterface({ input: process.stdin, output: process.stdout });
const email = (await rl.question("Owner email: ")).trim();
// Hide the password while typing.
process.stdout.write("Owner password: ");
const stdout = process.stdout; const realWrite = stdout.write.bind(stdout); stdout.write = () => true;
const password = await rl.question("");
stdout.write = realWrite; process.stdout.write("\n");
rl.close();

const login = await fetch(`${cloud}/api/staff/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, area: "owner" }) });
if (!login.ok) { console.error(`Sign-in failed (${login.status}): ${(await login.json().catch(() => ({}))).error ?? ""}`); process.exit(1); }
const cookie = (login.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
const made = await fetch(`${cloud}/api/owner/hub`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ action: "add", name: "Kitchen PC" }) });
const body = await made.json().catch(() => ({}));
if (!made.ok || !body.key) { console.error(`Could not make a hub key (${made.status}): ${body.error ?? ""}`); process.exit(1); }

const cfg = {
  cloud, key: body.key, port: 8787, pollSeconds: 3, printWidth: 48,
  printers: [
    { name: "Food kitchen", host: "192.168.100.64", port: 9100, sections: ["rest"] },
    { name: "Drinks", host: "192.168.100.150", port: 9100, sections: ["Drinks", "Drinks: Traditional Cold", "Drinks: Traditional Hot", "Drinks: Fresh Juices"] },
  ],
};
writeFileSync(out, JSON.stringify(cfg, null, 2) + "\n");
try { chmodSync(out, 0o600); } catch {}
console.log("Done. config.json written (the key is inside it, keep it on this PC only).\nDrinks sections go to the drinks printer, everything else to the food printer. Now run:  node hub.mjs");
