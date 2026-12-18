import { z } from "zod";
import { tabFromToken } from "@/lib/receipt/link";
import { rateReceipt } from "@/lib/receipt/guest";

const Input = z.object({ token: z.string().max(80), rating: z.number().int().min(1).max(5), message: z.string().max(600).default("") });

const fail = (error: string, status = 400) => Response.json({ error }, { status });

/** The guest's rating from their receipt link: once per bill, into the owner's feedback list. */
export async function POST(request: Request) {
  const parsed = Input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Please choose 1 to 5 stars.");
  const tabId = tabFromToken(parsed.data.token);
  if (!tabId) return fail("This link is not valid.", 404);
  try {
    const r = await rateReceipt(tabId, parsed.data.rating, parsed.data.message.trim());
    if (r === "not_found") return fail("This link is not valid.", 404);
    if (r === "already") return fail("This bill was already rated.", 409);
    return Response.json({ ok: true });
  } catch (err) {
    console.error("receipt rating failed", err instanceof Error ? err.message : err);
    return fail("Something went wrong. Please try again.", 500);
  }
}
