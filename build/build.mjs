// Builds the Orbyn site's pages from build/pages/*.html and one shared layout.
// Run: node build/build.mjs   (writes index.html, packages.html, work.html, process.html, about.html, contact.html at the root)
// Vercel serves the written files as they are; it runs no build.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const V = "20261218a";
const part = (n) => readFileSync(join(here, "partials", n), "utf8").trim();

const ICON = {
  arrow: '<svg class="arr" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 19.5 5.6 16A8 8 0 1 1 8.4 18.6Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 10.5h6M9 13.5h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  out: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7m-8 0h8v8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  plus: '<svg viewBox="0 0 16 16" aria-hidden="true"><line class="h" x1="2" y1="8" x2="14" y2="8"/><line class="v" x1="8" y1="2" x2="8" y2="14"/></svg>',
  tick: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8.5 3 3 7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

const NAV = [
  ["index", "/", "Home"],
  ["loyalty-pos", "/loyalty-pos", "Loyalty POS"],
  ["calabos", "/calabos", "CALABOS"],
  ["security", "/security", "Security"],
  ["packages", "/packages", "Packages"],
  ["work", "/work", "Our work"],
  ["process", "/process", "How we work"],
  ["about", "/about", "About"],
  ["talk", "/talk", "Noorah"],
  ["contact", "/contact", "Contact"],
];

function letters(t, start) {
  return [...t].map((c, i) => c === " " ? " " : `<span style="--c:${start + i}">${c}</span>`).join("");
}

const ORG = {
  "@type": "Organization", "@id": "https://orbyn.co/#org", "name": "Orbyn", "url": "https://orbyn.co/",
  "logo": {"@type": "ImageObject", "url": "https://orbyn.co/assets/orbyn-logo-512.png", "width": 512, "height": 512},
  "image": "https://orbyn.co/assets/og.png",
  "description": "Technology company in the Kingdom of Bahrain: Orbyn Loyalty POS, the CALABOS AI agent, websites and e-commerce, and custom software in Arabic and English.",
  "alternateName": ["ORBYN", "Orbyn Bahrain", "orbyn.co", "Orbyn Technology Company", "أوربن"],
  "slogan": "You dream it. We build it.",
  "founder": { "@type": "Person", "@id": "https://orbyn.co/about#founder", "name": "Saad Dridri", "jobTitle": "Founder", "worksFor": { "@id": "https://orbyn.co/#org" } },
  "address": { "@type": "PostalAddress", "addressLocality": "Manama", "addressCountry": "BH" },
  "location": { "@type": "Place", "name": "Manama, Kingdom of Bahrain", "address": { "@type": "PostalAddress", "addressLocality": "Manama", "addressCountry": "BH" } },
  "areaServed": [{ "@type": "Country", "name": "Bahrain" }, { "@type": "Country", "name": "Saudi Arabia" }, { "@type": "Country", "name": "United Arab Emirates" }],
  "telephone": "+973 3395 6787",
  "knowsAbout": ["Loyalty programmes", "Point of sale software", "AI agents", "Web design", "E-commerce", "Custom software", "Arabic and English software"],
  "sameAs": ["https://www.instagram.com/orbyn.bh", "https://wa.me/97333956787"],
  "disambiguatingDescription": "Orbyn (orbyn.co) is an independent technology company in Manama, Bahrain. It is not connected to the Madrid fintech group or the ERP vendor that share the name.",
  "contactPoint": [{ "@type": "ContactPoint", "contactType": "sales", "url": "https://orbyn.co/contact", "availableLanguage": ["en", "ar"] }],
};
function stripTags(h) { return h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(); }
function ld(page, meta, content) {
  const graph = [ORG, { "@type": "WebSite", "@id": "https://orbyn.co/#site", "url": "https://orbyn.co/", "name": "Orbyn", "alternateName": ["ORBYN", "orbyn.co"], "publisher": { "@id": "https://orbyn.co/#org" }, "inLanguage": "en" }];
  const webPage = { "@type": "WebPage", "@id": `https://orbyn.co${meta.path}#page`, "url": `https://orbyn.co${meta.path}`, "name": meta.title, "description": meta.desc, "isPartOf": { "@id": "https://orbyn.co/#site" }, "about": { "@id": "https://orbyn.co/#org" }, "inLanguage": "en" };
  if (page !== "index") webPage.breadcrumb = { "@type": "BreadcrumbList", "itemListElement": [
    { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://orbyn.co/" },
    { "@type": "ListItem", "position": 2, "name": meta.curtain, "item": `https://orbyn.co${meta.path}` }] };
  graph.push(webPage);
  if (page === "loyalty-pos") graph.push({ "@type": "SoftwareApplication", "name": "Orbyn Loyalty POS", "url": "https://orbyn.co/loyalty-pos", "applicationCategory": "BusinessApplication", "operatingSystem": "Web, iOS, Android", "description": meta.desc, "author": { "@id": "https://orbyn.co/#org" }, "inLanguage": ["en", "ar"] });
  if (page === "calabos") graph.push({ "@type": "SoftwareApplication", "name": "CALABOS", "url": "https://orbyn.co/calabos", "applicationCategory": "BusinessApplication", "operatingSystem": "Windows, macOS", "description": meta.desc, "author": { "@id": "https://orbyn.co/#org" } });
  const faq = [...content.matchAll(/<details>\s*<summary>([\s\S]*?)<\/summary>\s*<div class="ans">([\s\S]*?)<\/div>\s*<\/details>/g)]
    .map((m) => ({ "@type": "Question", "name": stripTags(m[1]), "acceptedAnswer": { "@type": "Answer", "text": stripTags(m[2]) } }));
  if (faq.length) graph.push({ "@type": "FAQPage", "mainEntity": faq });
  return { "@context": "https://schema.org", "@graph": graph };
}

function layout(page, meta, content) {
  const cur = (k) => (k === page ? ' aria-current="page"' : "");
  const navLinks = NAV.filter(([k, , , f]) => k !== "contact" && f !== "sheet-only").map(([k, h, t]) => `<a href="${h}"${cur(k)}>${t}</a>`).join("\n      ");
  const sheetLinks = NAV.map(([k, h, t], i) => `<a href="${h}"${cur(k)}>${t}<small>0${i + 1}</small></a>`).join("\n    ");
  const intro = page === "index"
    ? `<div class="intro" id="intro" aria-hidden="true"><div class="intro-in"><div class="intro-logo">${part("intro-svg.html")}<div class="intro-sheen"></div><div class="intro-mirror">${part("intro-svg.html").replace(/id="h-/g, 'id="r-').replace(/url\(#h-/g, "url(#r-").replace(/class="(pc|wm|rule)"/g, 'class="$1 m"')}</div></div><div class="intro-line">${letters("You dream it.", 0)}<br>${letters("We build it.", 13)}</div><div class="intro-bar"><i></i></div></div></div>\n`
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${meta.title}</title>
<meta name="description" content="${meta.desc}">
<meta name="theme-color" content="#050908">
<link rel="canonical" href="https://orbyn.co${meta.path}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Orbyn">
<meta property="og:title" content="${meta.title}">
<meta property="og:description" content="${meta.desc}">
<meta property="og:url" content="https://orbyn.co${meta.path}">
<meta property="og:image" content="https://orbyn.co/assets/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Orbyn. You dream it. We build it.">
<meta property="og:locale" content="en_GB">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${meta.title}">
<meta name="twitter:description" content="${meta.desc}">
<meta name="twitter:image" content="https://orbyn.co/assets/og.png">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="google-site-verification" content="h4P6ObMR5ghjBtHT9WTnpRmtac7aJVyHSokbnzMh2UQ">
<script type="application/ld+json">${JSON.stringify(ld(page, meta, content))}</script>
<link rel="icon" href="/assets/orbyn-icon.svg" type="image/svg+xml">
<link rel="icon" href="/assets/orbyn-logo-512.png" type="image/png" sizes="512x512">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<script src="/assets/head.js?v=${V}"></script>
<link rel="preload" href="/assets/fonts/outfit.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/dm-sans.woff2" as="font" type="font/woff2" crossorigin>
${page === "index" ? `<link rel="preload" href="/assets/fonts/michroma.woff2" as="font" type="font/woff2" crossorigin>\n` : ""}<link rel="stylesheet" href="/assets/site.css?v=${V}">
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<div class="atmos" aria-hidden="true"><i class="g1"></i><i class="g2"></i></div>
<canvas id="space" aria-hidden="true"></canvas>
${intro}<div class="curtain" aria-hidden="true"><div class="cw"><img class="cw-mark" src="/assets/orbyn-mark.svg" alt="" width="62" height="72"><img class="cw-word" src="/assets/orbyn-wordmark.svg" alt="" width="221" height="35"><small>${meta.curtain}</small></div></div>
<div class="welcome" id="welcome" hidden><div class="wrap"><span>You came from <b data-from></b>. Their guest page and card were made by Orbyn.</span><a data-wa href="/contact">Get the same for your business</a></div></div>
<header>
  <div class="wrap bar">
    <a class="logo" href="/" aria-label="Orbyn, home"><img src="/assets/orbyn-mark.svg" alt="" width="31" height="36"><img class="wordmark" src="/assets/orbyn-wordmark-small.svg" alt="" height="18"></a>
    <nav class="main" aria-label="Main">
      <span class="pill-ind" aria-hidden="true"></span>
      ${navLinks}
    </nav>
    <div class="head-cta">
      <a class="btn small ghost" data-wa href="/contact">WhatsApp</a>
      <a class="btn small mag" href="/contact">Start a project</a>
      <button class="menu-btn" type="button" aria-expanded="false" aria-controls="sheet" aria-label="Open the menu"><svg viewBox="0 0 22 22" aria-hidden="true"><line class="l1" x1="3" y1="5" x2="19" y2="5"/><line class="l2" x1="3" y1="11" x2="19" y2="11"/><line class="l3" x1="3" y1="17" x2="19" y2="17"/></svg></button>
    </div>
  </div>
</header>
<div class="sheet" id="sheet">
    ${sheetLinks}
    <div class="sheet-cta"><a class="btn wa" data-wa href="/contact">${ICON.chat}Message us on WhatsApp</a><a class="btn ghost" data-ig href="/contact">Instagram @orbyn.bh</a></div>
</div>
<main id="main">
${content.trim()}
</main>
<footer>
  <div class="wrap">
    <div class="foot-big"><a href="/contact">You dream it.<br><span>We build it.</span></a></div>
    <div class="foot">
      <div>
        <div class="logo"><img src="/assets/orbyn-mark.svg" alt="" width="29" height="34"><img class="wordmark" src="/assets/orbyn-wordmark-small.svg" alt="ORBYN" height="18"></div>
        <p class="tagline">A technology company from Bahrain. Our own software products, and websites and custom software built to order, for the cheapest prices we can give.</p>
        <p class="foot-line">Loyalty POS · AI agents · Cybersecurity · Websites and e‑commerce · Custom software</p>
        <p class="foot-contact">Manama, Kingdom of Bahrain<br><a data-wa href="/contact">WhatsApp +973 3395 6787</a><br><a data-ig href="/contact">Instagram @orbyn.bh</a></p>
      </div>
      <div><h4>Pages</h4><ul><li><a href="/loyalty-pos">Orbyn Loyalty POS</a></li><li><a href="/calabos">CALABOS</a></li><li><a href="/security">Orbyn Security</a></li><li><a href="/packages">Packages</a></li><li><a href="/work">Our work</a></li><li><a href="/process">How we work</a></li><li><a href="/about">About</a></li><li><a href="/talk">Talk to Noorah</a></li></ul></div>
      <div><h4>Packages</h4><ul><li><a href="/packages#p-loyalty">Loyalty Card</a></li><li><a href="/packages#p-tables">Table Service</a></li><li><a href="/packages#p-online">Website and Social</a></li><li><a href="/packages#p-custom">Custom Software</a></li></ul></div>
      <div><h4>Talk to us</h4><ul><li><a data-wa href="/contact">WhatsApp</a></li><li><a data-ig href="/contact">Instagram</a></li><li><a href="/contact">Write us a brief</a></li></ul></div>
    </div>
    <p class="note">© 2026 Orbyn, Kingdom of Bahrain. HYDUR, Spaloon and Al Roshinah are the names and marks of their owners, shown as examples of our work. App screens are shown with sample data. Screens marked "Concept" use invented names and sample data.</p>
  </div>
</footer>
<a class="float-wa" data-wa href="/contact" aria-label="Message Orbyn on WhatsApp">${ICON.chat}WhatsApp</a>
<script src="/assets/site.js?v=${V}"></script>
<script src="/assets/space.js?v=${V}"></script>
${page === "index" ? `<script src="/assets/intro.js?v=${V}"></script>\n` : ""}${page === "talk" ? `<script src="/assets/talk.js?v=${V}"></script>\n` : ""}
</body>
</html>
`;
}

for (const f of readdirSync(join(here, "pages")).filter((n) => n.endsWith(".html"))) {
  const src = readFileSync(join(here, "pages", f), "utf8");
  const m = src.match(/^<!--\s*(\{[\s\S]*?\})\s*-->/);
  if (!m) throw new Error(f + ": first line must be a JSON comment");
  const meta = JSON.parse(m[1]);
  let body = src.slice(m[0].length)
    .replace(/\{\{icon:(\w+)\}\}/g, (_, n) => ICON[n])
    .replace(/\{\{part:([\w.-]+)\}\}/g, (_, n) => part(n));
  const page = f.replace(/\.html$/, "");
  writeFileSync(join(root, f), layout(page, meta, body));
  console.log("wrote", f);
}

const today = new Date().toISOString().slice(0, 10);
const urls = NAV.map(([k, h]) => `  <url><loc>https://orbyn.co${h}</loc><lastmod>${today}</lastmod><changefreq>${k === "index" ? "weekly" : "monthly"}</changefreq><priority>${k === "index" ? "1.0" : (k === "loyalty-pos" || k === "calabos" || k === "security") ? "0.9" : "0.7"}</priority></url>`).join("\n");
writeFileSync(join(root, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
console.log("wrote sitemap.xml");
