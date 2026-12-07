"use client";

import { useEffect, useState, useCallback } from "react";
import { DownloadSimple } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { uploadDocumentFile } from "@/lib/services/documentService";
import type { OrderAttachment } from "@/lib/services/orderIntake";
import { validateUploadFile } from "@/lib/services/fileValidation";
import { buildOrderPrompt } from "@/lib/services/orderPrompt";
import PastedContractBlock from "@/components/orders/PastedContractBlock";
import { ReceiptPanel } from "./_components/ReceiptPanel";
import OpenRequestPublishBox from "./_components/OpenRequestPublishBox";
import PendingOrderCancelBox from "./_components/PendingOrderCancelBox";
import { uploadErrorMessage } from "./_errorCopy";
import { orderReference, matchesOrderReference } from "@/lib/services/orderReference";
import { estimateLineAr } from "@/lib/services/estimateLine";
import TestAccountBadge from "@/components/ui/TestAccountBadge";
import { isTestMetadata } from "@/lib/testAccounts/testRow";
import { baseAccountTypeLabelAr } from "@/lib/admin/accountTypeConvert";

interface AdminOrder {
  id: string; title: string; description: string; status: string;
  created_at: string; metadata: Record<string, unknown>;
  /** The service_requests.payment column (the list route selects every column); read by the cancel box (l16 D-04). */
  payment?: unknown;
  // Owner ٢٣ (20261127_70): the row's own columns, read by the publish box.
  // Absent until that SQL has run — the box then shows «غير منشور».
  type?: string;
  city?: string | null;
  public_summary?: string | null;
  marketplace_published_at?: string | null;
  marketplace_category?: string | null;
  /** l24 (owner item ١٤): account_type_label names the practice kind / provider sub-type. */
  profile: { display_name?: string; email?: string; phone?: string; user_type?: string; account_type_label?: string } | null;
  /**
   * The registered entity behind a CORPORATE order — null for every individual
   * one, and for a company whose business_profiles row does not exist yet.
   *
   * Added 2026-08-27, when a corporate account gained the ability to file
   * through the same three-step form as an individual. Before it, all a
   * fulfilment officer had was a trading name and a badge; an إنذار or a وكالة
   * is issued in the name of the registered entity, by its ممثل نظامي, quoting
   * the CR — and all three were already on file (owner item ٧), just never put
   * in front of the person doing the work.
   *
   * Every field is optional at runtime whatever its declared type says: a row
   * created before 20260826 has no legal representative and cannot have one
   * recovered, because no form ever asked. Render nothing for an absent field.
   */
  entity: {
    company_name_ar?: string;
    cr_number?: string | null;
    legal_rep_name?: string | null;
    legal_rep_capacity?: string | null;
  } | null;
  // Owner item ١٣ — who this order was routed to. Resolved by the LIST route
  // (never here), because `assigned_to` is a bare UUID on the row and printing
  // it would tell an admin nothing. `null` = nobody has been given it yet,
  // which is a state the queue has to be able to show and filter on.
  assignee: { id: string; name: string } | null;
  // Task 7 — the latest `notification.whatsapp_*` event recorded for this
  // ORDER (see GET /api/v1/admin/service-orders), or null when nothing was
  // ever recorded. `status` is the raw suffix off the event name.
  //
  // Two different writers land in this one namespace, and the list route
  // returns whichever is newest without distinguishing them (its own doc
  // predates the second writer and still describes only the first):
  //   - n8n, through the callback route — sent | failed | read. A RECEIPT:
  //     evidence about the message itself.
  //   - this app, through the admin PATCH route — the DISPATCH_* suffixes
  //     below. An ATTEMPT: evidence about whether we managed to hand the
  //     message to n8n at all, which is the one thing a receipt can never
  //     tell us. Written only on the deliver/resend paths.
  // whatsappNoticeState() below is where the two are told apart.
  //
  // It says nothing about WHICH outbound message it answers: the callback body
  // (src/app/api/v1/n8n/callback/route.ts:25) carries only orderId/channel/
  // status, and `request_events` has no metadata column to hold more. Every
  // order also gets an intake dispatch at creation
  // (`service_request.created` → /new-request, src/app/api/v1/service-requests/
  // route.ts), so the latest row here is very often the confirmation of the
  // INTAKE message, not the delivery one. Never attribute it to a specific
  // message without comparing its timestamp — see whatsappNoticeState().
  whatsappNotice: { status: string; at: string } | null;
}

/**
 * The three `notification.whatsapp_*` suffixes THIS APP writes, as opposed to
 * the sent | failed | read that n8n reports back. Mirrors the constants in
 * src/app/api/v1/admin/service-orders/[id]/route.ts, which is the only writer
 * — change one, change the other. They are deliberately in the same namespace
 * n8n's receipts use, because the list route surfaces exactly one «latest
 * whatsapp event» per order and the newest fact about the notice is the one
 * worth showing, whichever side produced it.
 */
const DISPATCH_OK = "dispatched";
const DISPATCH_FAILED = "dispatch_failed";
const DISPATCH_NOT_CONFIGURED = "not_configured";

// `draft` and `pending_payment` are not decoration: both are reachable states
// for an ai_workspace order. `pending_payment` is what the client consultation
// flow writes on the AI path, and `draft` is accepted verbatim by the POST
// allow-list — the full producer audit is in
// src/lib/services/orderTransitions.ts:24-40. Until they had chips of their
// own an admin could only reach them through «الكل», mixed in with every
// delivered and cancelled order. Ordered by the lifecycle, not alphabetically.
const STATUSES = [
  { key: "", label: "الكل" },
  { key: "draft", label: "مسودة" },
  { key: "pending_payment", label: "بانتظار السداد" },
  { key: "pending_assignment", label: "جديدة" },
  // l21 (owner v4.5 file 03 §2): the LAWYER30 free memo, written by the team (20261220_20)
  { key: "pending_manual_fulfillment", label: "مذكرة LAWYER30 المجانية" },
  { key: "in_review", label: "قيد التنفيذ" },
  { key: "completed", label: "مُسلّمة" },
  { key: "cancelled", label: "ملغاة" },
];

// Task 5 — account-type badge, keyed by profiles.user_type. Every key here
// matches a value in the CHECK constraint at
// supabase/migrations/20260603_phase1_001_profiles.sql:32-35, with ONE
// deliberate exception: `guest`, which no profiles row can ever hold (the
// list route synthesizes it for a null requester_user_id — an
// unauthenticated lead never got a profile at all). `admin` is the only real
// constraint value left unmapped, deliberately: nothing in the schema stops
// an account with user_type 'admin' from placing an order, but this queue
// has no reason to name that case, and an unmapped user_type simply renders
// no badge — see the `ACCOUNT_BADGE[...]` guard below — never an empty grey
// pill.
//
// `provider` (owner س٦: «شارة ملونة وموحدة لـ provider — 🟣 مزوّد خدمة») is
// fuchsia rather than violet or purple. violet-500 is already spent on TWO
// types, government and ngo, and Tailwind's purple-500 sits close enough to
// violet-500 that a provider would read at a glance as a third
// government-ish account. fuchsia-500 stays inside the 🟣 family the owner
// asked for and is plainly distinguishable from both.
const ACCOUNT_BADGE: Record<string, { label: string; cls: string }> = {
  // l24 (owner item ١٤): the lawyer / provider label is the row's
  // account_type_label (accountBadgeLabel below); these two are the fallback
  // when the kind could not be read — never «محامٍ» for a consultant.
  lawyer:     { label: baseAccountTypeLabelAr("lawyer"), cls: "bg-emerald-500/10 text-emerald-500" },
  firm:       { label: "مكتب محاماة",  cls: "bg-emerald-500/10 text-emerald-500" },
  individual: { label: "عميل فرد",     cls: "bg-sky-500/10 text-sky-500" },
  corporate:  { label: "منشأة تجارية", cls: "bg-amber-500/10 text-amber-600" },
  micro:      { label: "منشأة صغيرة",  cls: "bg-amber-500/10 text-amber-600" },
  provider:   { label: "مزوّد خدمة",   cls: "bg-fuchsia-500/10 text-fuchsia-500" },
  government: { label: "جهة حكومية",   cls: "bg-violet-500/10 text-violet-500" },
  ngo:        { label: "جهة غير ربحية", cls: "bg-violet-500/10 text-violet-500" },
  guest:      { label: "زائر غير مسجَّل", cls: "bg-slate-500/10 text-slate-500" },
};

/** The badge text: the server's kind-aware label for a lawyer / provider, else the map's. */
function accountBadgeLabel(profile: { user_type?: string; account_type_label?: string }): string {
  const t = profile.user_type ?? "";
  if ((t === "lawyer" || t === "provider") && profile.account_type_label) return profile.account_type_label;
  return ACCOUNT_BADGE[t]?.label ?? "";
}

/**
 * business_profiles.legal_rep_capacity → Arabic. The six values are the CHECK
 * list in 20260826_corporate_identity_persisted.sql and the picker in
 * src/app/register/client/components/_corporateIdentity.ts; an unrecognised
 * value (or NULL, which is what every pre-20260826 row carries) resolves to ""
 * and the card prints no capacity rather than a raw English word.
 */
const LEGAL_REP_CAPACITY_AR: Record<string, string> = {
  owner: "مالك",
  partner: "شريك",
  manager: "مدير",
  authorized_signatory: "مفوّض بالتوقيع",
  legal_counsel: "مستشار قانوني",
  other: "صفة أخرى",
};

const SERVICE_BADGE: Record<string, string> = {
  draft: "الصائغ", contracts: "العقود", wargaming: "المحاكاة", legal_opinion: "الرأي الفصل",
  // /ai/brief-check (owner decision Q77) — type `ai_draft`, told apart from a
  // drafting order only by `metadata.service`; see src/lib/services/briefReviewOrder.ts.
  brief_review: "مراجعة مذكرة",
};

/**
 * Task 5 (owner س٥) — is this one attachment the «المذكرة المراد نقضها», as
 * opposed to an ordinary case file?
 *
 * The only evidence is `metadata.intake.memoAttachmentIds`: the documentIds
 * the client tagged through wargaming's memo-specific dropzone, NOT "any file
 * on the order". It is written by buildIntake() in
 * src/app/ai/wargaming/page.tsx:922-923 and normalised by
 * src/lib/services/orderIntake.wargaming.ts:80-81.
 *
 * It is ABSENT — and this returns false for every attachment, so nothing is
 * badged — in three ordinary cases, none of them a fault:
 *   1. every non-wargaming order (draft, contracts, legal_opinion);
 *   2. every wargaming order placed before commit 7b5480b added the control;
 *   3. a wargaming order whose client typed the memo into `memoText` instead
 *      of uploading it — there is genuinely no memo FILE to badge.
 * Badging an unrelated case file would be worse than badging nothing, so the
 * absent case fails closed rather than guessing.
 *
 * String(v) on both sides, never `typeof v === "string"`: these ids trace to
 * attachments.id, a Postgres bigserial that PostgREST serialises as a JSON
 * NUMBER — see documentIdStr() in src/lib/services/orderIntake.ts:78-82 and
 * the test that pins the numeric case at
 * src/lib/services/orderIntake.wargaming.test.ts:88-98. A `typeof` guard here
 * would silently un-badge every real memo while tsc and the suite stayed green.
 *
 * Twin of the identical function in
 * src/app/ai/orders/[id]/_components/OrderSummary.tsx, which shows the same
 * badge to the client. Duplicated on purpose — but note the reason changed:
 * intakeValues.ts is no longer client-page-local (it moved to
 * src/lib/services/intakeValues.ts so this panel's buildOrderPrompt could reach
 * its Arabic labels). It still is not the right home for this: that module maps
 * intake KEYS to labels and stored VALUES to Arabic, whereas this matches an
 * attachment id against a list. Six lines did not justify a third module.
 * Change one, change the other.
 */
function isMemoAttachment(intake: Record<string, unknown> | undefined, documentId: string): boolean {
  if (!documentId) return false;
  const raw = intake?.memoAttachmentIds;
  if (!Array.isArray(raw)) return false;
  return raw.some((v) => String(v) === documentId);
}

/**
 * Task 7 (owner س١١) — the ISO instant the deliverable was written, i.e. the
 * moment the ONLY client notice an admin action ever dispatches was triggered
 * (`metadata.deliverable.deliveredAt`, written at
 * src/app/api/v1/admin/service-orders/[id]/route.ts on the deliver branch).
 *
 * A `typeof === "string"` guard is safe HERE — unlike the attachments.id case
 * further down this file, where a bigserial arriving as a JSON number would
 * silently drop a control. This value is only ever the ISO string that route
 * writes, and anything unexpected falls back to "", which forces the
 * no-claim state below. Understating is the safe direction; there is no
 * control to lose.
 */
function deliveredAtOf(order: AdminOrder): string {
  const deliverable = (order.metadata?.deliverable ?? null) as { deliveredAt?: unknown } | null;
  return typeof deliverable?.deliveredAt === "string" ? deliverable.deliveredAt : "";
}

/**
 * Did the admin ask for a WhatsApp notice when they delivered? Written by the
 * deliver branch from the «إرسال إشعار وتسليم المستند للموكل عبر الواتساب»
 * toggle (owner's silent-delivery request).
 *
 * Defaults to TRUE when the key is absent, which covers every order delivered
 * before the toggle existed: those all dispatched. Only an explicit `false`
 * means the admin chose to deliver silently — anything else is read as "a
 * notice was meant to go out", so a malformed value can never invent a
 * suppression that did not happen.
 */
function whatsappNotifiedOf(order: AdminOrder): boolean {
  const deliverable = (order.metadata?.deliverable ?? null) as { whatsappNotified?: unknown } | null;
  return deliverable?.whatsappNotified !== false;
}

function formatNoticeAt(at: string): string {
  const ms = Date.parse(at);
  return Number.isNaN(ms) ? "" : new Date(ms).toLocaleString("ar-SA");
}

/**
 * Task 7 (owner س١١) — the honest states of the client's WhatsApp notice **for
 * the delivery message, and only that message**.
 *
 * The ONLY evidence this app ever has is the n8n callback
 * (`src/app/api/v1/n8n/callback/route.ts`) writing a
 * `notification.whatsapp_<status>` row into `request_events`. There is no
 * delivery receipt anywhere else in the system.
 *
 * That callback cannot say which outbound message it answers — its body is
 * orderId/channel/status and `request_events` has no metadata column — while
 * EVERY order already got an earlier dispatch at intake
 * (`service_request.created` → /new-request). So "the newest
 * notification.whatsapp_sent for this order" is NOT evidence that the delivery
 * notice landed: on the ordinary timeline (order created 10:00, intake
 * callback lands, admin delivers 14:00, the /request-completed callback never
 * arrives) it is the intake confirmation, four hours stale. Rendering it as a
 * green ✓ under a delivered order claims the client was told the document is
 * ready when the client may have heard nothing about it. Hence `deliveredAt`:
 * only a callback that POSTDATES the deliverable can be about it. Clock skew
 * between the app server and Postgres can only push a genuine confirmation
 * into the no-claim state, never the reverse.
 *
 * The no-claim state is the important one and is deliberately NOT dressed up
 * as success. No callback can mean `N8N_WEBHOOK_SECRET` is unset (the callback
 * fails closed and 401s every call — which is the state on the server today),
 * or `N8N_WEBHOOK_BASE_URL` is unset (no outbound call is made at all), or n8n
 * is down, or the workflow never ran, or its 5s webhook timeout fired. In
 * every one of those cases the client may have received nothing, so the copy
 * must claim nothing — and the hint must say which of those it is looking at
 * rather than asserting "nothing arrived" over the top of a stale row that
 * did.
 *
 * `read` collapses into the same copy as `sent`: a read receipt entails the
 * message was sent, so «تم إرسال إشعار الواتساب» is true for it, and inventing
 * a stronger "the client opened it" claim would outrun what a WhatsApp read
 * receipt actually proves. Any other suffix falls through to the no-claim
 * state on purpose: understating is the safe direction.
 *
 * ── What this app now records itself ──────────────────────────────────────
 *
 * Everything above is about a RECEIPT, and a receipt only exists if n8n was
 * reached in the first place. dispatchToN8n() never throws: an unreachable
 * host, a 500, or an unset base URL all return `{ delivered: false }` and the
 * order still goes `completed` with a 200 to the admin. Until the deliver
 * path started recording that boolean, "we never managed to send it" and "n8n
 * has not reported back yet" were the same empty state on this card — the
 * admin saw a delivered order and no reason to look further.
 *
 * So the three DISPATCH_* suffixes are checked FIRST, and only when they
 * postdate the deliverable. They are the newer and more specific fact: they
 * are written by the delivery itself, whereas the newest receipt may still be
 * the intake one from hours earlier. A receipt that arrives afterwards is
 * newer again and wins on its own — the list route hands over whichever event
 * is latest, so a real `sent` callback replaces `dispatched` without any
 * precedence rule needed here.
 *
 * `notified` is the last word only when no dispatch event postdates the
 * delivery, and that ordering is the whole rule: an admin who delivers
 * silently and then presses «إعادة إرسال إشعار الواتساب» leaves the flag at
 * `false` forever, so the flag alone would keep claiming nothing was sent
 * after a resend that plainly was.
 */
function whatsappNoticeState(
  notice: AdminOrder["whatsappNotice"],
  deliveredAt: string,
  notified: boolean,
): { label: string; hint: string; tone: "ok" | "failed" | "unknown"; at: string } {
  const UNKNOWN_LABEL = "لم يصل تأكيد الإرسال بعد";
  const unknown = (hint: string) => ({ label: UNKNOWN_LABEL, hint, tone: "unknown" as const, at: "" });

  const noticeMs = notice ? Date.parse(notice.at) : Number.NaN;
  const deliveredMs = Date.parse(deliveredAt);
  // A dispatch attempt is only about THIS delivery when it postdates it — the
  // same test the receipt branches use further down, for the same reason.
  const attemptIsCurrent =
    !Number.isNaN(noticeMs) && !Number.isNaN(deliveredMs) && noticeMs >= deliveredMs;

  if (notice && attemptIsCurrent) {
    if (notice.status === DISPATCH_FAILED) {
      return {
        label: "⚠️ تعذّر تسليم الإشعار إلى n8n",
        hint: "لم يقبل خادم n8n طلب الإرسال — تعذّر الوصول إليه أو ردّ بخطأ — فلم تُرسل الرسالة إلى العميل أصلًا. أعد المحاولة بزر «إعادة إرسال إشعار الواتساب».",
        tone: "failed",
        at: notice.at,
      };
    }
    if (notice.status === DISPATCH_NOT_CONFIGURED) {
      return {
        label: "قناة الواتساب غير مفعّلة على الخادم",
        hint: "لم يُضبط عنوان n8n على الخادم، فلم يُرسل أي إشعار واتساب لهذا الطلب ولم يُحاول إرساله. المستند مُسلّم في حساب العميل، لكن أبلغ المسؤول التقني لتفعيل القناة.",
        tone: "unknown",
        at: notice.at,
      };
    }
    if (notice.status === DISPATCH_OK) {
      return unknown(
        "استلمت n8n طلب الإرسال بنجاح، لكنها لم تُبلّغ بعد بوصول الرسالة إلى واتساب العميل.",
      );
    }
  }

  // The admin chose to deliver silently and nothing has been dispatched
  // since. Says so plainly instead of borrowing the "no confirmation"
  // wording below, which would report a deliberate choice as a fault.
  if (!notified) {
    return unknown(
      "سُلّم المستند دون إشعار واتساب بناءً على اختيار الإدارة عند التسليم. لإرساله الآن استخدم زر «إعادة إرسال إشعار الواتساب».",
    );
  }

  // (a) nothing ever reported back. «بعد» on its own reads as "it will arrive
  // shortly"; it might never arrive, so say what the absence actually means.
  if (!notice) {
    return unknown(
      "لم يصل من n8n أي تأكيد لهذا الطلب — قد لا يكون إشعار التسليم قد أُرسل أصلًا، وقد لا يكون العميل قد استلم شيئًا.",
    );
  }

  // (b) a status this panel cannot interpret — an n8n suffix outside sent |
  // failed | read, or a dispatch attempt that did NOT postdate the delivery
  // (it belongs to an earlier one).
  if (notice.status !== "sent" && notice.status !== "read" && notice.status !== "failed") {
    return unknown(
      "آخر ما سُجّل لهذا الطلب حالة غير معروفة لهذه اللوحة، فلا يمكن اعتباره تأكيدًا لوصول إشعار التسليم.",
    );
  }

  // (c) one of the two instants is missing or unparseable, so the confirmation
  // cannot be placed before or after the delivery.
  if (Number.isNaN(noticeMs) || Number.isNaN(deliveredMs)) {
    return unknown(
      "وصل تأكيد من n8n لهذا الطلب لكن تعذّر مقارنة وقته بوقت التسليم، فلا يمكن اعتباره تأكيدًا لوصول إشعار التسليم.",
    );
  }

  // (d) the confirmation predates the deliverable — it answers an earlier
  // message (the intake notice), never the delivery one.
  if (noticeMs < deliveredMs) {
    return unknown(
      `آخر تأكيد من n8n لهذا الطلب مؤرَّخ ${formatNoticeAt(notice.at)}، أي قبل تسليم المستند، فهو يخصّ إشعارًا سابقًا لا إشعار التسليم. لم يصل أي تأكيد بعد التسليم.`,
    );
  }

  // The confirmation postdates the deliverable: it is about the delivery notice.
  return notice.status === "failed"
    ? { label: "⚠️ تعذّر إرسال إشعار الواتساب", hint: "", tone: "failed", at: notice.at }
    : { label: "📱 تم إرسال إشعار الواتساب ✓", hint: "", tone: "ok", at: notice.at };
}

function WhatsappNoticeBox(
  { notice, deliveredAt, notified, isDark, onResend, busy }:
  {
    notice: AdminOrder["whatsappNotice"]; deliveredAt: string; notified: boolean;
    isDark: boolean; onResend: () => void; busy: boolean;
  },
) {
  const { label, hint, tone, at } = whatsappNoticeState(notice, deliveredAt, notified);
  // The unknown state is neutral zinc, never green: it must not read as a
  // successful send at a glance.
  const cls =
    tone === "ok"
      ? isDark ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300" : "border-emerald-600/20 bg-emerald-50 text-emerald-700"
      : tone === "failed"
        ? isDark ? "border-red-500/25 bg-red-500/10 text-red-400" : "border-red-500/20 bg-red-50 text-red-600"
        : isDark ? "border-white/10 bg-white/[0.03] text-zinc-400" : "border-zinc-200 bg-zinc-50 text-zinc-500";

  return (
    <div className={`rounded-xl border px-3 py-2 ${cls}`}>
      {/* Names which message the box is about, so the label underneath cannot
          be read as "the client was told something at some point". It states
          what is being reported on, not that anything was sent. */}
      <p className="text-[10px] font-semibold opacity-70">حالة إشعار الواتساب الخاص بتسليم المستند</p>
      <p className="mt-1 text-[11px] font-bold">{label}</p>
      {hint && <p className="mt-1 text-[10px] leading-[1.8] opacity-80">{hint}</p>}
      {/* Only ever the timestamp of a confirmation that actually answers the
          delivery notice — `at` is "" in every no-claim state, so a stale
          intake confirmation never prints a date under «لم يصل تأكيد الإرسال
          بعد», where it would read as the time that non-event happened. */}
      {at && <p className="mt-1 text-[10px] opacity-70">{formatNoticeAt(at)}</p>}
      {/* The owner's manual retry. Offered in EVERY state, not only the failed
          one: the no-claim states are exactly the ones where nobody can tell
          whether the client heard anything, so that is when an admin most
          needs to be able to send it again. Re-sending a notice that did
          arrive costs the client one duplicate message; leaving them
          uninformed costs them the document. n8n can tell the two messages
          apart by the `notificationKind`/`messageId` this route puts in the
          payload. */}
      <button type="button" disabled={busy} onClick={onResend}
        className={`mt-2 rounded-lg border px-2.5 py-1 text-[10px] font-bold disabled:opacity-40 ${
          isDark ? "border-white/15 text-zinc-300" : "border-zinc-300 text-zinc-600"}`}>
        🔄 إعادة إرسال إشعار الواتساب
      </button>
    </div>
  );
}

/**
 * Keep the order whose panel is open in the list even when the refetch that
 * follows an action no longer returns it.
 *
 * This is what made «استلام» look broken on the «جديدة» tab. load() fetches
 * `?status=<chip>`, the list route turns that into `.eq("status", …)`, and a
 * claim moves the row to `in_review` — so the claimed order stops matching the
 * very filter that was showing it. Nothing about the panel state was wrong:
 * the card it lived inside vanished from `orders.map`, taking the upload field
 * the admin pressed استلام to reach with it. Keeping `keepOpen` on the panel
 * could not survive a card that no longer renders.
 *
 * `kept` carries the row as the PATCH handler returned it, so the panel
 * re-renders in its NEW status (the deliver form) rather than the pre-claim
 * snapshot. Slotted back in by `created_at` — the list route's own sort key —
 * instead of prepended, so the card does not jump to the top of the queue
 * under the admin's cursor mid-action.
 */
function mergeKeptOrder(next: AdminOrder[], kept: AdminOrder | null): AdminOrder[] {
  if (!kept || next.some((o) => o.id === kept.id)) return next;
  const keptMs = Date.parse(kept.created_at);
  const at = next.findIndex((o) => Date.parse(o.created_at) < keptMs);
  const merged = [...next];
  merged.splice(at === -1 ? merged.length : at, 0, kept);
  return merged;
}

/**
 * Does this order match what support typed in the search box? An order number
 * quoted over WhatsApp is the whole reason the box exists, so `id` is matched
 * as a substring: the client is reading a UUID aloud and will very often hand
 * over only its first block.
 *
 * Client-side over the loaded page, NOT a query param: the list route belongs
 * to another change and takes no search argument. That caps the reach at the
 * 200 rows it returns — enough for the queue as it stands, and the status
 * chips narrow it further before this ever runs.
 */
/**
 * How many times the client rewrote the brief after submitting it (owner item
 * ٥). `metadata.editHistory` is append-only and holds the PREVIOUS text of
 * each edit, so its length is the number of edits — the current description is
 * not in it.
 */
function editCountOf(o: AdminOrder): number {
  const raw = (o.metadata as Record<string, unknown> | undefined)?.editHistory;
  return Array.isArray(raw) ? raw.length : 0;
}

function matchesSearch(o: AdminOrder, needle: string): boolean {
  if (!needle) return true;
  const q = needle.trim().toLowerCase();
  if (!q) return true;
  return (
    // Owner item ٤ — the client now reads «ORD-8F14E4» off their order page,
    // so support typing exactly that has to land on this row. The raw-substring
    // test stays beside it: older WhatsApp threads still quote the bare
    // «8f14e45f» form and full UUIDs still get pasted.
    matchesOrderReference(o.id, needle) ||
    o.id.toLowerCase().includes(q) ||
    (o.profile?.display_name ?? "").toLowerCase().includes(q) ||
    // A corporate order is found by the company's registered name or its
    // commercial registration number, not only by whatever trading name the
    // account happens to carry — an officer chasing an إنذار has the CR in
    // front of them, on the client's own paperwork.
    (o.entity?.company_name_ar ?? "").toLowerCase().includes(q) ||
    (o.entity?.cr_number ?? "").toLowerCase().includes(q) ||
    (o.title ?? "").toLowerCase().includes(q)
  );
}

/**
 * Arabic-Indic digits, for the counts printed inside Arabic copy. Every other
 * number on this screen already arrives in them — the dates through
 * toLocaleDateString("ar-SA"), the size cap as the literal «٢٠ ميجابايت» — so
 * a Latin «2/2» in the middle of «طلب تعديل» would be the only Western
 * numeral on the page.
 */
function arDigits(n: number): string {
  return n.toLocaleString("ar-SA");
}

/**
 * One entry of `metadata.revisions`, after normalisation. `index` here is
 * THIS file's own 1-based numbering, derived from position — not the stored
 * `index` field, which is deliberately not read. See revisionsOf().
 */
interface OrderRevision { index: number; notes: string; requestedAt: string }

/**
 * The revision requests a client filed against an order, read out of
 * `metadata.revisions`.
 *
 * A revision request sends the order BACK to `in_review` and appends an entry
 * here. It deliberately adds NO new status value — that would need a
 * CHECK-constraint migration — which is exactly why this array has to be
 * surfaced: `status` alone cannot tell an admin whether an in_review order is
 * fresh work or work the client sent back, and the second kind is work the
 * team already thought it had finished.
 *
 * Read defensively. This key is written by another route, is absent on every
 * order placed before the flow shipped, and lives in plain jsonb — nothing in
 * the schema constrains its shape. Each rule below is chosen so the queue can
 * neither crash nor under-report work the team still owes:
 *   - not an array (absent, null, an object, a string) → no revisions, no
 *     marker, no throw. This is the ordinary case for most of the queue.
 *   - an entry that is not a non-null object → dropped. It carries neither a
 *     note to show nor an instant to date, so there is nothing to render for
 *     it, and counting it would inflate «٢/٢» with a phantom request.
 *   - `index` is IGNORED and the number printed is the entry's own 1-based
 *     position among the kept entries. The stored field is not read at all,
 *     even when it is a perfectly good number, because nothing states its
 *     base: a 0-based producer would put `index: 0` on the first request and
 *     `index: 1` on the second, and an order with two revisions would then be
 *     marked «طلب تعديل ١/٢» — no crash, just the wrong number on the one
 *     marker whose entire job is telling the team how much work it owes.
 *     Position is derived from data this file controls, is 1-based by
 *     construction, and always agrees with the total. If the revision flow
 *     ever needs the admin to see ITS numbering, it has to state the base
 *     first.
 *   - a non-string `notes` → "". The marker then still reports the count and
 *     the date — the fact the team needs is that the client asked again — and
 *     says plainly that no detail was written, instead of rendering
 *     "undefined" as if the client had typed it.
 */
function revisionsOf(order: AdminOrder): OrderRevision[] {
  const raw = order.metadata?.revisions;
  if (!Array.isArray(raw)) return [];
  const out: OrderRevision[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const e = entry as { notes?: unknown; requestedAt?: unknown };
    out.push({
      index: out.length + 1,
      notes: typeof e.notes === "string" ? e.notes.trim() : "",
      requestedAt: typeof e.requestedAt === "string" ? e.requestedAt : "",
    });
  }
  return out;
}

function hasRevisions(order: AdminOrder): boolean {
  return revisionsOf(order).length > 0;
}

/**
 * «طلب تعديل ٢/٢» — which request this is, out of how many the client has
 * filed. Because revisionsOf() numbers by position, the two arguments are
 * equal at every call site TODAY; they are still two arguments so that a
 * revision flow which later publishes a trustworthy numbering (or an
 * allowance) changes this function and nothing else.
 *
 * Note what the second number is NOT: a quota. No cap is hard-coded here —
 * the allowance belongs to the revision flow, and a literal «٢» in this file
 * would go stale the moment that flow changed its mind, while still looking
 * authoritative on the card.
 */
function revisionCountLabel(latestIndex: number, total: number): string {
  return `${arDigits(latestIndex)}/${arDigits(total)}`;
}

/**
 * The client asked for the work to be redone. The loudest thing in the
 * expanded panel, and deliberately so: it is the only place that says the
 * order in front of the admin is not new work.
 *
 * Amber, like the internal-note box it sits above — the owner asked for
 * amber, and both boxes carry the same meaning of «الفريق، انتبه». Told apart
 * by a heavier border, its own 🔁 title and the fact that only one of the two
 * ever quotes the client.
 */
function RevisionBox({ revisions, isDark }: { revisions: OrderRevision[]; isDark: boolean }) {
  if (revisions.length === 0) return null;
  // Last element, not max-by-index: the producer appends, so the tail is the
  // newest request. Nothing here re-sorts by `index`, which may have been
  // filled in from a position above and would then say nothing new.
  const latest = revisions[revisions.length - 1];
  const earlier = revisions.slice(0, -1).reverse();
  const latestAt = formatNoticeAt(latest.requestedAt);

  return (
    <div className={`rounded-xl border-2 px-3 py-2.5 ${
      isDark ? "border-amber-500/45 bg-amber-500/[0.09] text-amber-200"
        : "border-amber-500/50 bg-amber-50 text-amber-800"}`}>
      <p className={`text-[11px] font-bold ${isDark ? "text-amber-300" : "text-amber-900"}`}>
        🔁 طلب تعديل {revisionCountLabel(latest.index, revisions.length)} — أعاد العميل الطلب لطلب تعديل
      </p>
      {latestAt && <p className="mt-0.5 text-[10px] opacity-75">بتاريخ {latestAt}</p>}
      {latest.notes ? (
        <p className="mt-1.5 text-[11px] leading-[1.9] whitespace-pre-wrap">{latest.notes}</p>
      ) : (
        <p className="mt-1.5 text-[11px] opacity-75">لم يكتب العميل تفاصيل للتعديل المطلوب.</p>
      )}
      {earlier.length > 0 && (
        <div className={`mt-2 border-t pt-2 space-y-1 ${
          isDark ? "border-amber-500/25" : "border-amber-500/30"}`}>
          <p className="text-[10px] font-semibold opacity-70">طلبات تعديل سابقة</p>
          {earlier.map((r, i) => {
            const at = formatNoticeAt(r.requestedAt);
            return (
              <p key={`${r.index}-${i}`} className="text-[10px] leading-[1.8] whitespace-pre-wrap opacity-85">
                {arDigits(r.index)}. {r.notes || "بدون تفاصيل"}{at ? ` — ${at}` : ""}
              </p>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AdminServiceOrdersPage() {
  const { isDark } = useTheme();
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  /**
   * How many orders match the current chips on the SERVER, or null when the
   * route did not say. A sibling of `orders` rather than a ListRead wrapper:
   * `orders` is threaded through mergeKeptOrder() and act()'s optimistic
   * update, and this screen already tells loading / failed / empty apart in
   * three separate pieces of state. One more number is the whole change.
   */
  const [total, setTotal] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  // Owner item ١٣. Two separate pieces of state and deliberately so:
  //   • `team`   — the people an order CAN be routed to. Fetched once.
  //   • `assigneeFilter` — whose queue is on screen. Sent to the server, not
  //     applied client-side like the search box, because the list route caps
  //     at 200 rows: filtering after the fetch would silently hide a member's
  //     older orders behind other people's newer ones.
  const [team, setTeam] = useState<{ id: string; name: string }[]>([]);
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [search, setSearch] = useState("");
  // A revision request does not change `status` — it puts the order back to
  // `in_review` and appends to metadata.revisions — so «طلبات التعديل» cannot
  // be one more entry in STATUSES: that array is keyed by the value the list
  // route puts in `.eq("status", …)`, and a made-up key there would query the
  // server for a status no row can ever hold. It is a second, independent
  // axis, so it is a toggle that NARROWS whatever the status chips returned,
  // filtered client-side over the loaded page exactly like the search box.
  // Which means it reaches the same 200 rows the search box does, and shows
  // nothing under a chip revisions cannot appear in («مُسلّمة», «ملغاة») —
  // the empty-state copy below points back at «الكل» for that reason.
  const [revisionsOnly, setRevisionsOnly] = useState(false);
  const [open, setOpen] = useState<AdminOrder | null>(null);
  const [notes, setNotes] = useState("");
  // Task 3 — a second, private note for the team, never sent to the client.
  // Page-level state shared by every order card, same reset discipline as
  // `notes`: leftover text from order A must never survive into order B.
  const [internalNotes, setInternalNotes] = useState("");
  // Task 2 — the file an admin picked in the browser dialog, held here until
  // اعتماد وتسليم المستند للعميل is pressed. Page-level state shared by every
  // order card, exactly like `notes` below: a file staged on order A must
  // never survive into order B, so it is reset everywhere `notes` is reset.
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  // The owner's silent-delivery control. ON by default — notifying the client
  // is the ordinary case and the admin has to opt out of it deliberately —
  // and reset to ON with every other per-order field below, so an admin who
  // silenced order A never silences order B by accident.
  const [sendWhatsapp, setSendWhatsapp] = useState(true);
  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [loadErr, setLoadErr] = useState("");
  // The third state this screen was missing. `orders` starts as `[]` and
  // `loadErr` as `""`, so between first paint and the first response the empty
  // block below rendered «لا توجد طلبات.» — the same false statement as a
  // swallowed failure, just briefer, and on the busiest screen the office has.
  // Starts `true` because the effect below fires immediately: starting `false`
  // would put that sentence on screen for one frame before the fetch begins.
  const [loading, setLoading] = useState(true);

  // Deliberate deviation from the brief's literal load(): the original has
  // no error path, so a 403/500/dropped connection leaves `orders` at its
  // previous value (or `[]`) and the page renders "لا توجد طلبات." — visually
  // identical to a genuinely empty queue. This is the one screen whose whole
  // job is telling a human what work exists, so a silent failure here is
  // worse than elsewhere. Mirrors the loading/error split already
  // established in src/app/ai/orders/[id]/page.tsx.
  const load = useCallback(async (kept: AdminOrder | null = null) => {
    setLoadErr("");
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filter) params.set("status", filter);
      if (assigneeFilter) params.set("assignee", assigneeFilter);
      const qs = params.toString();
      const res = await fetch(`/api/v1/admin/service-orders${qs ? `?${qs}` : ""}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setLoadErr(body.error ?? "تعذّر تحميل الطلبات");
        return;
      }
      const body = await res.json();
      // `kept` is only ever passed by act() for the order whose panel must
      // stay open; the chips themselves are untouched, so a plain refetch
      // still shows exactly what the selected status returns.
      setOrders(mergeKeptOrder(body.data ?? [], kept));
      // Only a number is a number. An absent or malformed `total` leaves this
      // null and the notice below simply does not render — an unknown total
      // must never be filled in from the rows on screen, which would make a
      // capped page look like the whole queue all over again.
      setTotal(typeof body.total === "number" ? body.total : null);
    } catch {
      setLoadErr("تعذّر تحميل الطلبات. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.");
    } finally {
      // `finally`, not a line per branch: the early `return` in the !res.ok
      // path above would otherwise leave this stuck on and the queue would
      // read as permanently loading behind its own error message.
      setLoading(false);
    }
  }, [filter, assigneeFilter]);

  useEffect(() => { load(); }, [load]);

  // The routing destinations. Fetched once — the admin roster does not change
  // while someone works a queue — and failing softly on purpose: losing this
  // list must not take the queue down with it. When it is empty the «توجيه»
  // control below renders a plain explanation instead of an empty <select>,
  // which would look like "there is nobody to assign to".
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/v1/admin/teams");
        if (!res.ok) return;
        const body = await res.json();
        if (cancelled) return;
        setTeam(
          (body.team ?? [])
            .filter((m: { id?: string }) => typeof m.id === "string" && m.id)
            // Marketing role unlock: a marketing account cannot take an order (the route refuses it).
            .filter((m: { staffRole?: unknown }) => m.staffRole !== "marketing")
            // Same degradation the list route uses for the card label, for the
            // same reason: an admin profile with no display_name still has to
            // be pickable.
            .map((m: { id: string; name?: string; email?: string }) => ({
              id: m.id,
              name: m.name?.trim() || m.email || m.id,
            })),
        );
      } catch {
        /* the queue works without it — see above */
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function act(id: string, payload: Record<string, unknown>, opts: { keepOpen?: boolean } = {}) {
    setBusy(true); setErr("");
    // Deliberate deviation from the brief's literal act(): the original
    // fetch is unguarded, so a dropped connection throws out of an
    // onClick handler with no catch anywhere in the call chain — busy
    // stays true forever and claim/cancel look permanently disabled with
    // no error shown. try/finally guarantees setBusy(false) always runs.
    try {
      const res = await fetch(`/api/v1/admin/service-orders/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setErr(body.error ?? "فشل الإجراء");
      else {
        // Claim starts work on an order; deliver and cancel finish it. Only the
        // finishing actions should collapse the panel — closing it on claim
        // hides the upload field the admin pressed استلام to reach.
        if (!opts.keepOpen) {
          setOpen(null); setNotes(""); setInternalNotes(""); setPendingFile(null); setSendWhatsapp(true);
          await load();
        } else {
          // The row as the handler just wrote it, re-enriched with the two
          // fields only the LIST route computes (`profile`, `whatsappNotice`)
          // — the PATCH response is the bare service_requests row and would
          // otherwise blank the client's name off the card it is keeping
          // alive. Neither can go stale for long: mergeKeptOrder only reaches
          // for this copy when the refetch did NOT return the row, so the
          // moment the row matches the selected chip again the server's own
          // values win.
          const previous = orders.find((o) => o.id === id) ?? null;
          // `assignee` is a THIRD list-route-only field, but unlike the other
          // two it must not be carried over blindly: «توجيه» is precisely the
          // action that changes it, and the PATCH response does carry the new
          // truth — as the raw `assigned_to` uuid. Re-resolving it against the
          // roster here is what stops the card showing the previous owner's
          // name (and the <select> pointing at them) after a reroute that
          // moved the row out of the current filter. Falls back to the id when
          // the roster does not have that member, for the same reason the
          // server's own label does.
          const routedTo = (body.data as { assigned_to?: string | null } | undefined)?.assigned_to;
          const nextAssignee: AdminOrder["assignee"] =
            typeof routedTo === "string" && routedTo
              ? previous?.assignee?.id === routedTo
                ? previous.assignee
                : { id: routedTo, name: team.find((m) => m.id === routedTo)?.name ?? routedTo }
              : null;
          const kept: AdminOrder | null = body.data
            ? {
                ...(previous ?? {} as AdminOrder), ...(body.data as AdminOrder),
                profile: previous?.profile ?? null,
                // Carried over for the same reason as `profile`: the PATCH
                // response is the raw service_requests row, so spreading it
                // would blank every enrichment the LIST route added and the
                // company block would vanish off the card the moment an admin
                // routed or updated the order.
                entity: previous?.entity ?? null,
                whatsappNotice: previous?.whatsappNotice ?? null,
                assignee: nextAssignee,
              }
            : previous;
          await load(kept);
        }
      }
    } catch {
      setErr("تعذّر تنفيذ الإجراء. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }

  async function deliver(order: AdminOrder, file: File) {
    setBusy(true); setErr("");
    try {
      const doc = await uploadDocumentFile(file, { requestId: order.id });
      await act(order.id, {
        action: "deliver", documentId: doc.id, fileName: doc.file_name, notes, internalNotes,
        sendWhatsapp,
      });
    } catch (e) {
      // Fix (review finding IMPORTANT 3): uploadDocumentFile can throw raw,
      // untranslated causes — see _errorCopy.ts for the full trace and the
      // covering tests. Never render e.message verbatim.
      setErr(uploadErrorMessage(e));
      setBusy(false);
    }
  }

  // Task 9b — click-to-fetch-then-open, same pattern as
  // src/app/ai/orders/[id]/page.tsx's download(): never prefetch, never
  // cache the signed URL (it expires in 300s), fetch fresh on every click.
  async function downloadAttachment(orderId: string, attachmentId: string) {
    setErr("");
    try {
      const res = await fetch(
        `/api/v1/service-requests/${orderId}/attachments/${encodeURIComponent(attachmentId)}`,
      );
      if (!res.ok) {
        setErr((await res.json().catch(() => ({}))).error ?? "تعذّر التحميل");
        return;
      }
      const { url } = await res.json();
      window.open(url, "_blank");
    } catch {
      setErr("تعذّر التحميل. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.");
    }
  }

  // Task 4 — a copy of buildOrderPrompt(o) the admin can hand to another
  // tool, so the queue itself is not the only place the brief exists.
  function downloadPrompt(o: AdminOrder) {
    const blob = new Blob([buildOrderPrompt(o)], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `order-${o.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // navigator.clipboard is unavailable on insecure origins (plain HTTP,
  // non-localhost) — wrapped so the copy button reports failure in Arabic
  // instead of looking dead.
  async function copyPrompt(o: AdminOrder) {
    try {
      await navigator.clipboard.writeText(buildOrderPrompt(o));
    } catch {
      setErr("تعذّر نسخ الملخص. حاول تنزيل الملف بدلاً من ذلك.");
    }
  }

  // Fix (review finding IMPORTANT 1): `notes` is a single page-level state
  // shared by every order card's deliver/cancel form. Without this reset, an
  // admin who drafts a note for order A and then opens order B without
  // submitting would have A's leftover text sent as B's delivery notes or
  // cancellation reason. Clearing it on every open/close transition — not
  // just on successful submit (act() already does that) — closes that gap.
  function toggleOpen(o: AdminOrder) {
    setOpen(open?.id === o.id ? null : o);
    setNotes("");
    setInternalNotes("");
    setPendingFile(null);
    setSendWhatsapp(true);
    setDragActive(false);
  }

  // Shared by the dropzone's click-picked and dragged-in paths so a dragged
  // file is validated exactly like a picked one — an unvalidated drop would
  // walk a 40MB .zip straight into uploadDocumentFile().
  function stageFile(f: File | null) {
    const rejection = f ? validateUploadFile(f) : null;
    if (rejection) { setErr(rejection); setPendingFile(null); return; }
    setPendingFile(f);
  }

  const card = isDark ? "bg-zinc-900 border border-white/[0.06] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  // `open?.id === o.id` is the same escape hatch mergeKeptOrder() exists for,
  // one layer up: the order whose panel is open keeps its card no matter what
  // the revision toggle says. Without it, pressing the chip while a card is
  // open unmounts that card — taking the upload field and any drafted note
  // with it — and, worse, act({keepOpen:true}) re-renders from a row whose
  // metadata came back off the PATCH response, so any future handler that
  // rewrites metadata without carrying `revisions` forward would make the
  // card vanish mid-claim. (Today's handler does spread the existing metadata
  // on both the deliver and the cancel branch, so this is insurance, not a
  // live bug.) The search box is left alone: typing is a deliberate act with
  // the text still on screen to undo, whereas this is one click with nothing
  // to show what happened.
  const visibleOrders = orders.filter(
    (o) => matchesSearch(o, search) && (!revisionsOnly || hasRevisions(o) || open?.id === o.id),
  );
  // Counted over what is LOADED, not over the whole table — same reach as the
  // search box, and the honest number to put on a chip that filters the same
  // rows. Rendered only when non-zero: «(٠)» beside the label would read as a
  // broken counter rather than as "none in this view".
  const revisionCount = orders.reduce((n, o) => n + (hasRevisions(o) ? 1 : 0), 0);

  /**
   * Is the queue on screen the whole queue?
   *
   * `total` counts what the SERVER matched for the current chips; `orders` is
   * what came back under the route's 200-row cap. Guarded with `>` rather than
   * `!==` because mergeKeptOrder() can legitimately carry one extra card that
   * the latest response no longer contains, which would otherwise read as
   * «يُعرض ٢٠١ من ٢٠٠».
   */
  const truncated = total !== null && total > orders.length;

  /**
   * The cap notice — written out here rather than taken from
   * truncationNoticeAr() (src/lib/services/listRead.ts), because that helper's
   * sentence ends «استخدم البحث للوصول إلى الباقي» and on THIS screen that is
   * false: the search box filters `orders` in memory (see matchesSearch's own
   * header and `visibleOrders` above), so it cannot reach order 201.
   *
   * What CAN reach it is named instead, and it is true: the status chips and
   * the «المسؤول» select are sent to the route as query params (see load()),
   * so narrowing either one runs a new server query over the whole table.
   *
   * The second sentence is the one that matters most on this screen. Support
   * takes an order number over WhatsApp and types it into that box; with the
   * cap unreported, «لا توجد طلبات مطابقة لبحثك» was indistinguishable from
   * "that order does not exist", and the client was told so.
   */
  const truncationNotice =
    truncated && total !== null
      ? `يُعرض أحدث ${arDigits(orders.length)} طلب من ${arDigits(total)} — ضيّق بالحالة أو بالمسؤول للوصول إلى الباقي. البحث في الأسفل لا يتجاوز الطلبات المعروضة.`
      : null;

  return (
    <div className="p-5 md:p-7 space-y-4" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className={`text-xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>طلبات الخدمات</h1>
        {/* l20 (L20-08): a payment link for a request is made on its own screen (super admin) */}
        <a href="/dashboard/admin/payment-links" className="rounded-lg border border-[#C8A762]/50 px-3 py-1.5 text-[12px] font-bold text-[#C8A762] hover:bg-[#C8A762]/10">روابط السداد المباشرة</a>
      </div>

      <div className="flex gap-2 flex-wrap">
        {STATUSES.map((s) => (
          <button key={s.key} onClick={() => setFilter(s.key)}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold border ${
              filter === s.key ? "bg-[#0B3D2E] text-white border-transparent"
                : isDark ? "border-white/10 text-zinc-400" : "border-zinc-200 text-zinc-500"}`}>
            {s.label}
          </button>
        ))}

        {/* A different axis, so it is drawn as a different control: separated
            by a rule, amber rather than the queue's green, and a toggle
            (aria-pressed) rather than one of a mutually-exclusive set. An
            admin must be able to see that pressing it does not un-press
            «قيد التنفيذ». */}
        <span aria-hidden="true" className={`mx-1 self-center h-4 w-px ${
          isDark ? "bg-white/10" : "bg-zinc-200"}`} />
        <button type="button" aria-pressed={revisionsOnly}
          onClick={() => setRevisionsOnly((v) => !v)}
          className={`rounded-full px-3 py-1 text-[11px] font-semibold border ${
            revisionsOnly ? "bg-amber-600 text-white border-transparent"
              : isDark ? "border-amber-500/30 text-amber-400" : "border-amber-500/40 text-amber-700"}`}>
          🔁 طلبات التعديل{revisionCount > 0 ? ` (${arDigits(revisionCount)})` : ""}
        </button>

        {/* Owner item ١٣ — «كل واحد يشوف اللي عليه». A third axis, so again a
            separate control rather than another chip in the status set. A
            <select> and not chips: the roster grows, and eight names in a chip
            row would push the status filters off the first line.

            «غير موجّه» is its own option and not the same as «الكل»: the work
            nobody has picked up is the single most useful view on this screen
            and it has no other way to be reached. */}
        <span aria-hidden="true" className={`mx-1 self-center h-4 w-px ${
          isDark ? "bg-white/10" : "bg-zinc-200"}`} />
        <select
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          aria-label="تصفية حسب المسؤول"
          className={`rounded-full px-3 py-1 text-[11px] font-semibold border ${
            assigneeFilter
              ? "bg-[#0B3D2E] text-white border-transparent"
              : isDark ? "bg-transparent border-white/10 text-zinc-400"
                : "bg-transparent border-zinc-200 text-zinc-500"}`}>
          <option value="">كل المسؤولين</option>
          <option value="unassigned">غير موجّه</option>
          {team.map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>
      </div>

      {/* A client who quotes his order number over الواتساب was, until now,
          handing support a string support had no way to resolve — there was
          no text search on this screen at all. Matches the order number, the
          client's name and the order title; see matchesSearch(). */}
      <input value={search} onChange={(e) => setSearch(e.target.value)}
        placeholder="بحث برقم الطلب (ORD-…) أو اسم العميل"
        className={`w-full md:max-w-sm rounded-xl px-3 py-2 text-[12px] border ${
          isDark ? "bg-zinc-950 border-white/[0.07] text-zinc-200 placeholder:text-zinc-600"
            : "bg-white border-zinc-200 text-zinc-800 placeholder:text-zinc-400"}`} />

      {/* Directly under the search box, because the box is what the sentence
          is about. Amber, not red: nothing failed — this is the queue telling
          the truth about its own reach. Rendered only when the server actually
          reported more rows than arrived, so it never appears on a queue that
          fits. */}
      {truncationNotice && (
        <p className={`text-[11px] leading-relaxed rounded-xl border px-3 py-2 ${
          isDark ? "border-amber-500/25 bg-amber-900/10 text-amber-400"
            : "border-amber-200 bg-amber-50 text-amber-700"}`}>
          {truncationNotice}
        </p>
      )}

      {err && <p className="text-[12px] text-red-500">{err}</p>}

      {loadErr && (
        <div className={`${card} p-5 flex items-center justify-between gap-3`}>
          <p className="text-[12px] text-red-500">{loadErr}</p>
          <button onClick={() => load()}
            className="shrink-0 rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-white">
            إعادة المحاولة
          </button>
        </div>
      )}

      <div className="space-y-2">
        {visibleOrders.map((o) => {
          const isOpen = open?.id === o.id;
          const revisions = revisionsOf(o);
          const panelId = `order-panel-${o.id}`;
          return (
          <div key={o.id} className={`${card} p-4`}>
            {/* The owner asked for «فتح بطاقة الطلب بالكامل»: the whole header
                row is the control, not just the word «التفاصيل» in its corner.
                Because the header itself now carries the onClick, the
                «التفاصيل» control below is a <span>, NOT a <button> — a button
                inside a clickable parent fires its own toggle AND bubbles into
                the parent's, which toggles straight back, and the panel
                becomes impossible to open by the one target everybody aims at.
                Downgrading it (rather than stopping propagation on it) also
                keeps this from being a button nested inside a role="button",
                which is invalid on its own.

                EVERY OTHER DESCENDANT OF THIS DIV MUST STAY NON-INTERACTIVE.
                Today they all are: the account/service/revision pills are
                <span>s, the client line is a <p>, and the e-mail is plain text
                rather than a mailto link. Anything interactive added here in
                future needs e.stopPropagation() in its own handler, or a click
                on it will collapse the card underneath the admin.

                The expanded panel is a SIBLING of this div, not a child, so
                nothing inside it — the textareas, the dropzone, the deliver
                and cancel buttons — bubbles into this handler.

                select-none because a click is now a toggle: without it a
                double-click to select the client's name would highlight text
                and flip the panel twice. */}
            <div
              role="button"
              tabIndex={0}
              aria-expanded={isOpen}
              // Only while the panel exists: the element carrying this id is
              // rendered under `isOpen`, and aria-controls pointing at an id
              // that is not in the document is an error, not a hint.
              aria-controls={isOpen ? panelId : undefined}
              onClick={() => toggleOpen(o)}
              onKeyDown={(e) => {
                // Enter and Space, the two keys a role="button" owes its user.
                // preventDefault on Space stops the page scrolling under them.
                if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
                  e.preventDefault();
                  toggleOpen(o);
                }
              }}
              className={`flex items-center gap-3 cursor-pointer select-none rounded-xl -m-1 p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 ${
                isDark ? "hover:bg-white/[0.03] focus-visible:ring-emerald-400/40"
                  : "hover:bg-zinc-50 focus-visible:ring-emerald-600/30"}`}>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className={`text-[13px] font-semibold ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>{o.title}</p>
                  {isTestMetadata(o.metadata) && <TestAccountBadge />}
                  {/* l21: a LAWYER30 free memo (no points; the credit comes back on cancel) */}
                  {o.metadata?.free_memo === true && (
                    <span className="rounded-full bg-[#C8A762]/15 px-2 py-0.5 text-[10px] font-bold text-[#8a6d2f] shrink-0 dark:text-[#C8A762]">
                      مذكرة مجانية · LAWYER30
                    </span>
                  )}
                  {/* Task 5 — account-type and service badges. `provider` now
                      has its own badge (owner س٦); `admin` is the one
                      user_type still left unmapped, and an unmapped user_type
                      or service key renders nothing here rather than an empty
                      grey pill. */}
                  {o.profile?.user_type && ACCOUNT_BADGE[o.profile.user_type] && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0 ${ACCOUNT_BADGE[o.profile.user_type].cls}`}>
                      {accountBadgeLabel(o.profile)}
                    </span>
                  )}
                  {SERVICE_BADGE[(o.metadata?.service as string) ?? ""] && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                      isDark ? "bg-white/5 text-zinc-300" : "bg-zinc-100 text-zinc-600"}`}>
                      {SERVICE_BADGE[(o.metadata?.service as string) ?? ""]}
                    </span>
                  )}
                  {/* The one thing the status can never say. A revision puts
                      the order back to `in_review`, so on the «قيد التنفيذ»
                      tab it is indistinguishable from work nobody has started
                      — this pill is what separates them without opening the
                      card. A <span>: see the header comment above. */}
                  {revisions.length > 0 && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                      isDark ? "bg-amber-500/20 text-amber-300" : "bg-amber-500/15 text-amber-700"}`}>
                      🔁 طلب تعديل {revisionCountLabel(revisions[revisions.length - 1].index, revisions.length)}
                    </span>
                  )}
                  {/* Owner item ٥ — the client edited the brief after
                      submitting it. Worth a pill of its own: an admin who read
                      this order yesterday and comes back to fulfil it today
                      would otherwise have no signal that the text under them
                      changed. A <span>, like every other descendant of the
                      role="button" header. */}
                  {editCountOf(o) > 0 && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                      isDark ? "bg-violet-500/20 text-violet-300" : "bg-violet-500/15 text-violet-700"}`}>
                      ✎ عدّله العميل{editCountOf(o) > 1 ? ` (${arDigits(editCountOf(o))})` : ""}
                    </span>
                  )}
                  {/* Who owes this order. A <span> — see the header comment:
                      every descendant of the role="button" row must stay
                      non-interactive. The control that CHANGES it lives in the
                      panel below, which is a sibling of that row. Rendered
                      only when routed: an «غير موجّه» pill on every new order
                      would be noise on the tab where every order is new. */}
                  {o.assignee && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                      isDark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/15 text-sky-700"}`}>
                      👤 {o.assignee.name}
                    </span>
                  )}
                </div>
                {/* The email was always fetched by the list route and carried
                    on the profile, and was the one contact detail the card
                    never showed — so an admin whose WhatsApp message bounced
                    had no second way to reach the client without leaving the
                    queue. Rendered only when present: `profiles.email` can be
                    null, and «—» in its place would read as a missing
                    address rather than an absent one. */}
                <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
                  <span className="font-mono font-bold">{orderReference(o.id)}</span> · {o.profile?.display_name ?? "—"} · {o.profile?.phone ?? "لا يوجد جوال"}
                  {o.profile?.email ? ` · ${o.profile.email}` : ""} · {new Date(o.created_at).toLocaleDateString("ar-SA")}
                </p>
                {/* The registered entity, for a corporate order only. Each of
                    the three parts renders only if it is actually there — an
                    absent CR shows no «س.ت» label at all rather than an empty
                    one, and «شركة جديدة» (the placeholder a company that never
                    typed a name still carries) is treated as no name, because
                    printing it would tell the officer something false about
                    who they are acting for. */}
                {o.entity && (() => {
                  const name = (o.entity.company_name_ar ?? "").trim();
                  const realName = name && name !== "شركة جديدة" ? name : "";
                  const cr = (o.entity.cr_number ?? "").trim();
                  const rep = (o.entity.legal_rep_name ?? "").trim();
                  const capacity = LEGAL_REP_CAPACITY_AR[o.entity.legal_rep_capacity ?? ""] ?? "";
                  if (!realName && !cr && !rep) return null;
                  return (
                    <p className={`text-[11px] ${isDark ? "text-amber-400/80" : "text-amber-700"}`}>
                      🏢 {realName || "المنشأة"}
                      {cr ? ` · س.ت ${cr}` : ""}
                      {rep ? ` · الممثل: ${rep}${capacity ? ` (${capacity})` : ""}` : ""}
                    </p>
                  );
                })()}
                {/* S6 (q327): the server-stamped estimate and whose price it
                    is (أعمال / أفراد), so a company is quoted the business
                    price. An estimate only — ReceiptPanel below is unchanged
                    and the team still types the amount it received. */}
                {(() => {
                  const estimate = estimateLineAr(o.metadata);
                  if (!estimate) return null;
                  return (
                    <p className={`text-[11px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-600"}`}>
                      {estimate}
                    </p>
                  );
                })()}
              </div>
              {/* Deliberately a <span>, not a <button> — the whole header row
                  above is the control now. See the header comment. */}
              <span className={`shrink-0 text-[11px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-600"}`}>
                {isOpen ? "إغلاق" : "التفاصيل"}
              </span>
            </div>

            {isOpen && (
              <div id={panelId} className="mt-4 space-y-3 border-t pt-4 border-white/[0.06]">
                <div className="flex gap-2">
                  <button onClick={() => copyPrompt(o)}
                    className="rounded-xl border border-emerald-500/30 px-3 py-1.5 text-[11px] font-bold text-emerald-500">
                    نسخ ملخص الطلب
                  </button>
                  <button onClick={() => downloadPrompt(o)}
                    className={`rounded-xl border px-3 py-1.5 text-[11px] font-bold ${
                      isDark ? "border-white/10 text-zinc-300" : "border-zinc-200 text-zinc-600"}`}>
                    تنزيل ملف .md
                  </button>
                </div>

                {/* Owner item ١٥ — the money the office actually received.
                    Sits on every open card, whatever the status: a client can
                    pay before, during or after the work, and a receipt panel
                    that only appeared on delivered orders would be missing
                    exactly when the first payment arrives. */}
                <ReceiptPanel orderId={o.id} isDark={isDark} />

                {/* Owner item ١٣ — «توزيع المهام على أشرف ورامي بالاسم».
                    Deliberately separate from «استلام»: that button is the
                    member saying "I am doing this", this one is the manager
                    saying "you are doing this". Routing does NOT move the
                    order to «قيد التنفيذ» and does NOT message the client —
                    see the PATCH handler, which explains why on all three
                    side-channels. Placed at the top of the panel, above the
                    long prompt block, because it is a decision taken while
                    reading the order rather than after scrolling past it.

                    Rendered on every open card except a decided one: the
                    server refuses to reroute a completed or cancelled order
                    (the decided-already 409), so offering the control there
                    would be a button whose only outcome is an error. */}
                {o.status !== "completed" && o.status !== "cancelled" && (
                  <div className={`rounded-xl border p-3 ${
                    isDark ? "border-white/[0.07] bg-white/[0.02]" : "border-zinc-200 bg-zinc-50"}`}>
                    <label htmlFor={`assign-${o.id}`}
                      className={`mb-1.5 block text-[11px] font-bold ${
                        isDark ? "text-zinc-300" : "text-zinc-700"}`}>
                      المسؤول عن الطلب
                    </label>
                    {team.length === 0 ? (
                      <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-zinc-500"}`}>
                        تعذّر تحميل قائمة الفريق — أعد تحميل الصفحة للتوجيه.
                      </p>
                    ) : (
                      <select
                        id={`assign-${o.id}`}
                        disabled={busy}
                        value={o.assignee?.id ?? ""}
                        onChange={(e) =>
                          act(
                            o.id,
                            { action: "assign", assigneeUserId: e.target.value || null },
                            { keepOpen: true },
                          )
                        }
                        className={`w-full rounded-xl px-3 py-2 text-[12px] border disabled:opacity-40 ${
                          isDark ? "bg-zinc-950 border-white/[0.07] text-zinc-200"
                            : "bg-white border-zinc-200 text-zinc-800"}`}>
                        <option value="">غير موجّه — متاح لأي عضو</option>
                        {/* The current assignee may have been removed from the
                            roster since the routing. Without this the <select>
                            would silently fall back to «غير موجّه» and the
                            next change would look like a correction rather
                            than the reroute it is. */}
                        {o.assignee && !team.some((m) => m.id === o.assignee!.id) && (
                          <option value={o.assignee.id}>{o.assignee.name}</option>
                        )}
                        {team.map((m) => (
                          <option key={m.id} value={m.id}>{m.name}</option>
                        ))}
                      </select>
                    )}
                    <p className={`mt-1.5 text-[10px] leading-relaxed ${
                      isDark ? "text-zinc-500" : "text-zinc-500"}`}>
                      التوجيه داخلي — لا يُرسل أي إشعار للعميل ولا يغيّر حالة الطلب.
                    </p>
                  </div>
                )}

                {/* Owner ٢٣ — «نشر في الطلبات المفتوحة» after a quick triage. Only
                    while the order still waits for someone: the lawyers' list
                    (marketplace_open_requests) shows unassigned, waiting
                    requests only, so publishing anything else would list
                    nothing. */}
                {(o.status === "pending_assignment" || o.status === "pending") && (
                  <OpenRequestPublishBox
                    order={o}
                    isDark={isDark}
                    busy={busy}
                    onPublish={(category) => act(o.id, { action: "publish_open", category }, { keepOpen: true })}
                    onUnpublish={() => act(o.id, { action: "unpublish_open" }, { keepOpen: true })}
                  />
                )}

                {/* Task 7 (owner س١١) — did the WhatsApp notice actually reach
                    the client? Delivered orders ONLY, because deliver is the
                    only admin action that dispatches anything to n8n: PATCH
                    /api/v1/admin/service-orders/[id] sends
                    `service_request.completed` on deliver, but sends
                    `service_request.status_changed` on both claim and cancel,
                    and resolvePath() in src/lib/n8n/dispatch.ts returns null
                    for status `in_review` and for `cancelled` — no webhook is
                    fired, nothing is sent to the client's WhatsApp, so there
                    is nothing to report. (The plan assumed cancel dispatched
                    too; the code says it does not. The client IS still told
                    in-app: recordNotification «تم إلغاء طلبك».)

                    An earlier version also rendered this on ANY order carrying
                    a callback, meaning to avoid hiding evidence. It hid
                    nothing but asserted plenty: the only callback a cancelled
                    or in_review order can carry is the one answering the
                    INTAKE dispatch every order gets at creation, and this
                    panel's label does not name that message — so a cancelled
                    order wore a green «تم إرسال إشعار الواتساب ✓» reading as
                    "we told the client we cancelled", which nothing did.

                    Placed above the prompt block, which can run long — this is
                    the line that must not be scrolled past. */}
                {o.status === "completed" && (
                  <WhatsappNoticeBox
                    notice={o.whatsappNotice ?? null}
                    deliveredAt={deliveredAtOf(o)}
                    notified={whatsappNotifiedOf(o)}
                    isDark={isDark}
                    busy={busy}
                    onResend={() => act(o.id, { action: "resend_whatsapp" }, { keepOpen: true })}
                  />
                )}

                {/* What the client sent the work back for. Sits immediately
                    above the internal-note box — the two are the team's own
                    reading matter, and both must clear the long
                    buildOrderPrompt() block below, which an admin scrolls
                    past rather than through. Renders on ANY status that
                    carries revisions rather than on `in_review` alone: a
                    delivered order keeps its history, and the note explaining
                    why it was redone is worth as much afterwards as during. */}
                <RevisionBox revisions={revisions} isDark={isDark} />

                {/* Task 3's other half. The note was written into
                    metadata.internalNotes on deliver/cancel and then rendered
                    nowhere — a note أ. أشرف left for the team was invisible to
                    أ. رامي on the very screen it was typed on. Read back
                    OUTSIDE the in_review block that holds the textarea: the
                    note only ever exists on a completed or cancelled order,
                    which are exactly the two statuses that block does not
                    render for. Admin-only surface — the client's own routes
                    strip this field through stripInternalNotes(), which is
                    untouched here. */}
                {typeof o.metadata?.internalNotes === "string" && o.metadata.internalNotes.trim() && (
                  <div className={`rounded-xl border px-3 py-2 ${
                    isDark ? "border-amber-500/20 bg-amber-500/[0.06]" : "border-amber-500/25 bg-amber-50"}`}>
                    <p className={`text-[10px] font-semibold ${isDark ? "text-amber-400/80" : "text-amber-700/80"}`}>
                      🔒 ملاحظة داخلية للفريق — لا تظهر للعميل
                    </p>
                    <p className={`mt-1 text-[11px] leading-[1.9] whitespace-pre-wrap ${
                      isDark ? "text-amber-200" : "text-amber-800"}`}>
                      {o.metadata.internalNotes}
                    </p>
                  </div>
                )}

                <pre className={`text-[11px] leading-[1.9] whitespace-pre-wrap p-3 rounded-xl overflow-x-auto ${
                  isDark ? "bg-zinc-950 text-zinc-400" : "bg-slate-50 text-slate-600"}`}>
                  {buildOrderPrompt(o)}
                </pre>

                {/* The client's own files had no container of their own — one
                    faint grey line above a list of links, indistinguishable at
                    a glance from the deliverable controls below it. */}
                <PastedContractBlock text={(o.metadata?.intake as Record<string, unknown> | undefined)?.contractText} isDark={isDark} />

                {Array.isArray(o.metadata?.attachments) && (o.metadata.attachments as OrderAttachment[]).length > 0 && (
                  <div className={`space-y-1.5 rounded-xl border p-3 ${
                    isDark ? "border-white/[0.07] bg-white/[0.02]" : "border-zinc-200 bg-zinc-50/70"}`}>
                    <p className={`text-[11px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-600"}`}>
                      📁 مرفقات الطلب
                    </p>
                    <div className="flex flex-col gap-1">
                      {/* documentId is typed `string` (OrderAttachment) but that's a
                          TS-level promise, not a runtime one: attachments.id is a
                          Postgres bigserial, and PostgREST serialises int8 as a JSON
                          number — POST /api/v1/documents returns it uncast, so it may
                          arrive as a number despite its declared type. Accept both and
                          coerce with String(...) rather than type-guarding on "string"
                          alone, or a numeric id silently drops every download button. */}
                      {(o.metadata.attachments as OrderAttachment[])
                        .filter((a) => a && (typeof a.documentId === "string" || typeof a.documentId === "number"))
                        .map((a) => {
                          const documentId = String(a.documentId);
                          const isMemo = isMemoAttachment(
                            o.metadata?.intake as Record<string, unknown> | undefined,
                            documentId,
                          );
                          return (
                            <button key={documentId} disabled={busy}
                              onClick={() => downloadAttachment(o.id, documentId)}
                              className={`flex items-center gap-2 text-[12px] font-semibold disabled:opacity-40 ${
                                isDark ? "text-emerald-400" : "text-emerald-700"}`}>
                              <DownloadSimple size={13} />
                              {a.name || "مرفق"} {a.size ? `(${Math.max(1, Math.round(a.size / 1024))} كيلوبايت)` : ""}
                              {/* Task 5 (owner س٥) — amber, so it separates at a
                                  glance from the emerald the file name itself
                                  is drawn in. (It is NOT unique on the card:
                                  the corporate/micro account badges up in the
                                  header row are the same amber. Different
                                  region, different text, and nothing else in
                                  this expanded panel is amber.) Renders only
                                  for a file the client tagged as the memo; see
                                  isMemoAttachment() above for the three
                                  ordinary cases where nothing is badged. */}
                              {isMemo && (
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                                  isDark ? "bg-amber-500/15 text-amber-400" : "bg-amber-500/10 text-amber-600"}`}>
                                  مذكرة
                                </span>
                              )}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}

                {(o.status === "pending_assignment" || o.status === "pending_manual_fulfillment") && (
                  <button disabled={busy} onClick={() => act(o.id, { action: "claim" }, { keepOpen: true })}
                    className="rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-white disabled:opacity-40">
                    استلام
                  </button>
                )}

                {/* l16 D-04: cancel a waiting order too (the in-review block
                    below keeps its own button). Two steps, reason optional. */}
                <PendingOrderCancelBox
                  key={`cancel-${o.id}`}
                  order={o}
                  isDark={isDark}
                  busy={busy}
                  onCancel={(reason) => act(o.id, { action: "cancel", reason })}
                />

                {o.status === "in_review" && (
                  <div className="space-y-2">
                    {/* The "تولّي الطلب" (self re-claim) button that used to
                        render here (added for review finding IMPORTANT 2, see
                        .superpowers/sdd/2026-08-14-manual-fulfillment-order-pipeline/task-9-report.md)
                        is gone as of owner item ٦٩'s concurrency fix. It called
                        the same `action: "claim"` the atomic RPC now guards
                        (supabase/migrations/20260908_claim_service_request_atomic.sql):
                        claim only succeeds when `assigned_to is null or
                        assigned_to = p_actor_id`, on purpose — a bare
                        `assigned_to is null or = p_actor_id` guard closes the
                        double-claim race this item targets, but there is no
                        row state that tells the atomic UPDATE "this in_review
                        order was already settled a while ago, let a different
                        admin take it anyway" apart from "this in_review order
                        was JUST won by the admin racing you" — the two are the
                        same row shape. So the button, kept as-is, would always
                        409 on an order assigned to someone else instead of
                        occasionally losing a real race, which is worse than
                        not having it. «توجيه» — the assign <select> just above,
                        which sets `assigned_to` with no precondition on who
                        holds it now — is the recovery route for a stuck order;
                        see the PATCH handler's own doc comment. */}
                    {/* Owner item ٣٢. The two boxes were already separate
                        fields — this one goes to `metadata.deliverable.notes`
                        on تسليم and to `metadata.cancelReason` on إلغاء, the
                        one below to `metadata.internalNotes`, which every
                        client-facing route and the n8n payload builder strip
                        (src/lib/services/internalNotes.ts). What was ambiguous
                        was the LABEL: it named only the delivery path, while
                        «إلغاء الطلب» below sends this same text to the client
                        as the cancellation reason. An admin cancelling an order
                        read a placeholder about a document they were not
                        delivering, and could reasonably take the box for a
                        note that goes nowhere. Both destinations are named now,
                        so the client-facing box cannot be mistaken for the
                        private one in either path. */}
                    <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
                      placeholder="ملاحظات تظهر للعميل — تُرفق مع المستند عند التسليم، وتُسجَّل كسبب الإلغاء عند الإلغاء (اختياري)"
                      className={`w-full rounded-xl p-2.5 text-[12px] border ${
                        isDark ? "bg-zinc-950 border-white/[0.07] text-zinc-200" : "bg-white border-zinc-200"}`} />
                    <textarea value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} rows={2}
                      placeholder="ملاحظة داخلية للفريق — لا يراها العميل (اختياري)"
                      className={`w-full rounded-xl p-2.5 text-[12px] border ${
                        isDark ? "bg-zinc-950 border-white/[0.07] text-zinc-200" : "bg-white border-zinc-200"}`} />
                    {/* The bare <input type="file"> this replaces rendered the
                        browser's own widget, which is untranslated English
                        («No file chosen · Choose File») on an otherwise
                        fully-Arabic RTL screen. The input itself is still the
                        control — hidden inside the label, so the click target,
                        keyboard focus and the disabled state all still come
                        from it rather than from a div pretending to be a
                        button. */}
                    <label
                      onDragOver={(e) => { e.preventDefault(); if (!busy) setDragActive(true); }}
                      onDragLeave={() => setDragActive(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragActive(false);
                        if (busy) return;
                        stageFile(e.dataTransfer.files?.[0] ?? null);
                      }}
                      className={`block cursor-pointer rounded-xl border border-dashed px-4 py-5 text-center transition-colors ${
                        busy ? "opacity-40 cursor-not-allowed" : ""} ${
                        dragActive
                          ? "border-emerald-500/60 bg-emerald-500/[0.07]"
                          : isDark ? "border-white/15 bg-white/[0.02]" : "border-zinc-300 bg-zinc-50"}`}>
                      <input type="file" disabled={busy} className="hidden"
                        accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                        onChange={(e) => {
                          const f = e.target.files?.[0] ?? null;
                          // Reset the input so a failed upload can be retried by
                          // re-picking the exact same file — without this, the
                          // browser suppresses onChange for an unchanged value
                          // and the file picker looks dead after an error.
                          e.target.value = "";
                          stageFile(f);
                        }} />
                      <p className={`text-[12px] font-semibold ${isDark ? "text-zinc-200" : "text-zinc-700"}`}>
                        اضغط لرفع المستند النهائي المسلّم للعميل أو اسحب الملف هنا
                      </p>
                      <p className={`mt-1 text-[10px] ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
                        PDF · Word · صور — بحد أقصى ٢٠ ميجابايت
                      </p>
                      {pendingFile && (
                        <p className={`mt-2 text-[11px] font-semibold ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>
                          الملف المختار: {pendingFile.name}
                          {" "}({Math.max(1, Math.round(pendingFile.size / 1024))} كيلوبايت)
                        </p>
                      )}
                    </label>
                    {/* Owner's silent-delivery control. Checked by default, so
                        the ordinary delivery behaves exactly as it did before
                        this existed and an admin has to opt OUT deliberately.
                        The choice is recorded on the order (see
                        whatsappNotifiedOf), so the card can later say the
                        client was never messaged on purpose instead of
                        reporting it as a notice that failed. */}
                    <label className={`flex items-center gap-2 text-[11px] ${
                      isDark ? "text-zinc-300" : "text-zinc-600"}`}>
                      <input type="checkbox" checked={sendWhatsapp} disabled={busy}
                        onChange={(e) => setSendWhatsapp(e.target.checked)}
                        className="accent-[#0B3D2E]" />
                      📱 إرسال إشعار وتسليم المستند للموكل عبر الواتساب
                    </label>
                    <button
                      disabled={busy || !pendingFile}
                      onClick={() => { if (pendingFile) deliver(o, pendingFile); }}
                      className="w-full rounded-xl bg-[#0B3D2E] px-4 py-2.5 text-[12px] font-bold text-white disabled:opacity-40">
                      اعتماد وتسليم المستند للعميل
                    </button>
                    <button disabled={busy} onClick={() => act(o.id, { action: "cancel", reason: notes, internalNotes })}
                      className="rounded-xl border border-red-500/30 px-4 py-2 text-[12px] font-bold text-red-500 disabled:opacity-40">
                      إلغاء الطلب
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
          );
        })}
        {/* Only while there is nothing on screen yet. A refetch triggered by a
            status chip, «توجيه» or a completed action deliberately leaves the
            loaded rows up instead of collapsing to this: the admin is working
            the queue with a panel open and a note half-drafted, and swapping
            the list for a placeholder every few seconds would throw that away
            to say something they can already see. */}
        {loading && visibleOrders.length === 0 && (
          <div className={`${card} p-8 text-center text-[13px] ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
            جارٍ تحميل الطلبات…
          </div>
        )}
        {!loading && !loadErr && visibleOrders.length === 0 && (
          <div className={`${card} p-8 text-center text-[13px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
            {/* An empty result under an active search is a different fact from
                an empty queue, and the admin must not read one as the other.
                The revision toggle adds a third: it narrows the loaded page,
                so an admin sitting on «مُسلّمة» with it pressed sees nothing
                and would otherwise read that as "no client has asked for a
                revision", when the right move is to widen to «الكل». The
                search branch is tested FIRST when both are active: the admin
                can see their own text in the box, so that is the narrowing
                they will suspect, and sending them to «الكل» over a typo
                would send them the wrong way. */}
            {orders.length === 0
              ? "لا توجد طلبات."
              : search.trim()
                ? "لا توجد طلبات مطابقة لبحثك."
                : revisionsOnly
                  ? "لا توجد طلبات تعديل ضمن المعروض حالياً. جرّب تبويب «الكل»."
                  : "لا توجد طلبات مطابقة لبحثك."}
            {/* The single most consequential sentence on this screen, and the
                reason the count was added at all. «لا توجد طلبات مطابقة
                لبحثك» above is true of the loaded page and false of the
                table, and support reads it while a client is on the phone
                quoting the order number. Shown only when the search is the
                active narrowing AND rows really were cut — under the revision
                toggle the copy above already points at «الكل», and repeating
                a second instruction there would tell them to do two things at
                once. */}
            {truncated && total !== null && search.trim() ? (
              <span className="block mt-2 text-[12px] text-amber-600 dark:text-amber-400">
                البحث يشمل الطلبات المعروضة فقط ({arDigits(orders.length)} من {arDigits(total)}).
                الطلب قد يكون موجوداً خارجها — اختر حالته أو المسؤول عنه ثم أعد البحث.
              </span>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
