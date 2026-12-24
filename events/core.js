// The server side of Orbyn Events: one small router. It knows no vendor: `rpc(name, args)` calls a database function
// (db/), so the same code runs on Vercel (api/[name].js) and in the local test server (dev.mjs).

const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const utf8 = (s) => new TextEncoder().encode(s);
export const sha256 = async (s) => b64u(await crypto.subtle.digest("SHA-256", utf8(s)));

// ---- PINs ------------------------------------------------------------------------------------------------------------

async function stretch(pin, salt, rounds) {
  const key = await crypto.subtle.importKey("raw", utf8(pin), "PBKDF2", false, ["deriveBits"]);
  return b64u(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, key, 256));
}
export async function hashPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), rounds = 100000;
  return `${rounds}.${b64u(salt)}.${await stretch(pin, salt, rounds)}`;
}
async function pinIs(pin, stored) {
  const [rounds, salt, want] = stored.split(".");
  const got = await stretch(pin, unb64u(salt), Number(rounds));
  let diff = got.length ^ want.length;
  for (let i = 0; i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}
/** The dashboard's PIN has at least 6 numbers, a seller's at least 4. */
const isPin = (p, least = 6) => typeof p === "string" && /^\d{4,10}$/.test(p) && p.length >= least;
/** Whose PIN is it? */
async function whose(pin, people) { for (const p of people) if (await pinIs(pin, p.pin)) return p.name; return null; }

// ---- alerts on the guest's phone (Web Push, without text: the page's own worker writes "your order is ready") -----------

export function pushHostOk(endpoint) {
  try {
    const u = new URL(endpoint), h = u.hostname.toLowerCase();
    return u.protocol === "https:" && endpoint.length < 1000 && (h === "fcm.googleapis.com" || h.endsWith(".push.apple.com") || h.endsWith(".push.services.mozilla.com") || h.endsWith(".notify.windows.com"));
  } catch { return false; }
}
export async function newKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return { publicKey: b64u(await crypto.subtle.exportKey("raw", pair.publicKey)), privateKey: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d };
}
export async function vapid(endpoint, keys, now = Date.now()) {
  const pub = unb64u(keys.publicKey);
  const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: keys.privateKey }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o) => b64u(utf8(JSON.stringify(o)));
  const head = `${part({ typ: "JWT", alg: "ES256" })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: "https://orbyn.co" })}`;
  return `vapid t=${head}.${b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(head)))}, k=${keys.publicKey}`;
}

// ---- the router ------------------------------------------------------------------------------------------------------

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
class Refuse extends Error { constructor(status, why) { super(why); this.status = status; } }
const text = (v, max) => { if (v == null) return ""; if (typeof v !== "string" || v.length > max) throw new Refuse(400, "text"); return v.trim(); };
const uuid = (v) => { if (typeof v !== "string" || !/^[0-9a-f-]{36}$/i.test(v)) throw new Refuse(400, "id"); return v; };

/** What the owner may change about the dishes: names, prices. Ids stay: the figures are grouped by them. */
function dishes(v) {
  if (!Array.isArray(v) || !v.length || v.length > 6) throw new Refuse(400, "items");
  return v.map((i) => {
    if (!Number.isInteger(i?.price) || i.price < 0 || i.price > 100000) throw new Refuse(400, "price");
    const options = Array.isArray(i.options) ? i.options.slice(0, 6) : [];
    const one = (x) => ({ id: /^[a-z0-9-]{1,40}$/.test(x?.id) ? x.id : (() => { throw new Refuse(400, "items"); })(), en: text(x.en, 40) || (() => { throw new Refuse(400, "name"); })(), ar: text(x.ar, 40) });
    return { ...one(i), price: i.price, options: options.map(one) };
  });
}

/** Calls ev_* functions through `query(text, values)`, which answers with the rows. */
export const rpcOver = (query) => async (name, args = {}) => {
  const keys = Object.keys(args), values = keys.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k]));
  return (await query(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`, values))[0].r;
};

export function api({ rpc, fetch: send = fetch }) {
  let keys = null;
  const pushKeys = async () => { if (!keys) { const k = await newKeys(); keys = await rpc("ev_push_keys", { p_public: k.publicKey, p_private: k.privateKey }); } return keys; };
  const alertAll = async (endpoints) => {
    const k = await pushKeys();
    await Promise.allSettled(endpoints.filter(pushHostOk).map(async (e) => {
      const r = await send(e, { method: "POST", headers: { authorization: await vapid(e, k), ttl: "3600", urgency: "high", "content-length": "0" }, signal: AbortSignal.timeout(6000) });
      if (r.status === 404 || r.status === 410) await rpc("ev_forget", { p_endpoint: e });
    }));
  };

  const routes = {
    async login(b, ctx) {
      if (b.role !== "owner" && b.role !== "staff") throw new Refuse(400, "role");
      const owner = b.role === "owner";
      if (!isPin(b.pin, owner ? 6 : 4)) throw new Refuse(401, "wrong_pin");
      const t = await rpc("ev_try", { p_ip: ctx.ip, p_role: b.role, p_was: ctx.token });
      if (t.blocked) throw new Refuse(429, "wait");
      if (owner ? !t.owner : !t.people.length) throw new Refuse(409, "not_set_up");
      const name = owner ? ((await pinIs(b.pin, t.owner)) ? "" : null) : await whose(b.pin, t.people);
      if (name === null) throw new Refuse(401, "wrong_pin");
      const token = b64u(crypto.getRandomValues(new Uint8Array(32)));
      return { token, ...(await rpc("ev_session", { p_role: b.role, p_token: await sha256(token), p_ip: ctx.ip, p_name: name, p_was: ctx.token })) };
    },
    async setup(b, ctx) {
      if (!isPin(b.owner)) throw new Refuse(400, "pin");
      if (typeof b.code !== "string" || b.code.length < 20) throw new Refuse(403, "used");
      if ((await rpc("ev_try", { p_ip: ctx.ip, p_role: "setup" })).blocked) throw new Refuse(429, "wait");
      if (!(await rpc("ev_setup", { p_code: await sha256(b.code), p_owner: await hashPin(b.owner), p_ip: ctx.ip }))) throw new Refuse(403, "used");
      return { ok: true };
    },
    async sync(b, ctx) {
      if (!Array.isArray(b.orders) || b.orders.length > 100) throw new Refuse(400, "orders");
      const { alert, ...r } = await rpc("ev_sync", { p_token: ctx.token, p_orders: b.orders });
      if (alert.length) await alertAll(alert).catch((e) => console.error("alert", e?.message)); // a phone that cannot be told never holds up a sale
      return r;
    },
    async menu() { return rpc("ev_menu"); },
    async order(b, ctx) {
      if (typeof b.token !== "string" || !/^[\w-]{16}$/.test(b.token) || !Array.isArray(b.lines) || !b.lines.length || b.lines.length > 12) throw new Refuse(400, "order");
      const lines = b.lines.map((l) => { if (!Number.isInteger(l?.qty) || l.qty < 1 || l.qty > 20) throw new Refuse(400, "order"); return { id: text(l.id, 40), opt: text(l.opt, 40), qty: l.qty }; });
      const r = await rpc("ev_order", { p_id: uuid(b.id), p_order: b.token, p_lines: lines, p_ip: ctx.ip });
      if (r.error) throw new Refuse({ closed: 403, busy: 429 }[r.error] ?? 400, r.error);
      return r;
    },
    async track(b) {
      const o = typeof b.o === "string" && /^[\w-]{16}$/.test(b.o) ? await rpc("ev_track", { p_order: b.o }) : null;
      return { order: o };
    },
    async find(b) {
      // Typed by hand: Arabic digits, small letters, a space or a # are all fine.
      const n = text(b.number, 20).replace(/[٠-٩۰-۹]/g, (c) => c.charCodeAt(0) & 15).replace(/[\s#-]/g, "").toUpperCase().replace(/^([A-Z]*)0+(?=\d)/, "$1");
      return { o: /^[A-Z]{0,2}\d{1,5}$/.test(n) ? await rpc("ev_find", { p_number: n }) : null };
    },
    async alertkey() { return { key: (await pushKeys()).publicKey }; },
    async alert(b) {
      if (typeof b.o !== "string" || !pushHostOk(b.endpoint)) throw new Refuse(400, "endpoint");
      return { ok: await rpc("ev_alert", { p_order: b.o, p_endpoint: b.endpoint }) };
    },
    async report(b, ctx) {
      if (b.day != null && !/^\d{4}-\d\d-\d\d$/.test(b.day)) throw new Refuse(400, "day");
      return rpc("ev_report", { p_token: ctx.token, p_day: b.day ?? null, p_all_orders: b.all === true });
    },
    async cancel(b, ctx) { return { ok: await rpc("ev_cancel", { p_token: ctx.token, p_id: uuid(b.id) }) }; },
    async remove(b, ctx) { return { ok: await rpc("ev_remove", { p_token: ctx.token, p_id: uuid(b.id) }) }; },
    async save(b, ctx) {
      const event = text(b.event, 40);
      if (!event) throw new Refuse(400, "event");
      const vatNumber = text(b.vatNumber, 20);
      if (vatNumber && !/^\d{9,15}$/.test(vatNumber)) throw new Refuse(400, "vat_number");
      const settings = await rpc("ev_save", { p_token: ctx.token, p_was: b.was ?? {}, p: { event, items: dishes(b.items), vatNumber, header: text(b.header, 200), footer: text(b.footer, 200), phone: b.phone !== false } });
      if (!settings) throw new Refuse(409, "changed");
      return { settings };
    },
    async pin(b, ctx) {
      if (!isPin(b.pin)) throw new Refuse(400, "pin");
      if (await whose(b.pin, (await rpc("ev_pins", { p_token: ctx.token })).people)) throw new Refuse(400, "same_pin");
      return { ok: await rpc("ev_pin", { p_token: ctx.token, p_pin: await hashPin(b.pin) }) };
    },
    /** Who may sell: { name, pin } gives that name a PIN, { name, pin: null } takes it away. Answers with everybody's names. */
    async person(b, ctx) {
      let name = text(b.name, 40);
      if (!name) throw new Refuse(400, "person");
      if (b.pin !== null) {
        if (!isPin(b.pin, 4)) throw new Refuse(400, "staff_pin");
        const all = await rpc("ev_pins", { p_token: ctx.token }), plain = (x) => x.replace(/\s+/g, " ").toLowerCase();
        name = all.people.find((p) => plain(p.name) === plain(name))?.name ?? name; // "ali" is Ali: his old PIN must stop working
        const others = all.people.filter((p) => p.name !== name);
        if (others.length > 19) throw new Refuse(400, "people");
        if ((await pinIs(b.pin, all.owner)) || (await whose(b.pin, others))) throw new Refuse(400, "same_pin");
      }
      return { people: await rpc("ev_person", { p_token: ctx.token, p_name: name, p_pin: b.pin === null ? null : await hashPin(b.pin) }) };
    },
  };

  return async function handle(req) {
    try {
      const name = new URL(req.url).pathname.split("/").filter(Boolean).at(-1);
      const route = Object.hasOwn(routes, name) ? routes[name] : null;
      if (!route) return json({ error: "not_found" }, 404);
      if (req.method !== "POST") return json({ error: "method" }, 405);
      const raw = await req.text();
      if (raw.length > 400000) return json({ error: "too_big" }, 413);
      let body;
      try { body = JSON.parse(raw || "{}"); } catch { return json({ error: "json" }, 400); }
      if (!body || typeof body !== "object") return json({ error: "json" }, 400);
      const token = req.headers.get("x-events-token") ?? "";
      // Vercel writes x-forwarded-for itself, with the visitor's own address. ev_try also counts everybody together.
      const ip = ((req.headers.get("x-forwarded-for") ?? "").split(",")[0] || req.headers.get("x-real-ip") || "?").trim().slice(0, 60);
      return json(await route(body, { ip: await sha256(ip), token: token ? await sha256(token) : "-" }));
    } catch (e) {
      if (e instanceof Refuse) return json({ error: e.message }, e.status);
      if (String(e?.message).includes("signed_out")) return json({ error: "signed_out" }, 401);
      console.error("events", e?.message);
      return json({ error: "server" }, 500);
    }
  };
}
