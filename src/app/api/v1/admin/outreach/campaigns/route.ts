import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { buildParams, isCampaignTemplate, listTemplates, parseTemplate } from "@/lib/outreach/zernioOutreach";
import type { OutreachTemplate } from "@/lib/outreach/zernioOutreach";
import {
  OUTREACH_DEFAULT_DAILY_LIMIT,
  chunkIds,
  countByStatus,
  isMissingColumn,
  logOutreachDbError,
  outreachMediaPrefix,
  parseCampaignInput,
  partitionForCampaign,
  mayHaveGoneOut,
  retestCheck,
} from "@/lib/outreach/campaignCore";
import { sanitizeFilters } from "@/lib/outreach/filters";

/**
 * /api/v1/admin/outreach/campaigns — the lawyer WhatsApp campaigns.
 *
 * GET  → { campaigns: (campaign & { counts: Record<status, number> })[],
 *          sent24h, dailyLimit }, the latest 50. sent24h is outreach_sent_24h()
 *        — the distinct numbers outreach_claim_next counts against the daily
 *        limit (sent in the last 24 h, plus in-flight 'sending' rows); the page
 *        shows the room left before a create.
 * POST { name, templateName, templateLanguage, mapping: VarSource[],
 *        headerMediaUrl: string|null, contactIds: string[] (1..500),
 *        filters?: OutreachFilters }
 *      → 201 { campaign, skipped: { optedOut, alreadySent, missing } }
 *      The template is fetched again from Zernio (it must still be APPROVED
 *      and not AUTHENTICATION); the params are built per contact now, so the
 *      queue holds exactly what will be sent; opted-out contacts are dropped
 *      (and outreach_claim_next skips anyone who opts out later). A header
 *      link must be one of this page's own uploads. Contacts already sent this
 *      template (templates_sent, or a sending / sent / delivered / read message
 *      of it — review C3; there is no resend) are dropped too, and the ids are
 *      read 150 at a time (review M1). Nothing is sent here:
 *      the page sends one message at a time through …/[id]/send-next.
 *      Owner's note 4 (2026-12-08):
 *        dryRun: true → 200 { dryRun, eligible, skipped, retestOffer }: the
 *          very same checks and partition, nothing written — the page's
 *          confirmation shows THIS count, so it never says «١ بالضبط» for a
 *          contact the create would then refuse.
 *        retest: true → a super admin's deliberate re-test: every picked
 *          contact must be a TEST number (outreach_settings.test_phones, ≤ 5)
 *          and not opted out (retestCheck); those are not dropped as already
 *          sent, and the campaign is stored with retest = true, which
 *          outreach_claim_next checks again per send (20270101_10).
 *          retestOffer tells the page when to offer it (super admin, all the
 *          picked are test numbers, some already had the template).
 *      Owner's package 2026-12-07 §3 item 2:
 *        autoReplyTrack: "founder" | "library" | null → the campaign's own
 *          auto-reply (outreach_campaigns.auto_reply_track, 20270101_20);
 *          written only when chosen; before that migration the create
 *          retries without it (the reply then reads the template's name).
 *
 * outreach.manage; the create is audited (counts only — no names, no numbers).
 */

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const PAGE = 1000;
const MAX_PAGES = 40;

export async function GET() {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    const admin = await createServiceClient();
    const { data: campaigns, error } = await admin
      .from("outreach_campaigns")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) {
      logOutreachDbError("admin/outreach/campaigns GET", error);
      return NextResponse.json({ error: "تعذّر تحميل الحملات." }, { status: 500 });
    }
    const list = (campaigns ?? []) as Array<Record<string, unknown> & { id: string }>;
    const ids = list.map((c) => c.id);

    // Statuses of their messages, paged (PostgREST caps a page at 1000 rows).
    const statuses = new Map<string, { status: unknown }[]>();
    for (let page = 0; ids.length > 0 && page < MAX_PAGES; page++) {
      const { data: rows, error: rowsError } = await admin
        .from("outreach_messages")
        .select("id, campaign_id, status")
        .in("campaign_id", ids)
        .order("id", { ascending: true })
        .range(page * PAGE, page * PAGE + PAGE - 1);
      if (rowsError) {
        logOutreachDbError("admin/outreach/campaigns GET counts", rowsError);
        return NextResponse.json({ error: "تعذّر تحميل الحملات." }, { status: 500 });
      }
      for (const r of (rows ?? []) as { campaign_id: string; status: unknown }[]) {
        const bucket = statuses.get(r.campaign_id) ?? [];
        bucket.push({ status: r.status });
        statuses.set(r.campaign_id, bucket);
      }
      if ((rows ?? []).length < PAGE) break;
    }

    // Builder C's gap: the room left today, by the claim function's own count.
    const { data: sent, error: sentError } = await admin.rpc("outreach_sent_24h");
    const { data: settingsRow, error: settingsError } = await admin.from("outreach_settings").select("daily_limit").eq("id", 1).maybeSingle();
    if (sentError || settingsError) {
      logOutreachDbError("admin/outreach/campaigns GET room", sentError ?? settingsError);
      return NextResponse.json({ error: "تعذّر تحميل الحملات." }, { status: 500 });
    }
    const sent24h = Number(sent ?? 0);
    const dailyLimit = Number((settingsRow as { daily_limit?: unknown } | null)?.daily_limit ?? OUTREACH_DEFAULT_DAILY_LIMIT);
    const campaignsOut = list.map((c) => ({ ...c, counts: countByStatus(statuses.get(c.id) ?? []) }));

    return NextResponse.json({ campaigns: campaignsOut, sent24h, dailyLimit }, { headers: NO_STORE });
  } catch (err) {
    console.error("[admin/outreach/campaigns GET] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر تحميل الحملات." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const gate = await requireStaff("outreach.manage");
    if (!gate.ok) return gate.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 });
    }
    const parsed = parseCampaignInput(body, outreachMediaPrefix(process.env.NEXT_PUBLIC_SUPABASE_URL));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const input = parsed.value;

    // The template as Zernio has it now.
    const listed = await listTemplates({ env: process.env, fetchImpl: fetch });
    if (!listed.ok) {
      if (listed.unavailable) {
        return NextResponse.json({ error: "لم يُضبط حساب واتساب (Zernio) على الخادم بعد." }, { status: 503 });
      }
      console.error("[admin/outreach/campaigns POST] Zernio:", listed.error);
      return NextResponse.json({ error: "تعذّر التحقق من القالب لدى Zernio. أعد المحاولة." }, { status: 502 });
    }
    const template = listed.templates
      .map(parseTemplate)
      .find((t): t is OutreachTemplate => t !== null && t.name === input.templateName && t.language === input.templateLanguage);
    if (!template) {
      return NextResponse.json({ error: "القالب غير موجود أو لا يمكن إرساله من هذه الصفحة" }, { status: 400 });
    }
    if (!isCampaignTemplate(template)) {
      return NextResponse.json({ error: "القالب غير معتمد لإرسال الحملات" }, { status: 400 });
    }
    if (input.mapping.length !== template.paramCount) {
      return NextResponse.json({ error: `القالب يحتاج ${template.paramCount} متغيراً` }, { status: 400 });
    }
    if (input.headerMediaUrl && template.header?.format !== "IMAGE") {
      return NextResponse.json({ error: "هذا القالب لا يحمل صورة في رأسه" }, { status: 400 });
    }

    const admin = await createServiceClient();
    type Row = {
      id: string;
      phone_e164: string;
      full_name: string | null;
      city: string | null;
      office_name: string | null;
      opted_out_at: string | null;
      templates_sent: string[] | null;
    };
    // Review M1: the ids ride in the URL, so 150 at a time.
    const contacts: Row[] = [];
    const messaged = new Set<string>();
    for (const part of chunkIds(input.contactIds)) {
      const { data: rows, error: contactsError } = await admin
        .from("outreach_contacts")
        .select("id, phone_e164, full_name, city, office_name, opted_out_at, templates_sent")
        .in("id", part);
      if (contactsError) {
        logOutreachDbError("admin/outreach/campaigns POST contacts", contactsError);
        return NextResponse.json({ error: "تعذّر قراءة جهات الاتصال." }, { status: 500 });
      }
      contacts.push(...((rows ?? []) as Row[]));
      // Review C3 + M3: who already has this template on its way, delivered,
      // or tried with an unknown outcome (outreach_claim_next's rule).
      const { data: past, error: pastError } = await admin
        .from("outreach_messages")
        .select("contact_id, status, error")
        .in("contact_id", part)
        .eq("template_name", template.name);
      if (pastError) {
        logOutreachDbError("admin/outreach/campaigns POST past messages", pastError);
        return NextResponse.json({ error: "تعذّر قراءة جهات الاتصال." }, { status: 500 });
      }
      for (const m of (past ?? []) as { contact_id: string; status: string; error: string | null }[]) {
        if (mayHaveGoneOut(m.status, m.error)) messaged.add(m.contact_id);
      }
    }
    // Owner's note 4: the server's own test list — for a re-test, and for the
    // preview's offer of one. Missing column (20270101_10 not run) → null.
    let testPhones: string[] | null = null;
    if (input.retest || input.dryRun) {
      const { data: s, error: sError } = await admin.from("outreach_settings").select("test_phones").eq("id", 1).maybeSingle();
      if (sError && !isMissingColumn(sError)) {
        logOutreachDbError("admin/outreach/campaigns POST test phones", sError);
        if (input.retest) return NextResponse.json({ error: "تعذّر قراءة الإعدادات." }, { status: 500 });
      }
      const list = (s as { test_phones?: unknown } | null)?.test_phones;
      testPhones = sError ? null : Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
    }
    let resendTo: Set<string> | null = null;
    if (input.retest) {
      const check = retestCheck({ role: gate.role, testPhones, contacts, requested: input.contactIds.length });
      if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });
      resendTo = check.phones;
    }

    const { eligible, optedOut, alreadySent } = partitionForCampaign(contacts, template.name, messaged, resendTo);
    const skipped = { optedOut, alreadySent, missing: input.contactIds.length - contacts.length };
    if (eligible.length === 0 && !input.dryRun) {
      return NextResponse.json(
        { error: "لا توجد جهة صالحة للإرسال بين المختارين (أوقفوا الرسائل، أو وصلهم هذا القالب من قبل، أو حُذفوا)" },
        { status: 400 },
      );
    }

    const messages: { contact_id: string; phone_e164: string; template_name: string; params: string[] }[] = [];
    for (const c of eligible) {
      const params = buildParams(template, input.mapping, c);
      if (!Array.isArray(params)) return NextResponse.json({ error: params.error }, { status: 400 });
      messages.push({ contact_id: c.id, phone_e164: c.phone_e164, template_name: template.name, params });
    }

    if (input.dryRun) {
      const retestOffer =
        !input.retest && alreadySent > 0 && retestCheck({ role: gate.role, testPhones, contacts, requested: input.contactIds.length }).ok;
      return NextResponse.json(
        { dryRun: true, eligible: messages.length, skipped, retest: input.retest, retestOffer },
        { headers: NO_STORE },
      );
    }

    const row = {
      name: input.name,
      template_name: template.name,
      template_language: template.language,
      template_category: template.category || null,
      header_format: template.header?.format ?? null,
      header_media_url: input.headerMediaUrl,
      variable_mapping: input.mapping,
      body_preview: template.body.text,
      filters: input.filters ? sanitizeFilters(input.filters) : null,
      status: "ready",
      total: messages.length,
      created_by: gate.userId,
      // only for a re-test: a normal create never names the column (safe before 20270101_10)
      ...(input.retest ? { retest: true } : {}),
    };
    // §3 item 2: the campaign's own auto-reply, only when chosen (the column is 20270101_20's)
    let { data: campaign, error: campaignError } = await admin
      .from("outreach_campaigns")
      .insert({ ...row, ...(input.autoReplyTrack ? { auto_reply_track: input.autoReplyTrack } : {}) })
      .select("*")
      .single();
    if (isMissingColumn(campaignError) && input.autoReplyTrack) {
      // before 20270101_20: the campaign lands without it (the reply then reads the template's name)
      ({ data: campaign, error: campaignError } = await admin.from("outreach_campaigns").insert(row).select("*").single());
    }
    if (campaignError || !campaign) {
      logOutreachDbError("admin/outreach/campaigns POST insert", campaignError);
      return NextResponse.json({ error: "تعذّر إنشاء الحملة." }, { status: 500 });
    }
    const campaignId = (campaign as { id: string }).id;

    const { error: queueError } = await admin
      .from("outreach_messages")
      .insert(messages.map((m) => ({ ...m, campaign_id: campaignId })));
    if (queueError) {
      logOutreachDbError("admin/outreach/campaigns POST queue", queueError);
      // No half-built campaign: its queue did not land, so it goes too.
      await admin.from("outreach_campaigns").delete().eq("id", campaignId);
      return NextResponse.json({ error: "تعذّر إنشاء الحملة." }, { status: 500 });
    }

    await logAdminAction({
      actorId: gate.userId,
      action: "outreach_campaign_created",
      targetType: "outreach_campaign",
      targetId: campaignId,
      after: {
        name: input.name,
        template: template.name,
        language: template.language,
        total: messages.length,
        header_image: input.headerMediaUrl !== null,
        skipped_opted_out: skipped.optedOut,
        skipped_already_sent: skipped.alreadySent,
        skipped_missing: skipped.missing,
        retest: input.retest,
        auto_reply_track: input.autoReplyTrack,
      },
    });

    return NextResponse.json({ campaign, skipped }, { status: 201 });
  } catch (err) {
    console.error("[admin/outreach/campaigns POST] unexpected:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: "تعذّر إنشاء الحملة." }, { status: 500 });
  }
}
