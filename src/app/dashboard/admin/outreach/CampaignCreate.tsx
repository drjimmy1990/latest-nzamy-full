"use client";

/**
 * Creating a campaign for the contacts picked in «جهات الاتصال»:
 *   GET  templates                → { templates: OutreachTemplate[] } (approved only)
 *   POST media (multipart `file`) → { url }   header image, jpeg/png ≤ 5 MB
 *   POST campaigns { name, templateName, templateLanguage, mapping, headerMediaUrl, contactIds, filters, retest }
 *     → { campaign, skipped: { optedOut, alreadySent, missing } }
 *   POST campaigns { …the same, dryRun: true } → { eligible, skipped, retestOffer } (nothing written)
 * The server re-fetches the template, builds each contact's params and drops
 * anyone who opted out meanwhile or was already sent this template (review C3).
 * Owner's note 4: the confirmation asks the server first (dryRun), so the
 * count it shows is the count the create will queue, by the same rule, with
 * who is left out and why; «إنشاء» waits for that count. When every picked
 * contact is one of the super admin's test numbers and some already had the
 * template, the server offers a re-test (retestOffer) and the box below sends
 * it again to those numbers only. The confirmation also shows the room left
 * today (GET campaigns' dailyLimit − sent24h). Creating does NOT send. Sending
 * starts from the campaign's page («بدء الإرسال»).
 * Owner's package 2026-12-07 §3 item 2: the campaign's kind for the
 * auto-reply (autoReplyTrack — founder / library), preset from the
 * template's name (trackOfTemplate), sent with the create.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowClockwise, ImageSquare, Trash, Warning } from "@phosphor-icons/react";
import { call, callIdempotent, jsonInit } from "./api";
import {
  FIELD_AR,
  HEADER_FORMAT_AR,
  defaultMapping,
  fmtDay,
  fmtNum,
  mappingProblems,
  orderedSlots,
  previewParams,
  previewSkippedNote,
} from "./outreachUi";
import type { CreateSkipped } from "./outreachUi";
import TemplateView from "./TemplateView";
import { AUTO_REPLY_TRACKS, AUTO_REPLY_TRACK_AR, trackOfTemplate } from "@/lib/outreach/autoReplyMedia";
import type { AutoReplyTrack, Campaign, OutreachSettings, OutreachTemplate, PickedSet, VarSource } from "./types";
import { Loading, Notice, SectionTitle, btnDanger, btnGhost, btnPrimary, card, inputCls, labelCls } from "./ui";

type FieldName = Extract<VarSource, { kind: "field" }>["field"];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const keyOf = (t: Pick<OutreachTemplate, "name" | "language">) => `${t.name}|${t.language}`;
/** The server's answer to the confirmation's dryRun. */
type Preview = { eligible: number; skipped: CreateSkipped; retestOffer: boolean };
const NO_SKIPS: CreateSkipped = { optedOut: 0, alreadySent: 0, missing: 0 };

type Props = {
  picked: PickedSet;
  clearPicked: () => void;
  settings: OutreachSettings | null;
  sent24h: number | null;
  /** GET campaigns' dailyLimit (the server's number); the settings' copy is the fallback. */
  dailyLimit: number | null;
  onCreated: (c: Campaign, skipped: CreateSkipped | null) => void;
  goToContacts: () => void;
};

export default function CampaignCreate({ picked, clearPicked, settings, sent24h, dailyLimit, onCreated, goToContacts }: Props) {
  const [templates, setTemplates] = useState<OutreachTemplate[] | null>(null);
  const [tplError, setTplError] = useState<string | null>(null);
  const [unsupported, setUnsupported] = useState(0);
  const [tplKey, setTplKey] = useState("");
  const [mapping, setMapping] = useState<VarSource[]>([]);
  const [headerUrl, setHeaderUrl] = useState<string | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [step, setStep] = useState<"edit" | "confirm">("edit");
  const [ack, setAck] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [retest, setRetest] = useState(false);
  /** §3: the auto-reply this campaign's material requests get ("" → read from the template's name). */
  const [track, setTrack] = useState<AutoReplyTrack | "">("");
  /** A later dryRun (or a return to editing) makes an earlier answer stale. */
  const previewSeq = useRef(0);

  const loadTemplates = async () => {
    setTplError(null);
    const r = await call<{ templates: OutreachTemplate[]; unsupported?: number }>("templates");
    if (r.ok && Array.isArray(r.body?.templates)) {
      setTemplates(r.body.templates);
      setUnsupported(typeof r.body.unsupported === "number" ? r.body.unsupported : 0);
    } else {
      setTplError(r.ok ? "وصلت القوالب بصيغة غير متوقعة." : r.error);
      setTemplates((cur) => cur ?? []);
    }
  };

  useEffect(() => {
    let live = true;
    void call<{ templates: OutreachTemplate[]; unsupported?: number }>("templates").then((r) => {
      if (!live) return;
      if (r.ok && Array.isArray(r.body?.templates)) {
        setTemplates(r.body.templates);
        setUnsupported(typeof r.body.unsupported === "number" ? r.body.unsupported : 0);
      } else {
        setTplError(r.ok ? "وصلت القوالب بصيغة غير متوقعة." : r.error);
        setTemplates([]);
      }
    });
    return () => {
      live = false;
    };
  }, []);

  /** Back to editing: the server's count no longer matches what is on screen. */
  function toEdit() {
    previewSeq.current += 1;
    setStep("edit");
    setAck(false);
    setPreview(null);
    setPreviewBusy(false);
    setPreviewError(null);
    setRetest(false);
  }

  // a new pick starts the confirmation over
  useEffect(() => {
    toEdit();
    setCreateError(null);
  }, [picked.pickedAt]);

  const template = useMemo(() => (templates ?? []).find((t) => keyOf(t) === tplKey) ?? null, [templates, tplKey]);
  const slots = template ? orderedSlots(template) : [];
  const problems = template ? mappingProblems(template, mapping) : [];
  const recipients = picked.ids.length;

  function chooseTemplate(key: string) {
    setTplKey(key);
    toEdit();
    setHeaderUrl(null);
    setUploadError(null);
    const t = (templates ?? []).find((x) => keyOf(x) === key);
    setMapping(t ? defaultMapping(t) : []);
    setTrack(t ? trackOfTemplate(t.name) ?? "" : "");
    if (t && !nameTouched) setName(`${t.name} — ${fmtDay(new Date().toISOString())}`);
  }

  function setSlot(i: number, v: VarSource) {
    setMapping((m) => m.map((x, j) => (j === i ? v : x)));
    toEdit();
  }

  async function uploadHeader(file: File | undefined) {
    setUploadError(null);
    if (!file) return;
    if (file.type !== "image/jpeg" && file.type !== "image/png") {
      setUploadError("الصورة يجب أن تكون JPG أو PNG.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setUploadError("حجم الصورة أكبر من ٥ ميغابايت.");
      return;
    }
    setUploadBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    const r = await call<{ url: string }>("media", { method: "POST", body: fd });
    setUploadBusy(false);
    if (!r.ok || typeof r.body?.url !== "string") {
      setUploadError(r.ok ? "وصل رد غير متوقع من رفع الصورة." : r.error);
      return;
    }
    setHeaderUrl(r.body.url);
    toEdit();
  }

  function campaignBody() {
    if (!template) return null;
    return {
      name: name.trim(),
      templateName: template.name,
      templateLanguage: template.language,
      mapping,
      headerMediaUrl: template.header?.format === "IMAGE" ? headerUrl : null,
      contactIds: picked.ids,
      filters: picked.filters,
      autoReplyTrack: track || null,
    };
  }

  /** Owner's note 4: ask the server who the create would queue (nothing is written). */
  async function loadPreview(withRetest: boolean) {
    const body = campaignBody();
    if (!body) return;
    const seq = ++previewSeq.current;
    setPreview(null);
    setPreviewError(null);
    setPreviewBusy(true);
    // a read: safe to repeat on a passing 502
    const r = await callIdempotent<{ eligible?: unknown; skipped?: CreateSkipped; retestOffer?: unknown }>(
      "campaigns",
      jsonInit("POST", { ...body, dryRun: true, retest: withRetest }),
    );
    if (seq !== previewSeq.current) return;
    setPreviewBusy(false);
    if (!r.ok || typeof r.body?.eligible !== "number") {
      setPreviewError(r.ok ? "وصل رد غير متوقع عند حساب المستلمين." : r.error);
      return;
    }
    setPreview({ eligible: r.body.eligible, skipped: r.body.skipped ?? NO_SKIPS, retestOffer: r.body.retestOffer === true });
  }

  function goConfirm() {
    setStep("confirm");
    setAck(false);
    setRetest(false);
    setCreateError(null);
    void loadPreview(false);
  }

  function chooseRetest(on: boolean) {
    setRetest(on);
    setAck(false);
    void loadPreview(on);
  }

  async function create() {
    const body = campaignBody();
    if (!body || problems.length > 0 || !ack || creating || !preview || previewBusy || preview.eligible === 0) return;
    setCreating(true);
    setCreateError(null);
    const r = await call<{ campaign: Campaign; skipped?: CreateSkipped }>(
      "campaigns",
      jsonInit("POST", {
        ...body,
        retest,
      }),
    );
    setCreating(false);
    if (!r.ok || !r.body?.campaign?.id) {
      setCreateError(r.ok ? "وصل رد غير متوقع عند إنشاء الحملة." : r.error);
      return;
    }
    clearPicked();
    onCreated(r.body.campaign, r.body.skipped ?? null);
  }

  const limit = dailyLimit ?? settings?.daily_limit ?? null;
  const room = limit !== null && sent24h !== null ? Math.max(0, limit - sent24h) : null;
  const intervalS = settings ? settings.send_interval_ms / 1000 : null;
  /** The server's count once it arrived; the picked count until then. */
  const count = preview?.eligible ?? recipients;
  const minutes = intervalS ? Math.ceil((count * intervalS) / 60) : null;
  const skippedNote = preview ? previewSkippedNote(preview.skipped) : null;
  const previewContacts: { id: string; full_name: string | null; city: string | null; office_name: string | null }[] =
    picked.sample.length > 0 ? picked.sample : [{ id: "none", full_name: null, city: null, office_name: null }];
  const canConfirm = !!template && problems.length === 0 && name.trim() !== "" && !uploadBusy && recipients > 0;

  return (
    <section className={`${card} space-y-5 p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionTitle
          hint={
            <>
              المختارون: <span className="font-bold text-white">{fmtNum(recipients)}</span> {picked.random ? "اختيروا عشوائياً" : "من أول القائمة"} من أصل{" "}
              {fmtNum(picked.total)} مطابقاً.
            </>
          }
        >
          حملة جديدة
        </SectionTitle>
        <div className="flex gap-2">
          <button type="button" className={btnGhost} onClick={goToContacts}>
            تغيير الاختيار
          </button>
          <button type="button" className={btnGhost} onClick={clearPicked}>
            إلغاء
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <div>
            <label className={labelCls} htmlFor="camp-name">
              اسم الحملة (للمتابعة داخلياً فقط)
            </label>
            <input
              id="camp-name"
              className={inputCls}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setNameTouched(true);
              }}
              maxLength={120}
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className={labelCls} htmlFor="camp-template">
                القالب (المعتمدة من واتساب فقط)
              </label>
              <button type="button" onClick={() => void loadTemplates()} className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200">
                <ArrowClockwise size={11} /> تحديث القوالب
              </button>
            </div>
            {templates === null ? (
              <Loading label="جارٍ جلب القوالب من Zernio…" />
            ) : (
              <select id="camp-template" className={inputCls} value={tplKey} onChange={(e) => chooseTemplate(e.target.value)}>
                <option value="">— اختر قالباً —</option>
                {templates.map((t) => (
                  <option key={keyOf(t)} value={keyOf(t)}>
                    {t.name} ({t.language}){t.header ? ` — رأس: ${HEADER_FORMAT_AR[t.header.format] ?? t.header.format}` : ""} — {t.category}
                  </option>
                ))}
              </select>
            )}
            {tplError ? <p className="mt-1 text-[12px] text-red-300">تعذّر جلب القوالب: {tplError}</p> : null}
            {templates && templates.length === 0 && !tplError ? (
              <p className="mt-1 text-[12px] text-amber-300">لا يوجد قالب معتمد في حساب واتساب. اعتمد قالباً في Zernio أولاً.</p>
            ) : null}
            {unsupported > 0 ? (
              <p className="mt-1 text-[11px] text-zinc-500">
                قوالب لا تدعمها هذه الصفحة فلم تُعرض: {fmtNum(unsupported)} (متغيرات بأسماء بدل الأرقام، أو رأس من نوع غير الصورة والفيديو والمستند والنص).
              </p>
            ) : null}
          </div>

          {template ? (
            <>
              {slots.length > 0 ? (
                <div className="space-y-3">
                  <p className={labelCls}>متغيرات القالب</p>
                  {slots.map((s, i) => {
                    const m = mapping[i];
                    if (!m) return null;
                    return (
                      <div key={s.slot} className="rounded-xl border border-white/[0.06] bg-zinc-950/30 p-3">
                        <p className="mb-2 text-[12px] font-bold text-zinc-200">
                          {s.label}
                          {s.example ? <span className="ms-2 font-normal text-zinc-500">مثال القالب: {s.example}</span> : null}
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <select
                            aria-label={`مصدر ${s.label}`}
                            className={inputCls}
                            value={m.kind === "text" ? "__text" : m.field}
                            onChange={(e) => {
                              const v = e.target.value;
                              if (v === "__text") setSlot(i, { kind: "text", value: m.kind === "text" ? m.value : s.example ?? "" });
                              else setSlot(i, { kind: "field", field: v as FieldName, fallback: m.kind === "field" ? m.fallback : "الزميل" });
                            }}
                          >
                            {(Object.keys(FIELD_AR) as FieldName[]).map((f) => (
                              <option key={f} value={f}>
                                من بيانات المحامي: {FIELD_AR[f]}
                              </option>
                            ))}
                            <option value="__text">نص ثابت للجميع</option>
                          </select>
                          {m.kind === "text" ? (
                            <input
                              aria-label={`نص ${s.label}`}
                              className={inputCls}
                              value={m.value}
                              placeholder="النص الثابت"
                              onChange={(e) => setSlot(i, { kind: "text", value: e.target.value })}
                            />
                          ) : (
                            <input
                              aria-label={`القيمة البديلة لـ ${s.label}`}
                              className={inputCls}
                              value={m.fallback}
                              placeholder="إن لم تتوفر القيمة (مثل: الزميل)"
                              onChange={(e) => setSlot(i, { kind: "field", field: m.field, fallback: e.target.value })}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[12px] text-zinc-400">لا متغيرات في هذا القالب.</p>
              )}

              <div>
                <label className={labelCls} htmlFor="camp-track">
                  الرد الآلي عند طلب الفيديو والبروشور
                </label>
                <select id="camp-track" className={inputCls} value={track} onChange={(e) => setTrack(e.target.value as AutoReplyTrack | "")}>
                  {AUTO_REPLY_TRACKS.map((t) => (
                    <option key={t} value={t}>
                      {AUTO_REPLY_TRACK_AR[t]}
                    </option>
                  ))}
                  <option value="">حسب اسم القالب، وإلا الرد النصي العام</option>
                </select>
                <p className="mt-1 text-[11px] leading-5 text-zinc-500">اختير من اسم القالب؛ غيّره إن لم يطابق الحملة. ملفاته وروابطه في «الإعدادات».</p>
              </div>

              {template.header?.format === "IMAGE" ? (
                <div className="space-y-2">
                  <p className={labelCls}>صورة رأس الرسالة</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className={`${btnGhost} cursor-pointer`}>
                      <ImageSquare size={14} />
                      {uploadBusy ? "جارٍ الرفع…" : headerUrl ? "تغيير الصورة" : "رفع صورة لهذه الحملة"}
                      <input
                        type="file"
                        accept="image/jpeg,image/png"
                        className="sr-only"
                        disabled={uploadBusy}
                        onChange={(e) => {
                          void uploadHeader(e.target.files?.[0]);
                          e.target.value = "";
                        }}
                      />
                    </label>
                    {headerUrl ? (
                      <button type="button" className={btnGhost} onClick={() => setHeaderUrl(null)}>
                        <Trash size={14} /> استخدام صورة القالب
                      </button>
                    ) : null}
                  </div>
                  <p className="text-[11px] leading-5 text-zinc-400">
                    JPG أو PNG حتى ٥ ميغابايت، تُحفظ في تخزين المنصة ويُرسل رابطها مع كل رسالة. إن لم ترفع صورة تُرسل صورة القالب المعتمدة لدى
                    واتساب.
                  </p>
                  {uploadError ? <p className="text-[12px] text-red-300">{uploadError}</p> : null}
                </div>
              ) : template.header && template.header.format !== "TEXT" ? (
                <p className="text-[12px] text-zinc-400">
                  رأس القالب {HEADER_FORMAT_AR[template.header.format] ?? template.header.format}: يُرسل الملف المعتمد في القالب نفسه.
                </p>
              ) : null}

              {problems.length > 0 ? (
                <Notice tone="warn">
                  {problems.map((p) => (
                    <span key={p} className="block">
                      {p}
                    </span>
                  ))}
                </Notice>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="space-y-3">
          {template ? (
            <>
              <p className={labelCls}>القالب كما في واتساب</p>
              <TemplateView template={template} headerImageUrl={headerUrl} />
              <p className={`${labelCls} pt-2`}>
                {picked.sample.length === 0
                  ? "معاينة بالقيم البديلة (لم نجد بيانات المختارين لعرضها)"
                  : picked.sampleIsExample
                    ? "معاينة على أمثلة من القائمة (ليست بالضرورة من المختارين عشوائياً)"
                    : `معاينة لأول ${fmtNum(picked.sample.length)} من المختارين`}
              </p>
              <div className="space-y-3">
                {previewContacts.map((c) => (
                  <div key={c.id}>
                    <p className="mb-1 text-[11px] text-zinc-400">{c.full_name ?? "بلا اسم"}{c.city ? ` — ${c.city}` : ""}</p>
                    <TemplateView template={template} params={previewParams(template, mapping, c)} headerImageUrl={headerUrl} compact />
                  </div>
                ))}
              </div>
              <p className="text-[11px] leading-5 text-zinc-500">
                المعاينة تقريبية؛ الخادم يبني متغيرات كل محامٍ عند إنشاء الحملة ويُرسلها كما بناها.
              </p>
            </>
          ) : (
            <p className="text-[12px] text-zinc-400">اختر قالباً لترى شكله ومعاينته.</p>
          )}
        </div>
      </div>

      {step === "edit" ? (
        <button type="button" className={btnPrimary} disabled={!canConfirm} onClick={goConfirm}>
          متابعة إلى التأكيد
        </button>
      ) : (
        <div className="space-y-3 rounded-xl border-2 border-rose-500/50 bg-rose-950/40 p-4">
          <p className="flex items-center gap-2 text-[15px] font-bold text-rose-200">
            <Warning size={18} weight="fill" /> تأكيد قبل الإنشاء
          </p>
          <ul className="list-disc space-y-1.5 ps-5 text-[13px] leading-6 text-rose-100">
            <li>
              {preview ? (
                <>
                  عدد من سيصلهم القالب <span dir="ltr" className="font-mono">«{template?.name}»</span>:{" "}
                  <span className="text-[16px] font-black text-white">{fmtNum(preview.eligible)}</span> من {fmtNum(recipients)} مختاراً. لا يُرسل شيء
                  قبل أن تضغط «بدء الإرسال» في صفحة الحملة، ومن يوقف العرض قبل دوره يُتخطى.
                  {skippedNote ? <span className="block text-rose-200">{skippedNote}</span> : null}
                  {preview.eligible === 0 ? (
                    <span className="block font-bold text-amber-200">لن يصل القالب إلى أحد من المختارين، فلا تُنشأ الحملة.</span>
                  ) : null}
                </>
              ) : previewError ? (
                <span className="block">
                  تعذّر حساب المستلمين: {previewError}{" "}
                  <button type="button" className="underline" onClick={() => void loadPreview(retest)}>
                    إعادة المحاولة
                  </button>
                </span>
              ) : (
                "جارٍ حساب من سيصلهم القالب على الخادم…"
              )}
            </li>
            <li>
              الحد اليومي: {limit !== null ? <span className="font-bold text-white">{fmtNum(limit)}</span> : "—"} (أرقام مختلفة خلال أي ٢٤ ساعة، لكل الحملات
              معاً).
              {room !== null ? (
                <>
                  {" "}
                  المتاح الآن: <span className="font-bold text-white">{fmtNum(room)}</span>.
                </>
              ) : null}
              {limit !== null && count > (room ?? limit) ? (
                <span className="block font-bold text-amber-200">
                  العدد أكبر من {room !== null ? "المتاح الآن" : "الحد اليومي"}: سيتوقف الإرسال عند بلوغ الحد، وتكمل الحملة في اليوم التالي بالضغط على
                  «متابعة الإرسال».
                </span>
              ) : null}
            </li>
            {minutes !== null ? (
              <li>
                رسالة كل {intervalS} ثانية، فيستغرق الإرسال قرابة {fmtNum(minutes)} دقيقة، ويجب أن تبقى هذه الصفحة مفتوحة طوال ذلك.
              </li>
            ) : null}
          </ul>
          {preview?.retestOffer || retest ? (
            <label className="flex items-start gap-2 rounded-lg border border-amber-400/40 bg-amber-950/40 p-3 text-[12px] leading-6 text-amber-100">
              <input type="checkbox" className="mt-1.5" checked={retest} disabled={previewBusy || creating} onChange={(e) => chooseRetest(e.target.checked)} />
              <span>
                <span className="font-bold">إعادة إرسال القالب نفسه لأرقام الاختبار</span> (للمشرف الأعلى وحده): المختارون كلهم من أرقام
                الاختبار المضبوطة في الإعدادات، فيُعاد إرسال القالب لمن وصله منهم. لا يُعاد لأي رقم آخر، ولا لمن أوقف العرض.
              </span>
            </label>
          ) : null}
          <label className="flex items-center gap-2 text-[13px] font-bold text-white">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            راجعت القالب والمعاينة والعدد.
          </label>
          {createError ? <Notice tone="error">{createError}</Notice> : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnDanger} disabled={!ack || creating || !preview || previewBusy || preview.eligible === 0} onClick={() => void create()}>
              {creating ? "جارٍ الإنشاء…" : `إنشاء الحملة (المستلمون: ${preview ? fmtNum(preview.eligible) : "…"})`}
            </button>
            <button type="button" className={btnGhost} disabled={creating} onClick={toEdit}>
              رجوع للتعديل
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
