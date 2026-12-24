// The selling page, as the app carries it: one plain script that a device from 2016 also understands.
// node app/pages.mjs <out folder>. ROLLDOWN = the path of rolldown's index.mjs (any project here that has it).
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const out = process.argv[2], site = (f) => fileURLToPath(new URL(`../site/${f}`, import.meta.url));
if (!out || !process.env.ROLLDOWN) throw new Error("Give an out folder, and set ROLLDOWN.");
const { rolldown } = await import(pathToFileURL(process.env.ROLLDOWN).href);
mkdirSync(out, { recursive: true });

// What older browsers do not have, and the page uses.
const OLD = `(function(){var A=Array.prototype,E=Element.prototype;
if(!A.flat)A.flat=function(d){d=d===undefined?1:d;return this.reduce(function(a,x){return a.concat(Array.isArray(x)&&d>0?x.flat(d-1):[x])},[])};
if(!A.flatMap)A.flatMap=function(f){return this.map(f).flat()};
if(!Object.fromEntries)Object.fromEntries=function(l){var o={};Array.from(l).forEach(function(p){o[p[0]]=p[1]});return o};
if(!E.append)E.append=function(){for(var i=0;i<arguments.length;i++){var x=arguments[i];this.appendChild(x instanceof Node?x:document.createTextNode(String(x)))}};
if(!E.replaceChildren)E.replaceChildren=function(){while(this.firstChild)this.removeChild(this.firstChild);this.append.apply(this,arguments)};
if(!Promise.prototype.finally)Promise.prototype.finally=function(f){return this.then(function(v){f();return v},function(e){f();throw e})};
var pad=function(s,n,c,end){s=String(s);c=c||" ";var p="";while(s.length+p.length<n)p+=c;return end?s+p:p+s},S=String.prototype,O=Object;
if(!S.padStart)S.padStart=function(n,c){return pad(this,n,c)};if(!S.padEnd)S.padEnd=function(n,c){return pad(this,n,c,true)};
if(!O.values)O.values=function(o){return O.keys(o).map(function(k){return o[k]})};
if(!O.entries)O.entries=function(o){return O.keys(o).map(function(k){return[k,o[k]]})};
if(!O.getOwnPropertyDescriptors)O.getOwnPropertyDescriptors=function(o){var r={};O.getOwnPropertyNames(o).forEach(function(k){r[k]=O.getOwnPropertyDescriptor(o,k)});return r};
window.BUILT=${Date.now()};
})();`;
const made = await rolldown({ input: site("sell.js"), transform: { target: "es2015" } });
const { output: [{ code }] } = await made.generate({ format: "iife", banner: OLD });
writeFileSync(`${out}/sell.js`, code);
writeFileSync(`${out}/sell.html`, readFileSync(site("sell.html"), "utf8").replace('<script type="module" src="/sell.js">', '<script defer src="/sell.js">'));
for (const f of ["glass.css", "icon.png", "wordmark.png", "ground.webp", "ground-wide.webp", "dish/tikka-taco.webp", "fonts/hanken.woff2", "fonts/cinzel.woff2", "fonts/tajawal-500.ttf", "fonts/tajawal-700.ttf"]) { mkdirSync(dirname(`${out}/${f}`), { recursive: true }); copyFileSync(site(f), `${out}/${f}`); }
if (!readFileSync(`${out}/sell.html`, "utf8").includes("<script defer")) throw new Error("sell.html has changed: the script line was not found.");
