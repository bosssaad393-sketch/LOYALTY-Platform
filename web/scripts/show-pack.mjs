// Builds the Orbyn showcase into one file, show-out/pack.tgz: a server that runs with `node server.js`, nothing else needed.
// Only Orbyn's own pictures go in. Usage: node scripts/show-pack.mjs
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, copyFileSync } from "node:fs";

copyFileSync("demo/env", ".env.production");
execFileSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], { stdio: "inherit", env: { ...process.env, SHOW_PACK: "1", NEXT_TELEMETRY_DISABLED: "1" } });

const app = ".next/standalone";
rmSync(`${app}/passes`, { recursive: true, force: true }); // Wallet artwork of the real clients
rmSync(`${app}/public`, { recursive: true, force: true });
cpSync(".next/static", `${app}/.next/static`, { recursive: true });
const LEAVE = ["venues", "design", "menu-photos", "orbyn-device.apk", "loyalty-logo.svg", "file.svg", "globe.svg", "next.svg", "vercel.svg", "window.svg"];
for (const name of readdirSync("public")) if (!LEAVE.includes(name)) cpSync(`public/${name}`, `${app}/public/${name}`, { recursive: true });
cpSync("public/venues/orbyn", `${app}/public/venues/orbyn`, { recursive: true });
cpSync("node_modules/@img", `${app}/node_modules/@img`, { recursive: true }); // the picture library's own files: the build's list misses them

if (!existsSync(`${app}/server.js`)) throw new Error("No server.js in the standalone folder.");
mkdirSync("show-out", { recursive: true });
execFileSync("tar", ["-czf", "show-out/pack.tgz", "-C", app, "."], { stdio: "inherit" });
