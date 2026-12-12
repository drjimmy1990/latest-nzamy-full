"use client";

import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowRight, CheckCircle, FileText, UploadSimple,
  Receipt, Paperclip, CaretLeft, PaperPlaneTilt, Info, X, Buildings
} from "@phosphor-icons/react";
import { useUser } from "@/hooks/useUser";
import { businessIntakeNoticeAr, filesForCompany, personalIntakeNoticeAr } from "@/lib/services/businessOverview";
import { PRICE_PENDING_AR, useClientPricingCatalog } from "@/hooks/useClientPricingCatalog";
import { useTheme } from "@/components/ThemeProvider";
import { useOrderAttachments } from "@/hooks/useOrderAttachments";
import { VaultAttachPicker } from "@/components/documents/VaultAttachPicker";
import { createWorkflowId, createWorkflowRequest } from "@/lib/clientWorkflowRepository";
import { formatClientServicePrice } from "@/lib/pricingRepository";
import { resolveClientService } from "@/lib/pricing/clientPricingAudience";
import { SAUDI_CITIES, saudiCityLabelAr } from "@/constants/saudiCities";
import MarketPriorityChoice from "@/components/marketplace/MarketPriorityChoice";
import { serviceRequestLimitNotice } from "@/lib/services/serviceRequestRateLimit";
import { PRICES_FALLBACK_AR, pricesFromFallback } from "../../_pricesNote";
import { isRunId } from "@/lib/ai/aiHistory";
import { AI_CONTEXT_CONSENT_AR, AI_CONTEXT_KEY, AI_CONTEXT_PERSONAL_ONLY_AR, aiContextForRequest } from "@/lib/services/requestAiContext";

/**
 * NewRequestWizard — the client's «طلب خدمة جديدة» form.
 *
 * THE MODEL THIS FORM SERVES (owner's ruling, 26 August): there is no AI
 * automation and no payment gateway. A request is fulfilled MANUALLY by the
 * نظامي team out of the admin queue. So the client submits FREE, the team
 * reads the request and quotes afterwards, and the catalogue figure appears
 * here only as «السعر التقديري».
 *
 * Two defects this file used to have, both of which made a submitted request
 * useless or impossible:
 *
 *  1. NOTHING COULD BE SUBMITTED. A `paymentsBlocked` gate refused the submit
 *     whenever the total was above zero, and 22 of the 27 catalogue services
 *     carry `requiresPayment: true` while no gateway exists — so the client
 *     wrote their request and hit a wall. The request now goes out with
 *     `payment: { amount: 0, status: "not_required" }`, which is also what
 *     keeps POST /api/v1/service-requests' 402 gate (it fires on
 *     `Number(payment.amount) > 0`) from firing. The price is NOT hidden and
 *     the service is NOT called free: the public pages advertise these
 *     numbers, so the figure stays on screen, labelled as an estimate, next to
 *     the sentence saying the team sets the final one.
 *
 *  2. THE FILES WERE THROWN AWAY. The form collected `File[]` and stored only
 *     `fileCount`/`fileNames` in metadata — there was no upload call in this
 *     file at all, so the team received a list of documents it could not open.
 *     It now uses `useOrderAttachments`, the same hook the four lawyer wizards
 *     use: files upload immediately with `request_id NULL`, and POST
 *     /api/v1/service-requests re-binds them to the new order by reading
 *     `metadata.attachments` (route.ts:293-329). The hook's array is passed
 *     through verbatim — that binding reads `.documentId` off each entry and
 *     any remapping here would silently no-op it.
 *
 * WHY `receiver: "ai_workspace"` — the admin queue hard-filters
 * `.eq("receiver","ai_workspace")` (api/v1/admin/service-orders/route.ts:54).
 * That one predicate is the whole of "the team can see this row". The name is
 * historical and no AI is involved; it means "fulfilled by the نظامي team, not
 * the marketplace". This form used to send `serviceInfo.receiverType`, which
 * is "lawyer" for 22 of the 27 services — those rows reached the database and
 * nobody ever saw them.
 */

const STEPS = [
  { id: "details", label: "تفاصيل الطلب" },
  { id: "documents", label: "المرفقات" },
  { id: "review", label: "المراجعة والإرسال" },
];

export default function NewRequestWizard() {
  const router = useRouter();
  const user = useUser();
  const searchParams = useSearchParams();
  const typeParam = searchParams?.get("type") || "general";

  const [currentStep, setCurrentStep] = useState(0);
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  // Owner ١٩: the city, from the pick list only (a slug — see saudiCities.ts).
  // A lawyer browsing open requests sees the city, the type and a scrubbed
  // summary line; never this form's subject, description or the client's name.
  const [city, setCity] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Owner س٢٣ (batch l16): «افتحه للجميع فوراً» — skips the Nezamy priority window.
  const [marketOpenNow, setMarketOpenNow] = useState(false);
  // Owner v3 (09 item 3): «اطلب الخدمة» under a practical AI answer opens this form with
  // ?fromRun=<his run id> (never his text in the URL). His own run is read back through
  // «سجلّي» (already practical for him); it is attached ONLY if he ticks the box, which
  // starts unticked, and it goes in metadata.ai_context — never the description, whose
  // AI summary every verified lawyer sees before assignment (requestAiContext.ts).
  const fromRunParam = searchParams?.get("fromRun") ?? null;
  const [fromRun, setFromRun] = useState<{ id: string; tool: string; question: string; answer: string } | null>(null);
  const [attachAiContext, setAttachAiContext] = useState(false);
  useEffect(() => {
    if (!isRunId(fromRunParam)) return;
    let live = true;
    fetch(`/api/v1/ai/history?id=${encodeURIComponent(fromRunParam)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: unknown) => {
        const run = (j as { run?: Record<string, unknown> } | null)?.run;
        if (!live || !run || typeof run.id !== "string" || typeof run.question !== "string" || typeof run.answer !== "string") return;
        if (!run.question.trim() || !run.answer.trim()) return;
        setFromRun({ id: run.id, tool: typeof run.tool === "string" ? run.tool : "", question: run.question, answer: run.answer });
      })
      .catch(() => {
        // nothing to offer: the form works as before
      });
    return () => {
      live = false;
    };
  }, [fromRunParam]);
  // G1 (fix pass): a request filed in the company's name is read by the company's
  // members, so the box is not offered there (the server drops it too).
  const companyFiling = filesForCompany(user);
  const aiContext = companyFiling ? null : aiContextForRequest(attachAiContext, fromRun);

  const { catalog, source: pricingSource, audience, audienceLoading, loading: catalogLoading } = useClientPricingCatalog();
  // Real uploads, identical to the four lawyer wizards. `attachments` holds
  // OrderAttachment[] — a documentId that exists server-side — not File
  // objects that never left the browser.
  const { isDark } = useTheme();
  const { attachments, uploading, attachError, attachFiles, attachFromVault, removeAttachment } = useOrderAttachments();

  // S6 (q327): the price for the viewer's audience — a company sees the
  // business variant (contract review «يبدأ من ٨٠٠ ر.س»). serviceId stays the
  // base id; the server re-prices the stored estimate itself (S6-T5).
  const serviceInfo = resolveClientService(typeParam, audience, catalog);
  const price = serviceInfo.requiresPayment ? serviceInfo.basePrice : 0;
  const serviceLabel = serviceInfo.label;
  // M4: no audience price until the session resolves (no 600 → 800 flash).
  // C-16 (audit 2026-12-10): nor until the admin price list has answered.
  const estimateLabel = catalogLoading || audienceLoading ? PRICE_PENDING_AR : formatClientServicePrice(serviceInfo);

  const handleNext = () => {
    if (currentStep < STEPS.length - 1) setCurrentStep(c => c + 1);
  };

  const handlePrev = () => {
    if (currentStep > 0) setCurrentStep(c => c - 1);
    else router.back();
  };

  /**
   * One batch call rather than a loop of single attachFile() calls — see
   * attachFiles() in useOrderAttachments.ts: it validates the whole selection
   * up front, keeps an accumulating error list, and stops the batch only on a
   * timeout.
   *
   * Array.from() BEFORE the reset: `event.target.files` is a live FileList and
   * the `value = ""` that lets the same filename be re-picked empties it in
   * place, so reading it afterwards yields nothing at all.
   */
  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length > 0) await attachFiles(picked);
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    setSubmitError(null);
    // C-14 (audit 2026-12-10): the required city, by its Arabic name, also in
    // `intake` — the team's brief (buildOrderPrompt) prints the intake, and
    // the top-level slug alone never reached it.
    const cityLabel = saudiCityLabelAr(city);
    try {
      const requestId = createWorkflowId("REQ");
      const request = await createWorkflowRequest({
        id: requestId,
        type: serviceInfo.requestType === "consultation" ? "service" : serviceInfo.requestType,
        title: subject,
        description,
        requester: {
          userId: user.userId,
          name: user.name,
          role: user.userType,
          tier: user.tier,
          businessRole: user.businessRole,
        },
        // NOT serviceInfo.receiverType — see the file header. This literal is
        // what the admin queue filters on, and 20260815_marketplace_excludes_
        // ai_workspace.sql depends on it too.
        receiver: "ai_workspace",
        // Free intake: nothing is owed at submission, so the row must not be
        // born «بانتظار الدفع» for a charge the client cannot clear.
        status: "pending_assignment",
        payment: { amount: 0, status: "not_required" },
        sourcePath: "/dashboard/client/requests/new",
        city,
        ...(filesForCompany(user) ? { entityScope: "business" as const } : {}),
        // The cast is deliberate and narrow. `WorkflowRequest.metadata` is
        // still typed `Record<string, string | number | boolean | null>`, but
        // that type is stale rather than load-bearing: POST
        // /api/v1/service-requests already reads `metadata.attachments` as an
        // array of objects (route.ts:293-329) and `metadata.intake` as an
        // object (intakeGuard.checkOrderIntake), and createServiceOrder()
        // sends exactly this nested shape today by bypassing the type
        // entirely. Widening the declaration in src/lib/workflowStore.ts is
        // the real fix and is reported upstream.
        metadata: {
          service: serviceInfo.serviceId,
          // Every surface that renders an ai_workspace order reads this for
          // its heading (/ai/orders, /ai/orders/[id], buildOrderPrompt) — a
          // catalogue serviceId is not one of the four premium ServiceKeys, so
          // without this the title would be blank.
          serviceTitleAr: serviceLabel,
          schemaVersion: 1,
          requestedType: serviceInfo.serviceId,
          categoryId: serviceInfo.categoryId,
          // The catalogue figure, kept so the team sees what the client was
          // shown before they quote. It is an estimate, not a charge — the
          // payment above is 0/not_required.
          originalPrice: price,
          priceMode: serviceInfo.priceMode,
          quoteSource: pricingSource,
          // Without an `intake` object buildOrderPrompt() renders «—» under
          // «بيانات العميل المُدخلة» and the team's brief is empty. `service`
          // is a HIDDEN_INTAKE_KEY so it never prints; `description` already
          // has an Arabic label in intakeValues.ts.
          intake: {
            service: serviceInfo.serviceId,
            subject,
            description,
            ...(cityLabel ? { city: cityLabel } : {}),
          },
          // Verbatim, no remapping: route.ts reads `.documentId` off each
          // entry to bind the uploaded files to this order.
          attachments,
          // Owner س٢٣ (batch l16): the database stamps the market release
          // moment from this (20261206_40); sent only when chosen.
          ...(marketOpenNow ? { marketOpenNow: true } : {}),
          // Owner v3 (09 item 3): only when he ticked the box (sanitised again on the server).
          ...(attachAiContext && aiContext ? { [AI_CONTEXT_KEY]: aiContext } : {}),
        } as unknown as Record<string, string | number | boolean | null>,
        auditEvent: "client_request_created",
      });
      router.push(`/dashboard/client/requests?success=1&id=${request.id}`);
    } catch (err) {
      console.error("[client request] submit failed:", err);
      // l27 (q٦٦): the request limit's own polite sentence, else the generic one
      setSubmitError(serviceRequestLimitNotice(err) ?? "تعذّر إرسال الطلب — تحقق من اتصالك وحاول مجدداً. لم يُطلب منك أي دفع.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderStepContent = () => {
    switch (currentStep) {
      case 0:
        return (
          <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-5">
            <div>
              <label className="block text-sm font-bold text-gray-900 dark:text-white mb-2">نوع الخدمة المطلوب</label>
              <div className="w-full bg-gray-50 dark:bg-[#161b22] border border-gray-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-gray-700 dark:text-gray-300 flex items-center gap-2 cursor-not-allowed font-bold">
                <FileText size={18} className="text-[#C8A762]" />
                {serviceLabel}
              </div>
            </div>
            <div>
              <label className="block text-sm font-bold text-gray-900 dark:text-white mb-2">موضوع الطلب الأساسي</label>
              {/* maxLength={200} MIRRORS THE SERVER. The intake validator refuses
                  a title longer than 200 characters (serviceRequestIntake, WP-4
                  item 8 of the profiles completion plan), and this field is the
                  only writer of it on this page — `subject` is sent as `title`
                  at :123 and again inside `metadata.intake` at :173. Clamping it
                  where it is typed stops the refusal from landing after the
                  client has uploaded their attachments and pressed send, which
                  is the one moment a 400 costs them real work.
                  NO COUNTER OR HINT: nothing else on this form carries one — the
                  description textarea below included — and
                  src/components/reviews/ReviewForm.tsx:170 sets maxLength the
                  same bare way. If a counter is ever wanted here it belongs on
                  every field of the step, not on this one alone. */}
              <input
                type="text"
                value={subject}
                onChange={e => setSubject(e.target.value)}
                maxLength={200}
                placeholder="مثال: مراجعة عقد شراكة تجارية"
                className="w-full bg-white dark:bg-[#161b22] border border-gray-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm focus:border-[#0B3D2E] focus:ring-1 focus:ring-[#0B3D2E] outline-none transition-all dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="request-city" className="block text-sm font-bold text-gray-900 dark:text-white mb-2">المدينة</label>
              <select
                id="request-city"
                value={city}
                onChange={e => setCity(e.target.value)}
                className="w-full bg-white dark:bg-[#161b22] border border-gray-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm focus:border-[#0B3D2E] focus:ring-1 focus:ring-[#0B3D2E] outline-none transition-all dark:text-white"
              >
                <option value="">اختر المدينة</option>
                {SAUDI_CITIES.map(c => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-bold text-gray-900 dark:text-white mb-2">وصف تفصيلي للطلب</label>
              <textarea
                rows={4}
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="اكتب كل التفاصيل التي ستساعد الفريق على دراسة طلبك بأفضل شكل..."
                className="w-full bg-white dark:bg-[#161b22] border border-gray-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm focus:border-[#0B3D2E] focus:ring-1 focus:ring-[#0B3D2E] outline-none transition-all resize-none dark:text-white"
              />
            </div>
          </motion.div>
        );
      case 1:
        return (
          <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-5">
            <label className={`block border-2 border-dashed border-gray-200 dark:border-white/10 rounded-2xl p-8 text-center transition-colors group ${uploading ? "opacity-60 cursor-wait" : "hover:bg-gray-50 dark:hover:bg-white/5 cursor-pointer"}`}>
              <input
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                onChange={handleFileChange}
                disabled={uploading}
                className="sr-only"
              />
              <div className="w-14 h-14 bg-[#0B3D2E]/10 rounded-full flex items-center justify-center mx-auto mb-4 group-hover:scale-110 transition-transform">
                {uploading
                  ? <div className="w-6 h-6 border-2 border-[#0B3D2E]/30 border-t-[#0B3D2E] rounded-full animate-spin" />
                  : <UploadSimple size={24} className="text-[#0B3D2E] dark:text-emerald-400" />}
              </div>
              <p className="text-sm font-bold text-gray-900 dark:text-white mb-1">
                {uploading ? "جارٍ رفع الملفات..." : "اضغط هنا لرفع المستندات"}
              </p>
              <p className="text-xs text-gray-500">PDF أو Word أو صورة — بحد أقصى ٢٠ ميجابايت للملف</p>
            </label>

            {/* Owner item ٨ — «تتاح الوثائق للإرفاق الفوري بنقرة واحدة دون
                إعادة رفعها من الجهاز». Renders nothing until the account
                actually has something in its vault, so a first-time client is
                never shown a button that would do nothing. Attaching COPIES
                the vault document (see /api/v1/documents/[id]/copy) — binding
                the original would empty the vault the first time each file was
                used. */}
            <VaultAttachPicker
              isDark={isDark}
              disabled={uploading}
              attachedNames={attachments.map((a) => a.name)}
              onAttach={async (documentId) => { await attachFromVault(documentId); }}
            />

            {attachments.length > 0 && (
              <div className="space-y-2">
                {attachments.map((attachment) => (
                  <div key={attachment.documentId} className="flex items-center justify-between rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs dark:border-white/10 dark:bg-[#161b22]">
                    <div className="flex min-w-0 items-center gap-2">
                      <CheckCircle size={16} weight="fill" className="flex-shrink-0 text-emerald-600" />
                      <div className="min-w-0">
                        <p className="truncate font-bold text-gray-900 dark:text-white">{attachment.name}</p>
                        <p className="text-gray-400">
                          {Math.max(1, Math.round(attachment.size / 1024)).toLocaleString("ar-SA")} ك.ب · تم الرفع
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAttachment(attachment.documentId)}
                      aria-label={`إزالة ${attachment.name}`}
                      className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="bg-blue-50 dark:bg-blue-900/20 text-blue-800 dark:text-blue-300 rounded-xl p-4 flex items-start gap-3 text-xs leading-relaxed">
              <Info size={18} className="flex-shrink-0 mt-0.5" />
              <p>رفع المستندات ذات الصلة (مثل العقود السابقة، أو الأحكام، أو الهوية) يُسرّع من معالجة طلبك ويساعد الفريق على دراسة موقفك بدقة. المرفقات اختيارية.</p>
            </div>
          </motion.div>
        );
      case 2:
        return (
          <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6">

            {/* WP-6 B-10. Attaching this request to the company used to be
                entirely implicit (the source path, or user_type === corporate),
                and this form lives under /dashboard/client, so the person
                filling it in had no way to know whether they were filing on
                their own behalf or their employer's — which decides who else
                can read it afterwards. The submit payload already says
                `entityScope: "business"` explicitly; this says the same thing
                to the person pressing the button. */}
            {user.businessMembership && user.businessRole && (
              <div className="rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-xs font-semibold leading-relaxed text-gray-700 dark:border-white/10 dark:bg-white/5 dark:text-gray-300 flex items-start gap-2">
                <Buildings size={16} weight="fill" className="flex-shrink-0 mt-0.5 text-[#0B3D2E] dark:text-[#C8A762]" />
                <span>{(filesForCompany(user) ? businessIntakeNoticeAr : personalIntakeNoticeAr)(user.businessMembership.entityName)}</span>
              </div>
            )}

            {/* الإرسال مجاني — يقدّر الفريق السعر النهائي بعد القراءة. لا يوجد
                أي خصم أو محفظة أو بطاقة في هذه الصفحة لأن أياً منها لا يُنفَّذ
                فعلياً عند الإرسال. */}
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold leading-relaxed text-emerald-800 dark:border-emerald-800/40 dark:bg-emerald-900/20 dark:text-emerald-300 flex items-start gap-2">
              <CheckCircle size={16} weight="fill" className="flex-shrink-0 mt-0.5" />
              <span>إرسال الطلب مجاني — لا يُطلب منك أي دفع في هذه الخطوة. يراجع فريق نظامي طلبك ثم يتواصل معك بعرض السعر النهائي قبل بدء التنفيذ.</span>
            </div>

            {/* Owner س٢٣ (batch l16): the Nezamy priority window, disclosed, with «افتحه للجميع فوراً». */}
            <MarketPriorityChoice checked={marketOpenNow} onChange={setMarketOpenNow} disabled={isSubmitting} />

            {/* السعر التقديري */}
            <div className="bg-gray-50 dark:bg-white/5 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
                  <Receipt size={18} className="text-[#C8A762]" />
                  {/* «السعر التقديري» is the right heading over a figure the
                      team will re-quote. Over «مجانا» / «مشمول في الباقة»
                      (priceMode free/included, where requiresPayment is false
                      and price is 0) it reads as if the free-ness itself were
                      an estimate, so those say «سعر الخدمة» instead. */}
                  {price > 0 ? "السعر التقديري" : "سعر الخدمة"}
                </span>
                <span className="text-lg font-black text-[#0B3D2E] dark:text-[#C8A762]">{estimateLabel}</span>
              </div>
              {!audienceLoading && serviceInfo.priceNote && (
                <p className="text-xs leading-relaxed text-gray-600 dark:text-gray-400">{serviceInfo.priceNote}</p>
              )}
              {/* C-16 (audit 2026-12-10): the admin price list was not read. */}
              {pricesFromFallback(catalogLoading, pricingSource) && (
                <p role="status" className="text-xs leading-relaxed text-amber-700 dark:text-amber-300">{PRICES_FALLBACK_AR}</p>
              )}
              <p className="pt-3 border-t border-gray-200 dark:border-white/10 text-xs leading-relaxed text-gray-600 dark:text-gray-400">
                {price > 0
                  ? `هذا الرقم استرشادي من قائمة أسعار «${serviceLabel}». السعر النهائي يحدده الفريق بعد قراءة طلبك ومرفقاتك، ويصلك في عرض سعر مستقل قبل أي تنفيذ.`
                  : "هذه الخدمة بلا رسوم. إن احتاج طلبك عملاً خارج نطاقها، يصلك عرض سعر مستقل قبل أي تنفيذ."}
              </p>
            </div>

            {/* مراجعة ما سيُرسل */}
            <div className="bg-white dark:bg-[#161b22] border border-gray-200 dark:border-white/10 rounded-2xl p-5 space-y-4">
              <p className="text-sm font-bold text-gray-900 dark:text-white">مراجعة الطلب قبل الإرسال</p>
              <div className="space-y-1">
                <p className="text-[11px] font-bold text-gray-500">الخدمة</p>
                <p className="text-sm text-gray-800 dark:text-gray-300">{serviceLabel}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[11px] font-bold text-gray-500">موضوع الطلب</p>
                <p className="text-sm text-gray-800 dark:text-gray-300 break-words">{subject || "—"}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[11px] font-bold text-gray-500">المدينة</p>
                <p className="text-sm text-gray-800 dark:text-gray-300">{saudiCityLabelAr(city) ?? "—"}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[11px] font-bold text-gray-500">الوصف</p>
                <p className="text-sm text-gray-800 dark:text-gray-300 whitespace-pre-wrap break-words">{description || "—"}</p>
              </div>
              <div className="space-y-1">
                <p className="text-[11px] font-bold text-gray-500">المرفقات</p>
                {attachments.length === 0 ? (
                  <p className="text-sm text-gray-800 dark:text-gray-300">لا توجد مرفقات</p>
                ) : (
                  <ul className="space-y-1">
                    {attachments.map((attachment) => (
                      <li key={attachment.documentId} className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-300">
                        <Paperclip size={14} className="flex-shrink-0 text-gray-400" />
                        <span className="truncate">{attachment.name}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Owner v3 (09 item 3): the AI answer he came from — attached only if he ticks this. */}
            {fromRun && companyFiling && (
              <p className="rounded-2xl border border-gray-200 bg-white px-5 py-4 text-xs leading-relaxed text-gray-600 dark:border-white/10 dark:bg-[#161b22] dark:text-gray-400">
                {AI_CONTEXT_PERSONAL_ONLY_AR}
              </p>
            )}
            {fromRun && !companyFiling && (
              <label className="flex items-start gap-3 bg-white dark:bg-[#161b22] border border-gray-200 dark:border-white/10 rounded-2xl p-5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachAiContext}
                  onChange={(e) => setAttachAiContext(e.target.checked)}
                  className="mt-1 h-4 w-4 flex-shrink-0 accent-[#0B3D2E]"
                />
                <span className="min-w-0 space-y-2">
                  <span className="block text-sm font-bold text-gray-900 dark:text-white">{AI_CONTEXT_CONSENT_AR}</span>
                  {aiContext && (
                    <span className="block space-y-1 text-xs leading-relaxed text-gray-600 dark:text-gray-400">
                      <span className="block font-bold whitespace-pre-wrap break-words">{aiContext.question}</span>
                      <span className="block whitespace-pre-wrap break-words">{aiContext.answer}</span>
                    </span>
                  )}
                </span>
              </label>
            )}

          </motion.div>
        );
      default: return null;
    }
  };

  return (
    <div className="max-w-2xl mx-auto py-8 px-4" dir="rtl">

      {/* Header */}
      <div className="mb-8">
        <button onClick={handlePrev} className="w-10 h-10 flex items-center justify-center bg-white dark:bg-[#161b22] border border-gray-200 dark:border-white/10 rounded-full mb-4 hover:bg-gray-50 dark:hover:bg-white/5 transition-colors">
          <ArrowRight size={18} className="text-gray-600 dark:text-gray-400" />
        </button>
        <h1 className="text-2xl font-black text-gray-900 dark:text-white flex items-center gap-2">
          طلب خدمة جديدة
        </h1>
        <p className="text-sm text-gray-500 mt-1">
          أكمل الخطوات الثلاث لإرسال طلبك إلى فريق نظامي — الإرسال مجاني ويصلك عرض السعر بعد المراجعة
        </p>
      </div>

      {/* Progress */}
      <div className="flex items-center justify-between mb-12 relative px-2">
        <div className="absolute top-5 left-6 right-6 h-1 bg-slate-200 dark:bg-white/[0.04] -translate-y-1/2 -z-10 rounded-full" />
        <motion.div
          className="absolute top-5 right-6 h-1 bg-[#0B3D2E] dark:bg-[#C8A762] -translate-y-1/2 -z-10 rounded-full transition-all duration-300"
          style={{ width: `calc(${(currentStep / (STEPS.length - 1)) * 100}% - 3rem)` }}
        />
        {STEPS.map((step, idx) => {
          const isPassed = idx < currentStep;
          const isActive = idx === currentStep;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => idx < currentStep && setCurrentStep(idx)}
              disabled={idx > currentStep}
              className={`flex flex-col items-center gap-2 relative ${idx > currentStep ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:scale-105 active:scale-95 transition-transform'}`}
            >
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm transition-all duration-300 ${
                  isActive
                    ? "bg-[#0B3D2E] text-white shadow-[0_0_0_4px_rgba(11,61,46,0.15)] dark:bg-[#C8A762] dark:shadow-[0_0_0_4px_rgba(200,167,98,0.2)]"
                    : isPassed
                    ? "bg-[#0B3D2E] text-white dark:bg-[#C8A762]"
                    : "bg-white dark:bg-[#161b22] text-slate-400 border-2 border-slate-200 dark:border-white/[0.06]"
                }`}
              >
                {isPassed ? <CheckCircle size={18} weight="bold" /> : idx + 1}
              </div>
              <span
                className={`absolute top-12 text-[11.5px] font-bold whitespace-nowrap transition-colors ${
                  isActive ? "text-[#0B3D2E] dark:text-white" : "text-slate-500"
                }`}
              >
                {step.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Content Form */}
      <div className="bg-white/80 dark:bg-[#161b22]/80 backdrop-blur-xl border border-slate-200/50 dark:border-white/[0.06] shadow-[0_20px_40px_-15px_rgba(11,61,46,0.04)] rounded-[2rem] p-6 md:p-8 mb-6">
        <AnimatePresence mode="wait">
          {renderStepContent()}
        </AnimatePresence>
      </div>

      {/* Footer Actions */}
      {/* Deliberately OUTSIDE renderStepContent(): an upload failure raised on
          step 2 must still be on screen on step 3, where the client presses
          «إرسال الطلب». Rendered inside the step it would vanish on «التالي»,
          and a client whose 2-of-5 files failed would submit believing all
          five went — the same silently-short attachment list this rewrite
          exists to remove. */}
      {attachError && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold leading-relaxed text-red-700 dark:border-red-800/40 dark:bg-red-900/20 dark:text-red-300">
          {attachError}
        </div>
      )}
      {submitError && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 dark:border-red-800/40 dark:bg-red-900/20 dark:text-red-300">
          {submitError}
        </div>
      )}
      {uploading && (
        <p className="mb-4 text-xs font-semibold text-gray-500 dark:text-gray-400">
          انتظر انتهاء رفع الملفات قبل المتابعة حتى لا يُرسَل الطلب ناقص المرفقات.
        </p>
      )}
      <div className="flex items-center justify-between">
        <button
          onClick={handlePrev}
          className={`px-8 py-3.5 rounded-2xl font-bold text-[13.5px] transition-all border ${currentStep === 0 ? "opacity-0 pointer-events-none" : "text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/[0.06] hover:bg-slate-50 dark:hover:bg-white/[0.04] bg-white dark:bg-transparent shadow-sm"}`}
        >
          السابق
        </button>
        <button
          onClick={currentStep === STEPS.length - 1 ? handleSubmit : handleNext}
          // `uploading` blocks every step, not just the last: a click while an
          // upload is in flight would ship an `attachments` array missing that
          // file — a silently short attachment list, which is the same defect
          // as losing the files outright.
          disabled={isSubmitting || uploading || (currentStep === 0 && (!subject || !description || !city))}
          className="flex items-center gap-2 px-8 py-3.5 bg-[#0B3D2E] text-white rounded-2xl font-bold text-[13.5px] hover:bg-[#0a3328] transition-all shadow-[0_4px_14px_0_rgba(11,61,46,0.3)] disabled:opacity-50 active:scale-[0.98]"
        >
          {isSubmitting ? (
             <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          ) : currentStep === STEPS.length - 1 ? (
            <>
              إرسال الطلب <PaperPlaneTilt size={18} weight="fill" />
            </>
          ) : (
            <>
              التالي <CaretLeft size={16} weight="bold" />
            </>
          )}
        </button>
      </div>

    </div>
  );
}
