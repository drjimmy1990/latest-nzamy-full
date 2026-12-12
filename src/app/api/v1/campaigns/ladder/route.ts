import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { buildLadder } from "@/lib/campaigns/campaignLadder";
import { readLadderFacts } from "@/lib/campaigns/campaignLadderServer";

/**
 * GET /api/v1/campaigns/ladder — the signed-in viewer's staged offers (owner
 * package v3, N-07 / priority #19): the lawyer ladder of campaignLadder.ts,
 * decided on the server with its clock.
 *
 *   401 signed out · 503 auth unavailable / any failed read (the card then
 *   shows nothing — never a guessed state)
 *   { applies: false }  an account that is not a lawyer
 *   { applies: true, steps, libraryOpen, serverNow }
 *
 * A display read: it changes no offer, order or grant (the actions are
 * /checkout's and /founder's). The founder seat line reads the shared public
 * counter, whose RPC may advance the time-based display tick at most once a
 * minute per process — the same tick GET /api/v1/offers already triggers
 * (ruling R24). Per viewer, never cached.
 */

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };
const FAILED_AR = "تعذّر قراءة عروضك الآن";

export async function GET() {
  const now = new Date();
  try {
    const supabase = await createClient();
    const auth = await requireApiUser(supabase);
    if (auth instanceof NextResponse) {
      auth.headers.set("Cache-Control", NO_STORE["Cache-Control"]);
      return auth;
    }
    const facts = await readLadderFacts(await createServiceClient(), auth.user.id, now);
    if (!facts) return NextResponse.json({ error: FAILED_AR }, { status: 503, headers: NO_STORE });
    if ("applies" in facts) return NextResponse.json({ applies: false }, { headers: NO_STORE });
    const reply = buildLadder(facts);
    if (!reply) return NextResponse.json({ error: FAILED_AR }, { status: 503, headers: NO_STORE });
    return NextResponse.json(reply, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: FAILED_AR }, { status: 503, headers: NO_STORE });
  }
}
