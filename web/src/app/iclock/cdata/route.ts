import { parseAttlog } from "@/lib/hr";
import { savePunches, venueOfDevice } from "@/lib/hrDb";

// The fingerprint clock (ZKTeco "Cloud Server Setting") calls this address by itself. It cannot sign in, so it is
// accepted only when its serial number is one HR registered; anything else gets 404 and nothing is read or saved.
const text = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/plain", "cache-control": "no-store" } });

/** The clock says hello and asks how to behave: send attendance as it happens, Bahrain time. */
export async function GET(request: Request) {
  const sn = new URL(request.url).searchParams.get("SN") ?? "";
  if (!(await venueOfDevice(sn).catch(() => null))) return text("Unknown device", 404);
  return text(`GET OPTION FROM: ${sn}\nStamp=9999\nOpStamp=9999\nErrorDelay=60\nDelay=30\nTransTimes=00:00;12:00\nTransInterval=1\nTransFlag=TransData AttLog\nTimeZone=3\nRealtime=1\nEncrypt=None\n`);
}

/** The clock sends attendance lines (table=ATTLOG). Anything else it sends is acknowledged and dropped. */
export async function POST(request: Request) {
  const q = new URL(request.url).searchParams;
  try {
    const venueId = await venueOfDevice(q.get("SN") ?? "");
    if (!venueId) return text("Unknown device", 404);
    if (q.get("table") !== "ATTLOG") return text("OK");
    const body = (await request.text()).slice(0, 400_000);
    const punches = parseAttlog(body);
    await savePunches(venueId, punches);
    return text(`OK: ${punches.length}`);
  } catch (err) {
    console.error("clock push failed", err instanceof Error ? err.message : err);
    return text("ERROR", 500); // the clock keeps the lines and sends them again
  }
}
