"use client";

/**
 * /dashboard/admin/journal — «المجلة التشريعية» for the admins (owner
 * Q190–Q195, batch l13).
 *
 *   الأخبار  — manual entry (Q195), edit, approve / return to draft, delete.
 *              «محامي المنصة» (Q194) is not named yet: the admins approve.
 *   الأعداد  — build the month's issue from the approved entries (the cron
 *              does it on the 1st), preview it, approve it, send it by e-mail
 *              in batches to the accounts with «النشرة» on.
 *
 * Says plainly what is not ready: the journal switch (مفاتيح الميزات), e-mail
 * on the server, and the PDF component (CHROMIUM_PATH) — without it the
 * e-mail carries the issue page link instead of a PDF.
 * l21 (delivery 30 Nov §1.1): each news item takes a picture (a file shipped
 * with the site under /journal/<YYYY-MM>/), a library section (00–29) and
 * links into the library; each issue its cover / banner / share card and the
 * date until which every registered account reads it in full.
 * l23 (owner 1-Dec §٢ ENH-17): the automatic publication — the state under
 * each issue (preview sent at, publishes at, stopped) and the button
 * «إيقاف النشر التلقائي لهذا العدد» / «إلغاء الإيقاف».
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Newspaper, WarningCircle, CheckCircle } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import {
  ENTRY_LIMITS,
  ISSUE_STATUS_AR,
  JOURNAL_BADGES,
  JOURNAL_SECTIONS,
  cleanMediaPath,
  dateAr,
  libraryLinksToText,
  periodLabelAr,
  sectionLabel,
  storedLibraryLinks,
  type JournalBadge,
  type JournalIssueStatus,
} from "@/lib/journal/journal";
import { AUTO_FIRST_PERIOD, autoScheduleAr, autoStateAr } from "@/lib/journal/journalAuto";

interface EntryRow {
  id: string;
  title: string;
  published_on: string;
  issuing_body: string | null;
  source_url: string | null;
  impact_lines: string[] | null;
  badge: JournalBadge | null;
  effective_on: string | null;
  status: "draft" | "approved";
  issue_id: string | null;
  source_key?: string | null;
  section_code?: string | null;
  image_path?: string | null;
  library_links?: unknown;
  is_featured?: boolean | null;
}

interface IssueRow {
  id: string;
  period_month: string;
  title: string;
  status: JournalIssueStatus;
  entries: number;
  sends: { sent: number; sunk: number; failed: number; sending: number };
  paths: { page: string; pdf: string };
  cover_path?: string | null;
  banner_path?: string | null;
  social_path?: string | null;
  open_to_registered_until?: string | null;
  approved_by?: string | null;
  /** l23: the automatic publication (null before 20261223_20). */
  auto?: { preview_sent_at: string | null; auto_publish_at: string | null; vetoed_at: string | null } | null;
}

/** The Riyadh day of a stored timestamp, for the date picker. */
function riyadhDayOf(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t + 3 * 3600_000).toISOString().slice(0, 10) : "";
}

interface Status {
  enabled: boolean;
  emailReady: boolean;
  pdfReady: boolean;
  optedIn: number | null;
  nextPeriod: string;
  /** l22: the owner's agent upload (whether the server key is set — never the key — and the switch). */
  agentUpload?: { configured: boolean; enabled: boolean };
  /** l23: the automatic publication switch, and whether its database columns exist. */
  autoPublish?: { enabled: boolean; schemaReady: boolean; previewRecipients?: number | null };
}

/** l22: a month's drafts as the server counts them (entries/bulk GET). */
interface BulkCounts {
  month: string;
  drafts: number;
  approvable: number;
  deletable: number;
  /** l26: drafts (December 2026 on) the journal gate held or an admin returned — approved one by one. */
  held?: number;
}

const EMPTY_FORM = {
  title: "",
  published_on: "",
  issuing_body: "",
  source_url: "",
  impact_lines: "",
  badge: "" as "" | JournalBadge,
  effective_on: "",
  section_code: "",
  image_path: "",
  library_links: "",
  is_featured: false,
};

type Notice = { ok: boolean; text: string } | null;

async function call(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: Record<string, unknown> | null }> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: { error: "تعذّر الاتصال — تحقّق من الشبكة وحاول مجدداً." } };
  }
}

const errText = (r: { body: Record<string, unknown> | null }, fallback: string) =>
  typeof r.body?.error === "string" ? (r.body.error as string) : fallback;

export default function AdminJournalPage() {
  const { isDark } = useTheme();
  const [entries, setEntries] = useState<EntryRow[] | null>(null);
  const [issues, setIssues] = useState<IssueRow[] | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [month, setMonth] = useState("");
  const [bulk, setBulk] = useState<BulkCounts | null>(null);

  const issueStatusById = useMemo(() => new Map((issues ?? []).map((i) => [i.id, i.status])), [issues]);

  const load = useCallback(async () => {
    setLoadError(null);
    const [e, i] = await Promise.all([call("/api/v1/admin/journal/entries"), call("/api/v1/admin/journal/issues")]);
    if (i.body?.status) setStatus(i.body.status as Status);
    if (!e.ok || !i.ok) {
      setLoadError(errText(e.ok ? i : e, "تعذّر تحميل المجلة الآن — حاول بعد قليل."));
      return;
    }
    setEntries((e.body?.data as EntryRow[]) ?? []);
    setIssues((i.body?.data as IssueRow[]) ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // l23: the preview e-mail links to #issue-<id> — scroll there once the issues are drawn.
  useEffect(() => {
    if (!issues?.length || typeof window === "undefined") return;
    const hash = window.location.hash;
    if (!hash.startsWith("#issue-")) return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [issues]);

  useEffect(() => {
    if (status && !month) setMonth(status.nextPeriod.slice(0, 7));
  }, [status, month]);

  // l22: the chosen month's drafts, counted on the server (refreshed with the list).
  const loadBulk = useCallback(async (forMonth: string) => {
    if (!/^\d{4}-\d{2}$/.test(forMonth)) {
      setBulk(null);
      return;
    }
    const r = await call(`/api/v1/admin/journal/entries/bulk?month=${forMonth}`);
    setBulk(r.ok ? ((r.body?.data as BulkCounts) ?? null) : null);
  }, []);

  useEffect(() => {
    if (month) void loadBulk(month);
  }, [month, entries, loadBulk]);

  async function bulkAction(action: "approve_drafts" | "delete_drafts") {
    if (busy || !bulk || bulk.month !== month) return;
    const n = action === "approve_drafts" ? bulk.approvable : bulk.deletable;
    if (n === 0) return;
    const label = periodLabelAr(`${month}-01`);
    // l27 (owner 6-Dec, no manual sign-off): what the code does — an approved
    // item is public at once (loadPublicJournal, while the journal is open),
    // and from December 2026 on the gate approves drafts by itself every hour
    // and the 28th builds the issue, so the press is optional.
    const automatic = `${month}-01` >= AUTO_FIRST_PERIOD;
    const question =
      action === "approve_drafts"
        ? `اعتماد ${n} من مسودات أخبار ${label} دفعة واحدة؟ يظهر كل خبر معتمد للقراء فور اعتماده (متى كانت المجلة مفتوحة)، ويدخل عدد الشهر عند بنائه.${
            automatic ? " ولا يتوقف شيء على هذا الزر: يفحص النظام المسودات آلياً كل ساعة ويعتمد ما يجتاز الفحص." : ""
          }`
        : `حذف ${n} من مسودات أخبار ${label} نهائياً؟ لا يمكن التراجع عن الحذف.`;
    if (!window.confirm(question)) return;
    setBusy(true);
    setNotice(null);
    const r = await call("/api/v1/admin/journal/entries/bulk", { method: "POST", body: JSON.stringify({ action, month }) });
    setBusy(false);
    if (!r.ok) {
      setNotice({ ok: false, text: errText(r, "لم يتم الإجراء — حاول مجدداً.") });
    } else {
      const d = r.body?.data as { done?: number; skipped?: number; held?: number } | undefined;
      const skipped = d?.skipped ? ` وتُرك ${d.skipped} لأنه داخل عدد أو تغيّر للتو.` : "";
      const held = d?.held ? ` ولم يُعتمد ${d.held} محجوز للمراجعة (أوقفه الفحص الآلي أو أعاده مشرف إلى مسودة) — راجعه واعتمده خبراً خبراً.` : "";
      setNotice({
        ok: true,
        text: action === "approve_drafts"
          ? `اعتُمد ${d?.done ?? 0} من الأخبار.${skipped}${held} ${
              automatic
                ? "تظهر الأخبار المعتمدة للقراء الآن، ويُبنى منها عدد الشهر تلقائياً يوم ٢٨ ويُنشر ما لم يُوقَف."
                : "تظهر الأخبار المعتمدة للقراء الآن؛ ابنِ عدد هذا الشهر ثم اعتمده ليُرسل."
            }`
          : `حُذف ${d?.done ?? 0} من المسودات.${skipped}`,
      });
    }
    await load();
  }

  function startEdit(row: EntryRow) {
    setEditing(row.id);
    setForm({
      title: row.title,
      published_on: row.published_on,
      issuing_body: row.issuing_body ?? "",
      source_url: row.source_url ?? "",
      impact_lines: (row.impact_lines ?? []).join("\n"),
      badge: row.badge ?? "",
      effective_on: row.effective_on ?? "",
      section_code: row.section_code ?? "",
      image_path: row.image_path ?? "",
      library_links: libraryLinksToText(row.library_links),
      is_featured: row.is_featured === true,
    });
    setNotice(null);
  }

  function resetForm() {
    setEditing(null);
    setForm(EMPTY_FORM);
  }

  async function saveEntry(ev: React.FormEvent) {
    ev.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const payload = { ...form, badge: form.badge || null, effective_on: form.effective_on || null, section_code: form.section_code || null };
    const r = editing
      ? await call(`/api/v1/admin/journal/entries/${editing}`, { method: "PATCH", body: JSON.stringify(payload) })
      : await call("/api/v1/admin/journal/entries", { method: "POST", body: JSON.stringify(payload) });
    setBusy(false);
    if (!r.ok) {
      setNotice({ ok: false, text: errText(r, "لم يُحفظ الخبر — حاول مجدداً.") });
      return;
    }
    // l27 (owner 6-Dec): from December 2026 on a saved draft goes through the
    // automatic gate (the server sets it pending); an edited APPROVED item is
    // returned to draft, and only an admin approves it again (q٤٢).
    const gated = String(payload.published_on ?? "") >= AUTO_FIRST_PERIOD;
    setNotice({
      ok: true,
      text: editing
        ? `حُفظ التعديل. إن كان الخبر معتمداً فقد عاد مسودة ويحتاج اعتماداً جديداً من مشرف.${gated ? " وإن كان مسودة فسيُفحص نصه الجديد آلياً قبل اعتماده." : ""}`
        : gated
          ? "أُضيف الخبر مسودةً، ويفحصه النظام آلياً خلال ساعة فيعتمده إن اجتاز الفحص، وإلا نُبّه المشرفون."
          : "أُضيف الخبر مسودةً. اعتمده ليظهر في المجلة.",
    });
    resetForm();
    await load();
  }

  async function entryAction(id: string, action: "approve" | "unapprove" | "delete") {
    if (busy) return;
    if (action === "delete" && !window.confirm("حذف هذا الخبر نهائياً؟")) return;
    setBusy(true);
    setNotice(null);
    const r =
      action === "delete"
        ? await call(`/api/v1/admin/journal/entries/${id}`, { method: "DELETE" })
        : await call(`/api/v1/admin/journal/entries/${id}`, { method: "PATCH", body: JSON.stringify({ action }) });
    setBusy(false);
    if (!r.ok) {
      setNotice({ ok: false, text: errText(r, "لم يتم الإجراء — حاول مجدداً.") });
      return;
    }
    setNotice({ ok: true, text: action === "approve" ? "اعتُمد الخبر." : action === "unapprove" ? "عاد الخبر مسودة." : "حُذف الخبر." });
    await load();
  }

  async function buildIssue(forMonth: string = month) {
    if (busy || !forMonth) return;
    setBusy(true);
    setNotice(null);
    const r = await call("/api/v1/admin/journal/issues", { method: "POST", body: JSON.stringify({ month: forMonth }) });
    setBusy(false);
    if (!r.ok) {
      setNotice({ ok: false, text: errText(r, "لم يُبنَ العدد — حاول مجدداً.") });
      return;
    }
    const d = r.body?.data as { entries?: number; rebuilt?: boolean } | undefined;
    setNotice({ ok: true, text: `${d?.rebuilt ? "أُعيد بناء" : "بُني"} العدد وفيه ${d?.entries ?? 0} من الأخبار. راجعه ثم اعتمده.` });
    await load();
  }

  async function saveIssue(id: string, patch: Record<string, string>) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const r = await call(`/api/v1/admin/journal/issues/${id}`, { method: "PATCH", body: JSON.stringify({ action: "update", ...patch }) });
    setBusy(false);
    setNotice(r.ok ? { ok: true, text: "حُفظت بيانات العدد." } : { ok: false, text: errText(r, "لم تُحفظ بيانات العدد — حاول مجدداً.") });
    await load();
  }

  async function issueAction(id: string, action: "approve" | "unapprove" | "send" | "veto" | "unveto") {
    if (busy) return;
    if (action === "send" && !window.confirm("إرسال دفعة من رسائل العدد إلى المشتركين في النشرة الآن؟")) return;
    if (action === "veto" && !window.confirm("إيقاف النشر التلقائي لهذا العدد؟ لن يُعتمد ولن يُرسل تلقائياً حتى تلغي الإيقاف، وتستطيع اعتماده وإرساله بنفسك.")) return;
    setBusy(true);
    setNotice(null);
    const r = await call(`/api/v1/admin/journal/issues/${id}`, { method: "PATCH", body: JSON.stringify({ action }) });
    setBusy(false);
    if (!r.ok) {
      setNotice({ ok: false, text: errText(r, "لم يتم الإجراء — حاول مجدداً.") });
      await load();
      return;
    }
    if (action === "send") {
      const d = r.body?.data as { sent?: number; sunk?: number; failed?: number; skippedAccounts?: number; done?: boolean } | undefined;
      setNotice({
        ok: true,
        text: d?.done
          ? "اكتمل إرسال العدد."
          : `أُرسلت دفعة: ${d?.sent ?? 0} رسالة، تعذّر ${d?.failed ?? 0}، وتُرك ${d?.skippedAccounts ?? 0} حساباً بلا بريد صالح أو موقوفاً. اضغط «إرسال» مجدداً للدفعة التالية حتى يكتمل.`,
      });
    } else if (action === "veto" || action === "unveto") {
      setNotice({
        ok: true,
        text: action === "veto"
          ? "أُوقف النشر التلقائي لهذا العدد. يبقى مسودة حتى تعتمده بنفسك أو تلغي الإيقاف."
          : "أُلغي الإيقاف: يُنشر العدد ويُرسل تلقائياً في موعده، أو في التشغيل التالي إن كان موعده قد مضى.",
      });
    } else {
      setNotice({ ok: true, text: action === "approve" ? "اعتُمد العدد. يُرسل الآن بزر «إرسال»، أو مع الإرسال التلقائي التالي. ولإيقافه قبل ذلك أعده إلى مسودة." : "عاد العدد مسودة." });
    }
    await load();
  }

  const card = `rounded-2xl border ${isDark ? "bg-[#0d1117] border-white/10" : "bg-white border-slate-200 shadow-sm"}`;
  const muted = isDark ? "text-slate-400" : "text-slate-600";
  const strong = isDark ? "text-white" : "text-slate-900";
  const input = `w-full rounded-xl border px-3 py-2 text-sm ${isDark ? "bg-black/30 border-white/10 text-white" : "bg-white border-slate-300 text-slate-900"}`;
  const btn = "px-3 py-1.5 rounded-xl text-sm font-bold disabled:opacity-50";
  const btnMain = `${btn} bg-[#0B3D2E] text-white`;
  const btnSoft = `${btn} border ${isDark ? "border-white/15 text-gray-300" : "border-slate-300 text-slate-700"}`;

  return (
    <div className="p-6 md:p-10 space-y-8 max-w-[1200px] mx-auto pb-32" dir="rtl">
      <div>
        <div className="flex items-center gap-3 mb-2">
          <Newspaper size={26} weight="duotone" className={isDark ? "text-emerald-300" : "text-emerald-700"} />
          <h1 className={`text-3xl font-black ${strong}`}>المجلة التشريعية</h1>
        </div>
        <p className={`text-sm ${muted}`}>
          أدخل الأخبار التشريعية؛ ومن أخبار ديسمبر ٢٠٢٦ يفحص النظام كل مسودة آلياً ويعتمد ما يجتاز الفحص، ويُبنى العدد الشهري ويُنشر تلقائياً لمن فعّل «النشرة الإخبارية» في إعداداته. وما قبل ذلك يُعتمد ويُبنى من هذه الصفحة.
        </p>
      </div>

      {status && (
        <section className={`${card} p-5 space-y-2 text-sm`} aria-label="حالة المجلة">
          <StatusLine ok={status.enabled} isDark={isDark}>
            {status.enabled ? (
              "المجلة مفعّلة: الصفحة العامة ظاهرة والإرسال متاح."
            ) : (
              <>
                المجلة مطفأة: الصفحة العامة تعرض «قيد التفعيل» ولا يُرسل أي عدد. تُفعَّل من{" "}
                <Link href="/dashboard/admin/features" className="underline font-bold">مفاتيح الميزات</Link>. إدخال الأخبار واعتمادها متاح الآن.
              </>
            )}
          </StatusLine>
          <StatusLine ok={status.emailReady} isDark={isDark}>
            {status.emailReady ? "البريد الإلكتروني مُعدّ على الخادم." : "البريد الإلكتروني غير مُعدّ على الخادم، فلا يمكن الإرسال."}
          </StatusLine>
          <StatusLine ok={status.pdfReady} isDark={isDark}>
            {status.pdfReady
              ? "ملف PDF للعدد يُولَّد على الخادم."
              : "مكوّن توليد ملف PDF غير مثبّت على الخادم: ترسل الرسالة رابط صفحة العدد، ويستطيع القارئ حفظها PDF من متصفحه."}
          </StatusLine>
          {status.agentUpload && (
            <StatusLine ok={status.agentUpload.configured && status.agentUpload.enabled} isDark={isDark}>
              {!status.agentUpload.configured ? (
                "رفع الوكيل: غير مُعدّ على الخادم بعد، فلا يُقبل أي رفع."
              ) : status.agentUpload.enabled ? (
                "رفع الوكيل: مفعّل — يرفع وكيلك أخبار الشهر وصورها مسوداتٍ تعتمدها هنا دفعة واحدة."
              ) : (
                <>
                  رفع الوكيل: موقوف. يُشغَّل من{" "}
                  <Link href="/dashboard/admin/features" className="underline font-bold">مفاتيح الميزات</Link>.
                </>
              )}
            </StatusLine>
          )}
          {status.autoPublish?.enabled && status.autoPublish.schemaReady && (!status.emailReady || status.autoPublish.previewRecipients === 0) && (
            <StatusLine ok={false} isDark={isDark}>
              {!status.emailReady
                ? "النشر التلقائي لا يعمل الآن: البريد غير مُعدّ على الخادم، فلن تُرسل معاينة العدد ولن يُنشر تلقائياً."
                : "النشر التلقائي لا يعمل الآن: لا يوجد مشرف رئيسي له بريد مسجّل، فلن تُرسل معاينة العدد ولن يُنشر تلقائياً."}
            </StatusLine>
          )}
          {status.autoPublish && (
            <StatusLine ok={status.autoPublish.enabled && status.autoPublish.schemaReady} isDark={isDark}>
              {!status.autoPublish.schemaReady ? (
                "النشر التلقائي: ملف قاعدة البيانات الخاص به لم يُنفَّذ بعد، فيُبنى العدد أول الشهر وتعتمده وترسله بنفسك."
              ) : status.autoPublish.enabled ? (
                autoScheduleAr()
              ) : (
                <>
                  النشر التلقائي: موقوف، فيُبنى العدد أول الشهر وتعتمده وترسله بنفسك. يُشغَّل من{" "}
                  <Link href="/dashboard/admin/features" className="underline font-bold">مفاتيح الميزات</Link>.
                </>
              )}
            </StatusLine>
          )}
          <p className={muted}>
            الحسابات المشتركة في النشرة الآن: {status.optedIn === null ? "تعذّر العدّ" : status.optedIn}
          </p>
        </section>
      )}

      {notice && (
        <div
          role="status"
          className={`flex items-start gap-2 text-sm p-4 rounded-2xl border ${
            notice.ok
              ? isDark ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-100" : "border-emerald-200 bg-emerald-50 text-emerald-900"
              : isDark ? "border-red-500/20 bg-red-500/10 text-red-100" : "border-red-200 bg-red-50 text-red-900"
          }`}
        >
          <WarningCircle size={18} weight="fill" className="mt-0.5 flex-shrink-0" />
          <span>{notice.text}</span>
        </div>
      )}

      {loadError && (
        <div className={`${card} p-5 flex flex-wrap items-center justify-between gap-3`}>
          <p role="alert" className={`text-sm ${isDark ? "text-red-200" : "text-red-700"}`}>{loadError}</p>
          <button type="button" onClick={() => void load()} className={btnMain}>إعادة المحاولة</button>
        </div>
      )}

      {/* ── entry form ── */}
      <section className={`${card} p-5 space-y-4`} aria-label={editing ? "تعديل خبر" : "خبر جديد"}>
        <h2 className={`text-lg font-black ${strong}`}>{editing ? "تعديل خبر" : "خبر جديد"}</h2>
        <form onSubmit={(e) => void saveEntry(e)} className="grid gap-4 md:grid-cols-2">
          <label className="md:col-span-2 space-y-1">
            <span className={`text-sm font-bold ${strong}`}>العنوان</span>
            <input className={input} required maxLength={ENTRY_LIMITS.titleMax} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="space-y-1">
            <span className={`text-sm font-bold ${strong}`}>تاريخ الخبر</span>
            <input type="date" className={input} required value={form.published_on} onChange={(e) => setForm({ ...form, published_on: e.target.value })} />
          </label>
          <label className="space-y-1">
            <span className={`text-sm font-bold ${strong}`}>الجهة المصدرة</span>
            <input className={input} maxLength={ENTRY_LIMITS.issuingBodyMax} value={form.issuing_body} onChange={(e) => setForm({ ...form, issuing_body: e.target.value })} />
          </label>
          <label className="md:col-span-2 space-y-1">
            <span className={`text-sm font-bold ${strong}`}>رابط المصدر</span>
            <input type="url" dir="ltr" className={input} maxLength={ENTRY_LIMITS.urlMax} placeholder="https://" value={form.source_url} onChange={(e) => setForm({ ...form, source_url: e.target.value })} />
          </label>
          <label className="md:col-span-2 space-y-1">
            <span className={`text-sm font-bold ${strong}`}>سطور الأثر (سطر لكل أثر، {ENTRY_LIMITS.impactLinesMax} على الأكثر)</span>
            <textarea className={`${input} min-h-[96px]`} value={form.impact_lines} onChange={(e) => setForm({ ...form, impact_lines: e.target.value })} />
          </label>
          <label className="space-y-1">
            <span className={`text-sm font-bold ${strong}`}>الشارة</span>
            <select className={input} value={form.badge} onChange={(e) => setForm({ ...form, badge: e.target.value as "" | JournalBadge })}>
              <option value="">بلا شارة</option>
              {(Object.keys(JOURNAL_BADGES) as JournalBadge[]).map((b) => (
                <option key={b} value={b}>{JOURNAL_BADGES[b]}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className={`text-sm font-bold ${strong}`}>تاريخ النفاذ</span>
            <input type="date" className={input} value={form.effective_on} onChange={(e) => setForm({ ...form, effective_on: e.target.value })} />
          </label>
          <label className="space-y-1">
            <span className={`text-sm font-bold ${strong}`}>قسم المكتبة</span>
            <select className={input} value={form.section_code} onChange={(e) => setForm({ ...form, section_code: e.target.value })}>
              <option value="">بلا قسم</option>
              {Object.entries(JOURNAL_SECTIONS).map(([code, name]) => (
                <option key={code} value={code}>{code} · {name}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className={`text-sm font-bold ${strong}`}>صورة الخبر (ملف مرفوع مع الموقع)</span>
            <input dir="ltr" className={input} placeholder="/journal/2026-11/news_x.webp" value={form.image_path} onChange={(e) => setForm({ ...form, image_path: e.target.value })} />
          </label>
          {cleanMediaPath(form.image_path) && (
            // eslint-disable-next-line @next/next/no-img-element -- preview of a hosted /journal/ picture
            <img src={cleanMediaPath(form.image_path)!} alt="" className="md:col-span-2 max-h-40 rounded-xl border object-cover" />
          )}
          <label className="md:col-span-2 space-y-1">
            <span className={`text-sm font-bold ${strong}`}>
              روابط المكتبة (سطر لكل رابط: التسمية | الرابط — {ENTRY_LIMITS.linksMax} على الأكثر؛ الرابط الذي فيه # رابطُ مادة)
            </span>
            <textarea
              dir="auto"
              className={`${input} min-h-[96px]`}
              placeholder={"نظام المعاملات التجارية | /laws/commercial-transactions-law-1448h\nالمادة 37 | /laws/commercial-transactions-law-1448h#commercial-transactions-law-1448h__art-37"}
              value={form.library_links}
              onChange={(e) => setForm({ ...form, library_links: e.target.value })}
            />
          </label>
          <label className="md:col-span-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.is_featured} onChange={(e) => setForm({ ...form, is_featured: e.target.checked })} />
            <span className={strong}>من «أبرز العدد» (تُعرض الثلاثة الأولى المؤشَّرة كبيرةً في صفحة المجلة)</span>
          </label>
          <p className={`md:col-span-2 text-xs ${muted}`}>
            الزائر يرى العنوان والتاريخ والصورة فقط؛ ويرى المشترك في المكتبة الشارة وتاريخ النفاذ والأثر والجهة والقسم وروابط المكتبة والمصدر.
          </p>
          <div className="md:col-span-2 flex gap-3">
            <button type="submit" disabled={busy} className={btnMain}>{editing ? "حفظ التعديل" : "إضافة الخبر"}</button>
            {editing && (
              <button type="button" onClick={resetForm} className={btnSoft}>إلغاء</button>
            )}
          </div>
        </form>
      </section>

      {/* ── entries ── */}
      <section className="space-y-3" aria-label="الأخبار">
        <h2 className={`text-lg font-black ${strong}`}>الأخبار</h2>
        <div className={`${card} p-4 flex flex-wrap items-end gap-3`} aria-label="اعتماد مسودات الشهر أو حذفها">
          <label className="space-y-1">
            <span className={`text-sm font-bold ${strong}`}>الشهر</span>
            <input type="month" className={input} value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
          <button
            type="button"
            disabled={busy || !bulk || bulk.month !== month || bulk.approvable === 0}
            onClick={() => void bulkAction("approve_drafts")}
            className={btnMain}
          >
            اعتماد كل المسودات ({bulk && bulk.month === month ? bulk.approvable : "…"})
          </button>
          <button
            type="button"
            disabled={busy || !bulk || bulk.month !== month || bulk.deletable === 0}
            onClick={() => void bulkAction("delete_drafts")}
            className={btnSoft}
          >
            حذف كل المسودات ({bulk && bulk.month === month ? bulk.deletable : "…"})
          </button>
          <p className={`text-xs ${muted} basis-full`}>
            يعمل على مسودات الشهر المختار كلها (بحسب تاريخ الخبر). لا يمسّ الأخبار المعتمدة، ولا يحذف مسودة داخل عدد.
          </p>
          {bulk && bulk.month === month && bulk.held !== undefined && bulk.held > 0 && (
            <p className={`text-xs ${muted} basis-full`}>
              لا يشمل الاعتماد الجماعي {bulk.held} من مسودات الشهر محجوزة للمراجعة (أوقفها الفحص الآلي أو أعادها مشرف إلى مسودة)؛ تُراجَع وتُعتمد خبراً خبراً.
            </p>
          )}
        </div>
        {entries === null && !loadError && <p className={`text-sm ${muted}`}>جارٍ التحميل…</p>}
        {entries && entries.length === 0 && <p className={`text-sm ${muted}`}>لا توجد أخبار بعد.</p>}
        {entries?.map((row) => {
          const inIssue = row.issue_id ? issueStatusById.get(row.issue_id) ?? "draft" : null;
          const locked = !!inIssue && inIssue !== "draft";
          return (
            <article key={row.id} className={`${card} p-4 space-y-2`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className={`font-bold ${strong}`}>{row.title}</h3>
                  <p className={`text-xs ${muted}`}>
                    {dateAr(row.published_on)}
                    {row.badge ? ` · ${JOURNAL_BADGES[row.badge]}` : ""}
                    {row.effective_on ? ` · النفاذ: ${dateAr(row.effective_on)}` : ""}
                    {row.section_code ? ` · ${sectionLabel(row.section_code)}` : ""}
                    {` · ${row.image_path ? "بصورة" : "بلا صورة"} · ${storedLibraryLinks(row.library_links).length} رابطاً`}
                    {row.source_key ? ` · حُمِّل (${row.source_key})` : ""}
                    {row.is_featured ? " · من أبرز العدد" : ""}
                  </p>
                </div>
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${row.status === "approved" ? "border-emerald-500/40 text-emerald-500" : isDark ? "border-white/15 text-gray-300" : "border-slate-300 text-slate-600"}`}>
                  {row.status === "approved" ? "معتمد" : "مسودة"}
                  {inIssue ? (locked ? " · في عدد معتمد" : " · في عدد قيد المراجعة") : ""}
                </span>
              </div>
              {locked ? (
                <p className={`text-xs ${muted}`}>الخبر داخل عدد معتمد أو مُرسل، فلا يُعدّل.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => startEdit(row)} className={btnSoft}>تعديل</button>
                  {row.status === "draft" ? (
                    <button type="button" disabled={busy} onClick={() => void entryAction(row.id, "approve")} className={btnMain}>اعتماد</button>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => void entryAction(row.id, "unapprove")} className={btnSoft}>إعادة إلى مسودة</button>
                  )}
                  <button type="button" disabled={busy} onClick={() => void entryAction(row.id, "delete")} className={btnSoft}>حذف</button>
                </div>
              )}
            </article>
          );
        })}
      </section>

      {/* ── issues ── */}
      <section className="space-y-3" aria-label="الأعداد الشهرية">
        <h2 className={`text-lg font-black ${strong}`}>الأعداد الشهرية</h2>
        <div className={`${card} p-4 flex flex-wrap items-end gap-3`}>
          <label className="space-y-1">
            <span className={`text-sm font-bold ${strong}`}>الشهر</span>
            <input type="month" className={input} value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
          <button type="button" disabled={busy || !month} onClick={() => void buildIssue(month)} className={btnMain}>بناء العدد من الأخبار المعتمدة</button>
          <p className={`text-xs ${muted} basis-full`}>
            {status?.autoPublish?.enabled && status.autoPublish.schemaReady
              ? "يُبنى عدد كل شهر تلقائياً يوم ٢٨ وتصلك معاينته بالبريد، ثم يُعتمد ويُرسل تلقائياً يوم ١ ما لم توقفه. ويمكنك قبل ذلك بناؤه أو اعتماده وإرساله بنفسك. "
              : "يُبنى العدد تلقائياً أول كل شهر ميلادي عن الشهر السابق، ويبقى بانتظار اعتمادك. "}
            الاعتماد إذنٌ بالإرسال: يُرسل العدد المعتمد بزر «إرسال» أو مع الإرسال التلقائي التالي. إعادة البناء متاحة ما دام العدد لم يُعتمد.
          </p>
        </div>
        {issues && issues.length === 0 && <p className={`text-sm ${muted}`}>لم يُبنَ أي عدد بعد.</p>}
        {issues?.map((iss) => {
          const autoState = iss.auto && status?.autoPublish?.schemaReady
            ? autoStateAr(
                { id: iss.id, period_month: iss.period_month, status: iss.status, approved_by: iss.approved_by ?? null, ...iss.auto },
                { enabled: !!status.autoPublish.enabled },
              )
            : null;
          const vetoable = !!iss.auto && iss.status === "draft" && iss.period_month >= AUTO_FIRST_PERIOD;
          return (
          <article key={iss.id} id={`issue-${iss.id}`} className={`${card} p-4 space-y-2 scroll-mt-24`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className={`font-bold ${strong}`}>{iss.title}</h3>
                <p className={`text-xs ${muted}`}>
                  {periodLabelAr(iss.period_month)} · {iss.entries} خبر · {ISSUE_STATUS_AR[iss.status]}
                  {iss.status === "sending" || iss.status === "sent"
                    ? ` · أُرسل ${iss.sends.sent}، تعذّر ${iss.sends.failed}${iss.sends.sunk ? `، حسابات اختبار ${iss.sends.sunk}` : ""}`
                    : ""}
                </p>
              </div>
            </div>
            {autoState && (
              <p
                role="status"
                className={`text-xs ${
                  autoState.tone === "warn" ? (isDark ? "text-amber-300" : "text-amber-700")
                    : autoState.tone === "ok" ? (isDark ? "text-emerald-300" : "text-emerald-800")
                    : muted
                }`}
              >
                {autoState.text}
              </p>
            )}
            <IssueFields iss={iss} busy={busy} input={input} btnSoft={btnSoft} muted={muted} onSave={(patch) => void saveIssue(iss.id, patch)} />
            <div className="flex flex-wrap gap-2">
              <a href={iss.paths.page} target="_blank" rel="noopener noreferrer" className={btnSoft}>معاينة العدد</a>
              {status?.pdfReady && (
                <a href={iss.paths.pdf} target="_blank" rel="noopener noreferrer" className={btnSoft}>PDF</a>
              )}
              {iss.status === "draft" && (
                <>
                  <button type="button" disabled={busy} onClick={() => void buildIssue(iss.period_month.slice(0, 7))} className={btnSoft}>إعادة البناء</button>
                  <button type="button" disabled={busy || iss.entries === 0} onClick={() => void issueAction(iss.id, "approve")} className={btnMain}>اعتماد العدد</button>
                </>
              )}
              {iss.status === "approved" && (
                <button type="button" disabled={busy} onClick={() => void issueAction(iss.id, "unapprove")} className={btnSoft}>إعادة إلى مسودة</button>
              )}
              {(iss.status === "approved" || iss.status === "sending") && (
                <button
                  type="button"
                  disabled={busy || !status?.enabled || !status?.emailReady}
                  onClick={() => void issueAction(iss.id, "send")}
                  className={btnMain}
                  title={!status?.enabled ? "المجلة مطفأة" : !status?.emailReady ? "البريد غير مُعدّ" : undefined}
                >
                  {iss.status === "sending" ? "إرسال الدفعة التالية" : "إرسال"}
                </button>
              )}
              {vetoable && (iss.auto?.vetoed_at ? (
                <button type="button" disabled={busy} onClick={() => void issueAction(iss.id, "unveto")} className={btnSoft}>
                  إلغاء الإيقاف
                </button>
              ) : (
                <button type="button" disabled={busy} onClick={() => void issueAction(iss.id, "veto")} className={btnSoft}>
                  إيقاف النشر التلقائي لهذا العدد
                </button>
              ))}
            </div>
          </article>
          );
        })}
      </section>
    </div>
  );
}

/** l21: an issue's pictures (while a draft) and its open-to-registered date. */
function IssueFields({
  iss, busy, input, btnSoft, muted, onSave,
}: {
  iss: IssueRow;
  busy: boolean;
  input: string;
  btnSoft: string;
  muted: string;
  onSave: (patch: Record<string, string>) => void;
}) {
  const [cover, setCover] = useState(iss.cover_path ?? "");
  const [banner, setBanner] = useState(iss.banner_path ?? "");
  const [social, setSocial] = useState(iss.social_path ?? "");
  const [until, setUntil] = useState(riyadhDayOf(iss.open_to_registered_until));
  const draft = iss.status === "draft";
  return (
    <div className="grid gap-2 md:grid-cols-4 text-sm">
      {draft ? (
        <>
          <input dir="ltr" className={input} aria-label="غلاف العدد" placeholder="/journal/2026-11/cover_a4.webp" value={cover} onChange={(e) => setCover(e.target.value)} />
          <input dir="ltr" className={input} aria-label="بنر العدد" placeholder="/journal/2026-11/banner_16x9.webp" value={banner} onChange={(e) => setBanner(e.target.value)} />
          <input dir="ltr" className={input} aria-label="بطاقة المشاركة" placeholder="/journal/2026-11/social_card_4x5.png" value={social} onChange={(e) => setSocial(e.target.value)} />
          <button type="button" disabled={busy} className={btnSoft} onClick={() => onSave({ cover_path: cover, banner_path: banner, social_path: social })}>
            حفظ صور العدد
          </button>
        </>
      ) : (
        <p className={`md:col-span-4 text-xs ${muted}`}>
          {iss.cover_path ? "بغلاف" : "بلا غلاف"} · {iss.banner_path ? "ببنر" : "بلا بنر"} · {iss.social_path ? "ببطاقة مشاركة" : "بلا بطاقة مشاركة"}
        </p>
      )}
      <label className="md:col-span-3 flex flex-wrap items-center gap-2">
        <span className={`text-xs ${muted}`}>مفتوح كاملاً لكل حساب مسجّل حتى (فارغ = للمشتركين فقط؛ العدد الأول يُفتح شهراً تلقائياً عند بدء إرساله):</span>
        <input type="date" className={`${input} max-w-[180px]`} value={until} onChange={(e) => setUntil(e.target.value)} />
      </label>
      <button type="button" disabled={busy} className={btnSoft} onClick={() => onSave({ open_to_registered_until: until })}>
        حفظ تاريخ الفتح
      </button>
    </div>
  );
}

function StatusLine({ ok, isDark, children }: { ok: boolean; isDark: boolean; children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2">
      {ok ? (
        <CheckCircle size={18} weight="fill" className="text-emerald-500 mt-0.5 flex-shrink-0" />
      ) : (
        <WarningCircle size={18} weight="fill" className={`${isDark ? "text-amber-300" : "text-amber-600"} mt-0.5 flex-shrink-0`} />
      )}
      <span className={isDark ? "text-gray-300" : "text-slate-800"}>{children}</span>
    </p>
  );
}
