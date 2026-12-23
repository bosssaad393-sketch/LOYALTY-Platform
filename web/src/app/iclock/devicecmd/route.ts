// The fingerprint clock asks here for commands (and reports on them). We never send it any: the answer is always OK.
export async function POST() {
  return new Response("OK", { headers: { "content-type": "text/plain", "cache-control": "no-store" } });
}
