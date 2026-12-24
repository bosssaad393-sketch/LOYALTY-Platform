// The old souq roof (cloth stretched across the street, the stitched strip down the middle) leading to a lit arch.
// One drawing for the printed sign and for the customer's page: node tools/scene.mjs writes site/souq.svg.
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const f = (n) => Math.round(n * 10) / 10;
const mix = (a, b, t) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
const NIGHT = "#01261a", SHADE = "#4a3414", GREEN = "#013220", GOLD = "#c9a96e";

/**
 * W, H the picture; cx, cy the point everything runs to; half, up, down the street at the arch (half its width, roof and
 * floor from cy); near = how much wider the street is where it leaves the picture; arch = { r, top, foot } the opening.
 */
export function scene({ W, H, cx = W / 2, cy, half, up, down, near, panels = 6, arch, id = "s" }) {
  const at = (x, y, k) => [f(cx + x * half * k), f(cy - (y > 0 ? y * up : y * down) * k)]; // k = 1 at the arch, near at the front
  const k = (i, n) => 1 / (1 / near + (1 - 1 / near) * (i / n)); // even steps in depth
  const poly = (pts, fill, more = "") => `<path d="M${pts.map((p) => p.join(" ")).join("L")}Z" fill="${fill}"${more}/>`;
  const out = [];
  out.push(`<defs>
<linearGradient id="${id}p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9c7a0"/><stop offset=".45" stop-color="#efe5cf"/><stop offset="1" stop-color="#fff6df"/></linearGradient>
<linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fdf3da"/><stop offset=".5" stop-color="#c7ae7c"/><stop offset="1" stop-color="#fdf3da"/></linearGradient>
<linearGradient id="${id}w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9bf6d"/><stop offset="1" stop-color="#b9772f"/></linearGradient></defs>`);
  out.push(`<rect width="${W}" height="${H}" fill="${NIGHT}"/>`);
  // the street: two walls, a row of shutters above, lit shops below, and the floor
  out.push(poly([at(-1, -1, 1), at(1, -1, 1), at(1, -1, near), at(-1, -1, near)], "#0a3a29"));
  for (let i = 1; i < 9; i++) { const y = k(i, 9); out.push(`<path d="M${at(-1, -1, y).join(" ")}L${at(1, -1, y).join(" ")}" stroke="#1d5340" stroke-width="${f(1.1 * y * W / 900)}"/>`); }
  for (const s of [-1, 1]) {
    out.push(poly([at(s, 1, 1), at(s, 1, near), at(s, -1, near), at(s, -1, 1)], GREEN));
    const shops = 4;
    for (let i = 0; i < shops; i++) {
      const a = k(i + 0.08, shops), b = k(i + 0.92, shops), m = k(i + 0.5, shops);
      out.push(`<path d="M${at(s, -1, a).join(" ")}L${at(s, -0.3, a).join(" ")}Q${at(s, -0.12, a).join(" ")} ${at(s, -0.12, m).join(" ")}Q${at(s, -0.12, b).join(" ")} ${at(s, -0.3, b).join(" ")}L${at(s, -1, b).join(" ")}Z" fill="url(#${id}w)" stroke="${GOLD}" stroke-width="${f(m * W / 700)}"/>`);
      const c = k(i + 0.3, shops), d = k(i + 0.7, shops);
      out.push(poly([at(s, 0.3, c), at(s, 0.66, c), at(s, 0.66, d), at(s, 0.3, d)], "#0b4430", ` stroke="#2c6650" stroke-width="${f(m * W / 900)}"`));
    }
  }
  // the cloth, front to back; each length hangs a little, so it is lit in the middle and dark where it is tied
  const bars = [];
  for (let i = panels - 1; i >= 0; i--) {
    const a = k(i, panels), b = k(i + 1, panels), dark = 0.06 + 0.34 * (i / panels), base = i % 2 ? "#cdb181" : "#eadcbd";
    const [l, ly] = at(-1, 1, a), [rr] = at(1, 1, a);
    if (i) bars[i - 1] = `<path d="M${l} ${ly}H${rr}" stroke="#1c2b1c" stroke-width="${f(a * W / 220)}"/>`;
    const edge = (x0, x1, kk, sag) => { const [xa, ya] = at(x0, 1, kk), [xb, yb] = at(x1, 1, kk); return [xa, ya, f((xa + xb) / 2), f(ya + sag * kk), xb, yb]; };
    const cloth = (x0, x1, fill) => { const n = edge(x0, x1, a, up * 0.1 * (x1 - x0) / 2), r = edge(x1, x0, b, up * 0.1 * (x1 - x0) / 2); return `<path d="M${n[0]} ${n[1]}Q${n[2]} ${n[3]} ${n[4]} ${n[5]}L${r[0]} ${r[1]}Q${r[2]} ${r[3]} ${r[4]} ${r[5]}Z" fill="${fill}"/>`; };
    const [, ya] = at(0, 1, a), [, yb] = at(0, 1, b), g = `${id}c${i}`;
    out.push(`<linearGradient id="${g}" gradientUnits="userSpaceOnUse" x1="0" y1="${ya}" x2="0" y2="${f(yb + up * 0.1 * b)}"><stop offset="0" stop-color="${mix(base, SHADE, dark + 0.3)}"/><stop offset=".4" stop-color="${mix(base, SHADE, dark)}"/><stop offset="1" stop-color="${mix(base, SHADE, dark + 0.22)}"/></linearGradient>`, bars[i] ?? "", cloth(-1, 1, `url(#${g})`));
    const drop = (x, kk) => { const [px, py] = at(x, 1, kk); return [px, f(py + up * 0.05 * kk * (1 - x * x))]; }; // on the sagging cloth
    out.push(poly([drop(-0.17, a), drop(0.17, a), drop(0.17, b), drop(-0.17, b)], mix("#fbf5e6", SHADE, dark * 0.75)));
    const q = (t) => k(i + t, panels), ink = mix("#0b4a33", SHADE, dark * 0.5);
    for (const [c, w, t] of [[0.5, 0.12, 0.34]]) {
      out.push(poly([drop(0, q(c - t)), drop(w, q(c)), drop(0, q(c + t)), drop(-w, q(c))], ink));
      out.push(poly([drop(0, q(c - t * 0.58)), drop(w * 0.58, q(c)), drop(0, q(c + t * 0.58)), drop(-w * 0.58, q(c))], mix("#fbf5e6", SHADE, dark * 0.75)));
      out.push(poly([drop(0, q(c - t * 0.28)), drop(w * 0.28, q(c)), drop(0, q(c + t * 0.28)), drop(-w * 0.28, q(c))], mix(GOLD, SHADE, dark * 0.4)));
    }
  }
  // the arch at the end of the street
  const L = cx - half, T = cy - up, { r, top, foot } = arch, y0 = top + r, R = r * 1.13;
  const hole = (q, t, low) => `M${f(cx - q)} ${low}V${f(t + q)}A${f(q)} ${f(q)} 0 0 1 ${f(cx + q)} ${f(t + q)}V${low}Z`;
  out.push(`<rect x="${f(L)}" y="${f(T)}" width="${f(half * 2)}" height="${f(foot - T)}" fill="url(#${id}p)"/>`);
  out.push(`<path d="${hole(R, y0 - R, foot)}" fill="url(#${id}r)"/><path d="${hole(r, top, foot)}" fill="${GREEN}"/>`);
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}">${out.join("\n")}</svg>`, hole: hole(r, top, foot) };
}

export const HEADER = { W: 440, H: 236, cy: 176, half: 122, up: 106, down: 60, near: 2.9, panels: 6, arch: { r: 88, top: 92, foot: 236 }, id: "h" };
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync(new URL("../site/souq.svg", import.meta.url), scene(HEADER).svg);
