// The whole of Orbyn Events on this PC, with an empty database in memory: node dev.mjs [port]. Nothing leaves the PC.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { api, sha256 } from "./api/core.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".apk": "application/vnd.android.package-archive" };

/** A database with the real SQL in it. PGLITE = path to the package when it is not installed here. */
export async function database() {
  const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(process.env.PGLITE).href : "@electric-sql/pglite");
  const db = new PGlite();
  await db.exec("create role anon; create role authenticated; create role service_role;");
  await db.exec(await readFile(join(here, "db/001_events.sql"), "utf8"));
  const rpc = async (name, args) => {
    const keys = Object.keys(args), vals = keys.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k]));
    return (await db.query(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, vals)).rows[0].r;
  };
  return { db, rpc };
}

export async function serve(port, { rpc, ...rest }) {
  const handle = api({ rpc, ...rest });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    try {
      if (url.pathname.startsWith("/api/")) {
        const chunks = []; for await (const c of req) chunks.push(c);
        const r = await handle(new Request(url, { method: req.method, headers: req.headers, body: req.method === "POST" ? Buffer.concat(chunks) : undefined }));
        res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text()); return;
      }
      let p = url.pathname.startsWith("/o/") ? "/o.html" : url.pathname === "/" ? "/index.html" : extname(url.pathname) ? url.pathname : `${url.pathname}.html`;
      const file = join(here, "site", normalize(p));
      if (!file.startsWith(join(here, "site"))) throw new Error("outside");
      const rules = JSON.parse(await readFile(join(here, "site/vercel.json"), "utf8")).headers[0].headers;
      const body = await readFile(file);
      res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", ...Object.fromEntries(rules.map((h) => [h.key, h.value])) }); res.end(body);
    } catch { res.writeHead(404); res.end("not found"); }
  });
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] ?? 3480), { db, rpc } = await database();
  const code = "local-setup-code-000000000000";
  await db.query("update events.settings set setup_code = $1", [await sha256(code)]);
  await serve(port, { rpc });
  console.log(`http://localhost:${port}/setup#${code}`);
}
