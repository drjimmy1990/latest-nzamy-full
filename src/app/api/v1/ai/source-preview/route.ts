import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";
import { checkLibraryAccess, hasFullLibraryAccess, libraryAccessMemo } from "@/lib/access-control";
import { enforceLibraryDevice } from "@/lib/library/deviceLimitServer";
import { libraryGate } from "@/lib/library-gate";
import { libraryAccountGate } from "@/lib/library/accountAccessServer";
import { isLibraryAiTool } from "@/lib/library/readQuota";
import { articleDisplayLabel } from "@/app/api/library/laws/[slug]/_article-label";
import { citedStatus } from "@/lib/ai/citationStatus";
import { startsLater } from "@/lib/ai/lawInForce";
import { citedByFilter, consultedByFilter, parsePreviewQuery, previewExcerpt } from "@/lib/ai/sourcePreview";
import { apiSlug } from "@/utils/apiSlug";
import { readViewerPresentation, sourcePreviewAllowedFor } from "@/lib/ai/answerPresentation";
import { entityFullAnswersOf } from "@/lib/ai/entityFullAnswersServer";

/**
 * GET /api/v1/ai/source-preview?kind=article|principle&id=<library id>
 *
 * The citation sheet (owner N06-34): one text an AI answer cited, shown in
 * place of a new tab — its title, article label, live status and the excerpt
 * this viewer may read (src/lib/ai/sourcePreview.ts has the rules).
 *
 *   - signed in, and the text must be cited in one of the caller's OWN runs
 *     (jsonb containment on `citations`) — or, l27, a principle such a run was
 *     given and did not cite (`output.consulted_sources`): else 404. Both
 *     lookups use the service client inside the caller's own rows: a session
 *     may not read output / citations, not even in a filter (20270110_10);
 *   - full text only with full library access (or a whitelisted law), and only
 *     on an authorised device (owner ٤٢٧) — a refused device gets the preview,
 *     never an error that hides the title;
 *   - not counted against the daily document cap (owner ٤٤٧): it is one
 *     article the caller's own paid run already cited, not a document opened.
 *   - N11 (batch l12, the owner's RAW[55]): a text cited by the drafter, the
 *     legal opinion or any tool that is not the library's own AI is previewed
 *     WITHOUT the per-account library lock (the tool already decided who may
 *     run it — runs/route.ts passes accountLock only for the library
 *     assistant). The library's closed switch still applies, and so does
 *     every paywall rule above: a viewer without the library gets the locked
 *     100-character preview, never the text. A text cited only by the
 *     library assistant keeps the lock.
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const NOT_FOUND = () => NextResponse.json({ error: "المصدر غير موجود" }, { status: 404, headers: NO_STORE });
const UNAVAILABLE = () => NextResponse.json({ error: "تعذّر تحميل المصدر" }, { status: 503, headers: NO_STORE });

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

export async function GET(request: NextRequest) {
  // The closed switch here; the per-account lock after the run lookup (N11).
  const gate = await libraryGate({ accountLock: false });
  if (gate) return gate;
  try {
    const ref = parsePreviewQuery(request.nextUrl.searchParams);
    if (!ref) return NOT_FOUND();

    const supabase = await createClient();
    const auth = await requireApiUser(supabase, { error: "سجّل الدخول لعرض المصدر" });
    if (auth instanceof NextResponse) return auth;
    const userId = auth.user.id;

    // A session may not read citations / output (20270110_10): the verified
    // user's own rows, through the service client. The same client reads the
    // article and principle text below, which is server-only too.
    const serverOnly = await createServiceClient();
    const cited = await serverOnly
      .from("ai_runs")
      .select("id, tool")
      .eq("user_id", userId)
      .contains("citations", citedByFilter(ref.kind, ref.id))
      .limit(20);
    if (cited.error) {
      console.error("[ai/source-preview] run lookup failed:", cited.error.code, cited.error.message);
      return UNAVAILABLE();
    }
    let runs = (cited.data ?? []) as Array<{ tool?: unknown }>;
    if (runs.length === 0) {
      // l27 P1 (owner ٥.٣): a court principle the caller's own run was given and
      // did not cite (runCore.consultedSources, kept on the output) — the same
      // read of his own runs, the same paywall below.
      const consulted = await serverOnly
        .from("ai_runs")
        .select("id, tool")
        .eq("user_id", userId)
        .contains("output", consultedByFilter(ref.kind, ref.id))
        .limit(20);
      if (consulted.error) {
        console.error("[ai/source-preview] consulted lookup failed:", consulted.error.code, consulted.error.message);
        return UNAVAILABLE();
      }
      runs = (consulted.data ?? []) as Array<{ tool?: unknown }>;
    }
    if (runs.length === 0) return NOT_FOUND();
    // Owner v3 (09 item 3): an individual (any practical viewer, fails closed) never gets the
    // text of an article or a principle his practical answers cited — 404, as if not cited.
    // What the library's own assistant cited is the separate library item: only those runs
    // count for him, so the library's per-account lock below still applies.
    const presentation = await readViewerPresentation(supabase, userId, entityFullAnswersOf);
    if (!sourcePreviewAllowedFor(runs, presentation)) return NOT_FOUND();
    if (presentation === "practical") runs = runs.filter((r) => isLibraryAiTool(r.tool));
    // N11: the per-account lock only when every run that cited it is the
    // library's own AI (the drafter / legal opinion preview skips it).
    if (!runs.some((r) => !isLibraryAiTool(r.tool))) {
      const locked = await libraryAccountGate();
      if (locked) return locked;
    }

    // Article and principle text is server-only (20260929_01): this read is the paywall.
    // O26 (batch l11): the probe below reuses these reads.
    const accessMemo = libraryAccessMemo(userId);
    const isSubscriber = await hasFullLibraryAccess(userId, accessMemo);

    if (ref.kind === "article") {
      const { data: a, error } = await serverOnly
        .schema("library")
        .from("articles")
        .select("id, number, number_text, status, text, original_text, law_slug")
        .eq("id", ref.id)
        .maybeSingle();
      if (error) {
        console.error("[ai/source-preview] article read failed:", error.code, error.message);
        return UNAVAILABLE();
      }
      if (!a) return NOT_FOUND();
      const slug = str((a as Row).law_slug);
      const [law, access] = await Promise.all([
        serverOnly.schema("library").from("laws").select("title, status, effective_date_hijri").eq("slug", slug).maybeSingle(),
        isSubscriber ? Promise.resolve(null) : checkLibraryAccess(userId, slug, 0, "laws", { memo: accessMemo }),
      ]);
      const entitled = isSubscriber || access?.isWhitelisted === true;
      const deviceRefused = entitled && (await enforceLibraryDevice(userId, isSubscriber)) !== null;
      const full = entitled && !deviceRefused;
      const { excerpt, truncated } = previewExcerpt(a as Row, full);
      const label = articleDisplayLabel((a as Row).number_text as string | null, (a as Row).number as number | null);
      return NextResponse.json(
        {
          kind: "article",
          id: ref.id,
          lawTitle: str(law.data?.title) || null,
          label: label || null,
          // The rows of a repealed law, or of one not yet in force, may read «active».
          status: (law.data?.status === "repealed" ? "repealed"
            : (a as Row).status !== "repealed" && law.data && startsLater(law.data) !== null ? "pending"
            : citedStatus((a as Row).status)) ?? null,
          excerpt,
          truncated,
          locked: !full,
          deviceRefused,
          url: `/laws/${apiSlug(slug)}#${encodeURIComponent(ref.id)}`,
        },
        { headers: NO_STORE },
      );
    }

    const { data: p, error } = await serverOnly
      .schema("library")
      .from("principles")
      .select("id, principle_number, issuing_body, text, collection_id")
      .eq("id", ref.id)
      .maybeSingle();
    if (error) {
      console.error("[ai/source-preview] principle read failed:", error.code, error.message);
      return UNAVAILABLE();
    }
    if (!p) return NOT_FOUND();
    const deviceRefused = isSubscriber && (await enforceLibraryDevice(userId, true)) !== null;
    const full = isSubscriber && !deviceRefused;
    const { excerpt, truncated } = previewExcerpt(p as Row, full);
    return NextResponse.json(
      {
        kind: "principle",
        id: ref.id,
        lawTitle: str((p as Row).issuing_body) || null,
        label: str((p as Row).principle_number) ? `مبدأ رقم ${str((p as Row).principle_number)}` : null,
        status: null,
        excerpt,
        truncated,
        locked: !full,
        deviceRefused,
        url: `/precedents/${apiSlug(str((p as Row).collection_id))}#${encodeURIComponent(ref.id)}`,
      },
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error("[ai/source-preview] threw:", err);
    return UNAVAILABLE();
  }
}
