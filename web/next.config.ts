import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const dev = process.env.NODE_ENV !== "production";

/**
 * Content Security Policy. What a page may load, and where it may send things.
 * - Scripts: our own, plus inline (Next.js streams its page data as inline scripts; nonces would force every page to render
 *   per request and break partial prerendering). 'unsafe-eval' in development only (React's dev tools need it).
 * - Images: ours, data: (QR codes), blob: (camera snapshots), Supabase Storage (menu photos).
 * - Tap Payments: card forms and redirects live on *.tap.company. The guest leaves for Tap's page by a normal navigation.
 * - ElevenLabs: the guest page's voice assistant (components/TalkRow.tsx) talks to api.elevenlabs.io and its call servers
 *   (*.elevenlabs.io, LiveKit). Sound only: no script is loaded from there.
 * - Nobody may put these pages in a frame (owner screens cannot be clickjacked).
 */
export const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co",
  "font-src 'self' data:",
  `connect-src 'self' https://*.supabase.co https://*.tap.company https://*.elevenlabs.io wss://*.elevenlabs.io${dev ? " ws: wss:" : ""}`,
  "frame-src https://*.tap.company",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://*.tap.company",
  "frame-ancestors 'none'",
  ...(dev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

export const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The staff till scans guest cards with the camera; the guest page's voice assistant uses the microphone, only after
  // the guest taps and allows it. Nothing uses location or USB. Payment stays ours only
  // (Apple Pay runs on Tap's own page, not inside ours).
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(self), usb=()" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  poweredByHeader: false,
  // The showcase is packed as one self-contained server (scripts/show-pack.mjs).
  ...(process.env.SHOW_PACK === "1" ? { output: "standalone" as const } : {}),
  partialPrefetching: true,
  // Apple Wallet pass images are read from disk at request time.
  // The owner and staff pages check for the venue's own home-screen icons (lib/appIcons.ts).
  outputFileTracingIncludes: {
    // The card picture's small description (lib/venueArt.ts) is read by pages at run time.
    "/**": ["./public/venues/*/card.json"],
    "/api/wallet/apple/**": ["./passes/**/*"],
    "/api/applewallet/**": ["./passes/**/*"],
    "/owner": ["./public/venues/*/app-192.png"],
    "/staff": ["./public/venues/*/app-192.png"],
    "/owner.webmanifest": ["./public/venues/*/app-192.png"],
    "/staff.webmanifest": ["./public/venues/*/app-192.png"],
    "/device": ["./public/venues/*/app-192.png"],
    "/device.webmanifest": ["./public/venues/*/app-192.png"],
  },
  // The table games are a static page in public/games.
  async rewrites() {
    return [{ source: "/games", destination: "/games/index.html" }, { source: "/games/", destination: "/games/index.html" }];
  },
  async headers() {
    // The kitchen prints a ticket through a hidden frame of its own, which the rules above forbid. Allowed in the showcase only, and only for these pages.
    const own = securityHeaders.map((h) => (h.key === "X-Frame-Options" ? { ...h, value: "SAMEORIGIN" } : h.key === "Content-Security-Policy" ? { ...h, value: csp.replace("frame-src ", "frame-src 'self' ").replace("frame-ancestors 'none'", "frame-ancestors 'self'") } : h));
    const prints = process.env.ORBYN_DEMO === "1" ? ["/staff/kitchen", "/staff/ticket/:path*", "/staff/notice/:path*"] : [];
    return [{ source: "/:path*", headers: securityHeaders }, ...prints.map((source) => ({ source, headers: own }))];
  },
};

export default createNextIntlPlugin()(nextConfig);
