import { fail, withStaff } from "@/lib/staffApi";
import { sampleKind } from "@/lib/practice";
import { resetSampleData } from "@/lib/fakeDb";

/** Practice and demo deployments only: throws away everything done since the server started. Never on a real one. */
export async function POST() {
  if (!sampleKind()) return fail("Not found.", 404);
  return withStaff(async () => {
    resetSampleData();
    return Response.json({ ok: true });
  });
}
