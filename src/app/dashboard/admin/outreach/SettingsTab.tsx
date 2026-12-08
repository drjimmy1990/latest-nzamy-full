"use client";

/**
 * «الإعدادات» — GET|PUT settings → { settings, viewer }: the video and brochure links of
 * the auto-reply, its text, the stop reply, the stop keywords, the daily limit
 * and the interval between two messages. Empty links = no auto-reply (the
 * request then waits in «الردود والمتابعة»).
 * Owner's note 4: the test numbers (test_phones) — the only numbers a
 * template may be sent to again; shown to every admin, changed by a super
 * admin only (the PUT refuses anyone else), hidden until 20270101_10 ran.
 */
import { useEffect, useState } from "react";
import { ArrowClockwise, FloppyDisk, Info } from "@phosphor-icons/react";
import { adminToast } from "@/components/admin/adminToast";
import { call, jsonInit } from "./api";
import { fmtDateTime, isHttpsUrl, parseKeywords } from "./outreachUi";
import type { OutreachSettings } from "./types";
import { Loading, Notice, SectionTitle, btnGhost, btnPrimary, card, inputCls, labelCls } from "./ui";

type Form = {
  video_url: string;
  brochure_url: string;
  auto_reply_text: string;
  stop_reply_text: string;
  stop_keywords: string;
  daily_limit: string;
  interval_s: string;
  test_phones: string;
};

function toForm(s: OutreachSettings): Form {
  return {
    video_url: s.video_url ?? "",
    brochure_url: s.brochure_url ?? "",
    auto_reply_text: s.auto_reply_text ?? "",
    stop_reply_text: s.stop_reply_text ?? "",
    stop_keywords: (s.stop_keywords ?? []).join("، "),
    daily_limit: String(s.daily_limit ?? ""),
    interval_s: String((s.send_interval_ms ?? 2500) / 1000),
    test_phones: (s.test_phones ?? []).join("\n"),
  };
}

/** The auto-reply as a lawyer named «محمد العتيبي» would get it (a missing link's line is dropped). */
function autoReplyPreview(f: Form): string | null {
  const video = f.video_url.trim();
  const brochure = f.brochure_url.trim();
  if (!video && !brochure) return null;
  return f.auto_reply_text
    .split("\n")
    .filter((line) => !(line.includes("{video}") && !video) && !(line.includes("{brochure}") && !brochure))
    .join("\n")
    .replaceAll("{name}", "محمد العتيبي")
    .replaceAll("{video}", video)
    .replaceAll("{brochure}", brochure);
}

type Props = {
  settings: OutreachSettings | null;
  loadError: string | null;
  onReload: () => void;
  onSaved: (s: OutreachSettings) => void;
  /** GET settings' viewer.superAdmin: only a super admin edits the test numbers. */
  superAdmin: boolean;
};

export default function SettingsTab({ settings, loadError, onReload, onSaved, superAdmin }: Props) {
  const [form, setForm] = useState<Form | null>(settings ? toForm(settings) : null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [origin, setOrigin] = useState("");

  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => {
    if (settings && !dirty) setForm(toForm(settings));
  }, [settings, dirty]);

  const set = (patch: Partial<Form>) => {
    setForm((f) => (f ? { ...f, ...patch } : f));
    setDirty(true);
  };
  /** The column exists (20270101_10 ran): the GET's select("*") carries it. */
  const testPhonesSupported = Array.isArray(settings?.test_phones);

  async function save() {
    if (!form) return;
    const errs: string[] = [];
    const video = form.video_url.trim();
    const brochure = form.brochure_url.trim();
    if (video && !isHttpsUrl(video)) errs.push("رابط الفيديو يجب أن يبدأ بـ https://");
    if (brochure && !isHttpsUrl(brochure)) errs.push("رابط البروشور يجب أن يبدأ بـ https://");
    if (!form.auto_reply_text.trim()) errs.push("نص الرد الآلي لا يكون فارغاً.");
    const keywords = parseKeywords(form.stop_keywords);
    const limit = Number(form.daily_limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100000) errs.push("الحد اليومي عدد صحيح بين ١ و١٠٠٠٠٠.");
    const intervalMs = Math.round(Number(form.interval_s) * 1000);
    if (!Number.isFinite(intervalMs) || intervalMs < 2000 || intervalMs > 60000) errs.push("الفاصل بين رسالتين بين ٢ و٦٠ ثانية.");
    const testPhones = parseKeywords(form.test_phones);
    if (superAdmin && testPhonesSupported && testPhones.length > 5) errs.push("أرقام الاختبار خمسة على الأكثر.");
    setProblems(errs);
    if (errs.length > 0) return;

    setSaving(true);
    const r = await call<{ settings: OutreachSettings }>(
      "settings",
      jsonInit("PUT", {
        video_url: video || null,
        brochure_url: brochure || null,
        auto_reply_text: form.auto_reply_text.trim(),
        stop_reply_text: form.stop_reply_text.trim() || null,
        stop_keywords: keywords,
        daily_limit: limit,
        send_interval_ms: intervalMs,
        // the server checks each number (a Saudi mobile) and refuses a non-super-admin
        ...(superAdmin && testPhonesSupported ? { test_phones: testPhones } : {}),
      }),
    );
    setSaving(false);
    if (!r.ok || !r.body?.settings) {
      adminToast(r.ok ? "وصل رد غير متوقع عند الحفظ." : r.error);
      return;
    }
    setDirty(false);
    setForm(toForm(r.body.settings));
    onSaved(r.body.settings);
    adminToast("حُفظت الإعدادات.", "success");
  }

  if (!form) {
    return (
      <section className={`${card} space-y-3 p-5`}>
        {loadError ? <Notice tone="error">تعذّر تحميل الإعدادات: {loadError}</Notice> : <Loading />}
        {loadError ? (
          <button type="button" className={btnGhost} onClick={onReload}>
            <ArrowClockwise size={14} /> إعادة المحاولة
          </button>
        ) : null}
      </section>
    );
  }

  const preview = autoReplyPreview(form);
  const webhookUrl = `${origin || "https://<نطاق المنصة>"}/api/v1/webhooks/zernio`;

  return (
    <div className="space-y-5">
      <section className={`${card} space-y-4 p-5`}>
        <SectionTitle hint="عند ضغط المحامي زر «الفيديو والبروشور» يُرسل له هذا الرد آلياً بالرابطين. إن تُرك الرابطان فارغين لا يُرسل رد آلي، ويظهر الطلب في «الردود والمتابعة».">
          الرد الآلي بالروابط
        </SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="st-video">
              رابط فيديو المنصة
            </label>
            <input id="st-video" dir="ltr" className={inputCls} placeholder="https://" value={form.video_url} onChange={(e) => set({ video_url: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="st-brochure">
              رابط البروشور
            </label>
            <input id="st-brochure" dir="ltr" className={inputCls} placeholder="https://" value={form.brochure_url} onChange={(e) => set({ brochure_url: e.target.value })} />
          </div>
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="st-auto">
              نص الرد الآلي — المتغيرات: {"{name}"} اسم المحامي (أو «الزميل»)، {"{video}"} رابط الفيديو، {"{brochure}"} رابط البروشور
            </label>
            <textarea id="st-auto" rows={6} className={inputCls} value={form.auto_reply_text} onChange={(e) => set({ auto_reply_text: e.target.value })} />
            <p className="mt-1 text-[11px] text-zinc-500">السطر الذي فيه رابط غير مضبوط يُحذف من الرد.</p>
          </div>
          <div>
            <p className={labelCls}>معاينة الرد</p>
            {preview ? (
              <p className="whitespace-pre-line rounded-xl border border-emerald-500/20 bg-[#0f2a22] p-3 text-[13px] leading-6 text-zinc-100">{preview}</p>
            ) : (
              <p className="rounded-xl border border-white/[0.06] bg-zinc-950/40 p-3 text-[12px] text-zinc-400">لا رابط مضبوطاً، فلا يُرسل رد آلي.</p>
            )}
          </div>
        </div>
      </section>

      <section className={`${card} space-y-4 p-5`}>
        <SectionTitle hint="من ضغط «إيقاف العرض» أو ردّ بإحدى كلمات الإيقاف وحدها أُوقف نهائياً، ويصله هذا الرد مرة واحدة.">إيقاف العرض</SectionTitle>
        <div className="grid gap-3 lg:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="st-stop">
              رد الإيقاف (اتركه فارغاً كي لا يُرسل رد)
            </label>
            <textarea id="st-stop" rows={3} className={inputCls} value={form.stop_reply_text} onChange={(e) => set({ stop_reply_text: e.target.value })} />
          </div>
          <div>
            <label className={labelCls} htmlFor="st-keywords">
              كلمات الإيقاف (تفصل بينها فاصلة أو سطر جديد)
            </label>
            <textarea id="st-keywords" rows={3} className={inputCls} value={form.stop_keywords} onChange={(e) => set({ stop_keywords: e.target.value })} />
            <p className="mt-1 text-[11px] leading-5 text-zinc-400">«إيقاف» و«ايقاف» تُضافان دائماً حتى لو حذفتهما، وزر «إيقاف العرض» يوقف دائماً.</p>
          </div>
        </div>
      </section>

      <section className={`${card} space-y-4 p-5`}>
        <SectionTitle hint="أرقام فريق المنصة لتجربة القوالب. لا يُعاد إرسال قالب سبق وصوله إلا إلى هذه الأرقام، وبطلب من المشرف الأعلى وحده عند إنشاء الحملة.">
          أرقام الاختبار
        </SectionTitle>
        {testPhonesSupported ? (
          <div className="grid gap-3 lg:grid-cols-2">
            <div>
              <label className={labelCls} htmlFor="st-test-phones">
                أرقام جوال سعودية، رقم في كل سطر (خمسة على الأكثر)
              </label>
              <textarea
                id="st-test-phones"
                rows={3}
                dir="ltr"
                className={inputCls}
                placeholder="05XXXXXXXX"
                value={form.test_phones}
                disabled={!superAdmin}
                onChange={(e) => set({ test_phones: e.target.value })}
              />
              <p className="mt-1 text-[11px] leading-5 text-zinc-400">
                {superAdmin ? "تُحفظ بصيغة +9665… ويُرفض غير الجوال السعودي." : "يعدّلها المشرف الأعلى وحده."}
              </p>
            </div>
          </div>
        ) : (
          <Notice tone="warn">تظهر هذه الخانة بعد تشغيل ترحيلة قاعدة البيانات 20270101_10.</Notice>
        )}
      </section>

      <section className={`${card} space-y-4 p-5`}>
        <SectionTitle hint="رقم واتساب الحملات هو رقم رموز التسجيل نفسه، وحصة Zernio (٦٠ طلباً في الدقيقة) مشتركة بينهما، فلا تُقصّر الفاصل كثيراً. وواتساب يحدّ الرقم الجديد بقرابة ٢٥٠ محادثة تسويقية مع أرقام مختلفة في اليوم.">
          الوتيرة والحد اليومي
        </SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className={labelCls} htmlFor="st-limit">
              الحد اليومي (أرقام مختلفة خلال ٢٤ ساعة)
            </label>
            <input id="st-limit" type="number" min={1} max={100000} dir="ltr" className={inputCls} value={form.daily_limit} onChange={(e) => set({ daily_limit: e.target.value })} />
            <p className="mt-1 text-[11px] leading-5 text-zinc-400">هذا الرقم يرسل رموز التسجيل أيضاً، فاترك في الحد اليومي متسعاً لها (الافتراضي ٢٠٠ من قرابة ٢٥٠).</p>
          </div>
          <div>
            <label className={labelCls} htmlFor="st-interval">
              الفاصل بين رسالتين (بالثواني)
            </label>
            <input id="st-interval" type="number" min={2} max={60} step={0.5} dir="ltr" className={inputCls} value={form.interval_s} onChange={(e) => set({ interval_s: e.target.value })} />
          </div>
        </div>
      </section>

      {problems.length > 0 ? (
        <Notice tone="error">
          {problems.map((p) => (
            <span key={p} className="block">
              {p}
            </span>
          ))}
        </Notice>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={btnPrimary} disabled={saving || !dirty} onClick={() => void save()}>
          <FloppyDisk size={14} /> {saving ? "جارٍ الحفظ…" : "حفظ الإعدادات"}
        </button>
        {dirty ? (
          <button
            type="button"
            className={btnGhost}
            disabled={saving}
            onClick={() => {
              setDirty(false);
              setProblems([]);
              if (settings) setForm(toForm(settings));
            }}
          >
            تراجع عن التعديلات
          </button>
        ) : null}
        {settings?.updated_at ? <span className="text-[11px] text-zinc-500">آخر حفظ: {fmtDateTime(settings.updated_at)}</span> : null}
      </div>

      <section className="rounded-2xl border border-sky-500/20 bg-sky-500/5 p-5 text-[12px] leading-6 text-zinc-300">
        <p className="mb-1 flex items-center gap-1.5 font-bold text-sky-200">
          <Info size={14} weight="fill" /> لكي تصل الردود وحالات الرسائل
        </p>
        <p>
          يجب أن يُسجَّل في لوحة Zernio عنوان الاستقبال (Webhook) التالي، مع السرّ نفسه المضبوط على الخادم في المتغير{" "}
          <span dir="ltr" className="font-mono">ZERNIO_WEBHOOK_SECRET</span>، والأحداث: message.received، message.sent، message.delivered،
          message.read، message.failed.
        </p>
        <p dir="ltr" className="mt-2 select-all rounded-lg bg-zinc-950/60 px-3 py-2 font-mono text-[12px] text-zinc-200">
          {webhookUrl}
        </p>
        <p className="mt-2 text-zinc-400">
          من دونه تُرسل الرسائل عادياً، لكن لا يُسجَّل «وصلت» و«قُرئت» إلا بزر «تحديث الحالات» في صفحة الحملة، ولا تصل الردود، ولا يعمل الإيقاف
          الآلي ولا الرد الآلي.
        </p>
      </section>
    </div>
  );
}
