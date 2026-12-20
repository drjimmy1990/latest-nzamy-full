/**
 * adminToolPreview.ts — owner v10 (19 Dec 2026), OWN19-01: the rows of
 * «معاينة الورك فلوز والأدوات» (/dashboard/admin/ai-preview, the super admin
 * alone). One row per tool of the registry (tools.ts), so a tool added
 * tomorrow appears by itself: its name, mode, daily limit, who may run it,
 * the price rule and its last run. First honest version: it shows what is
 * stored and opens the tool's own page; it walks no stages and starts no run.
 *
 * The rows carry no internal address, path or key (locked by
 * adminToolPreview.test.ts).
 *
 * Pure: relative imports only, so `node --test` runs it.
 */
import { AI_TOOLS, type AiToolSpec } from "./tools.ts";
import { resolveToolRuntime, type RunnableAiToolMode } from "./aiToolsConfig.ts";
import { adminToolLabelAr, aiRunErrorLabelAr, isTestTool } from "./aiAdminLabels.ts";
import { aiToolPointRange, aiToolPriceUnit, arabicPoints, pointsNounAr, type PricedAiToolId } from "./toolPointsDisplay.ts";
import { DRAFT_PRICES_KEY, parseDraftPrices } from "./draftKinds.ts";
import { isToolSample, toolSampleEntry } from "./adminToolSamples.ts";

export interface PreviewRun {
  status: string;
  error_code: string | null;
  created_at: string;
}

export interface PreviewRow {
  id: string;
  label: string;
  /** The two connection tests, shown apart. */
  test: boolean;
  mode: RunnableAiToolMode;
  mode_label: string;
  daily_limit: string;
  who: string;
  price: string;
  /** null = never run (or, with runs_unknown on the reply, not readable). */
  last_run: { at: string; status: string; status_label: string; error_label: string } | null;
  /** True when «افتح الأداة ببيانات تجريبية» can fill its page. */
  sample: boolean;
  /** Why there is no sample, or what the admin adds by hand. */
  note: string | null;
  /** The tool's own page when there is no sample to open it with. */
  href: string | null;
}

const MODE_AR: Record<RunnableAiToolMode, string> = {
  off: "متوقفة — الإدارة وحدها للتجربة",
  staff: "للإدارة فقط",
  live: "مفتوحة للمستخدمين",
};

const STATUS_AR: Readonly<Record<string, string>> = { running: "قيد التنفيذ", review: "بانتظار المراجعة", succeeded: "نجح", failed: "فشل" };

const ROLE_AR: Readonly<Record<string, string>> = {
  individual: "الأفراد",
  lawyer: "المحامون",
  firm: "مكاتب المحاماة",
  corporate: "الشركات",
  micro: "المنشآت الصغيرة",
  provider: "مقدمو الخدمات",
  government: "الجهات الحكومية",
  ngo: "الجهات غير الربحية",
};

/** Who the run path lets in, from the registry's own fields (the server refuses everyone else). */
export function whoMayRunAr(spec: AiToolSpec): string {
  const all = Object.keys(ROLE_AR).every((r) => spec.roles.includes(r));
  const parts = [all ? "كل أنواع الحسابات" : spec.roles.map((r) => ROLE_AR[r] ?? r).join("، ")];
  if (spec.consultantBlocked) parts.push("لا تُفتح للمستشار القانوني");
  else if (spec.consultantAllowed !== true && spec.roles.includes("lawyer")) parts.push("لا تُفتح للمستشار المستقل");
  if (spec.licenceRequired === true) parts.push("بعد توثيق الرخصة");
  return parts.join(" · ");
}

const points = (n: number): string => `${arabicPoints(n)} ${pointsNounAr(n)}`;
const span = (min: number, max: number): string => (min === max ? points(min) : `من ${arabicPoints(min)} إلى ${points(max)}`);

/**
 * The price rule, with the prices the admin stored where the tool reads them
 * (the drafter's kinds, the simplified contract), else the registry's.
 */
export function priceRuleAr(spec: AiToolSpec, settings: ReadonlyMap<string, unknown>): string {
  if (spec.freeQuestionsOnly === true) return "مجاني، من رصيد الأسئلة المجانية وحده";
  // The cast only widens the screens' list: aiToolPointRange reads any registry entry (as registryPointsLabel does).
  const ref = spec.id as PricedAiToolId;
  const parts: string[] = [];
  if (spec.id === "legal-drafter" || spec.id === "sayegh-v2") {
    const prices = Object.values(parseDraftPrices(settings.get(DRAFT_PRICES_KEY)));
    parts.push(`${span(Math.min(...prices), Math.max(...prices))} بحسب نوع المذكرة`, "تحدده الإدارة");
  } else if (spec.priceSetting) {
    const stored = spec.priceSetting.parse(settings.get(spec.priceSetting.key));
    parts.push(`${stored === null ? span(...aiToolPointRange(ref)) : points(stored)} للتشغيل الواحد`, "تحدده الإدارة");
  } else {
    parts.push(`${span(...aiToolPointRange(ref))} ${aiToolPriceUnit(ref, "ar") ?? "للتشغيل الواحد"}`);
  }
  if (spec.freeQuestions === true) parts.push("تُستهلك الأسئلة المجانية أولاً");
  return parts.join(" · ");
}

function lastRun(run: PreviewRun | undefined): PreviewRow["last_run"] {
  if (!run) return null;
  return {
    at: run.created_at,
    status: run.status,
    status_label: STATUS_AR[run.status] ?? run.status,
    error_label: run.status === "failed" ? aiRunErrorLabelAr(run.error_code) : "",
  };
}

/** Every setting the rows read, so the route asks for exactly these. */
export function previewSettingKeys(): string[] {
  const keys = Object.values(AI_TOOLS).flatMap((s) => (s.priceSetting ? [s.priceSetting.key] : []));
  return [...new Set(["ai_tools", "points_enforcement", DRAFT_PRICES_KEY, ...keys])];
}

export function previewRows(settings: ReadonlyMap<string, unknown>, runs: ReadonlyMap<string, PreviewRun>): PreviewRow[] {
  const aiTools = settings.get("ai_tools") ?? null;
  return Object.values(AI_TOOLS).map((spec) => {
    const runtime = resolveToolRuntime(spec, aiTools);
    const entry = toolSampleEntry(spec.id);
    const sample = isToolSample(entry);
    return {
      id: spec.id,
      label: adminToolLabelAr(spec.id),
      test: isTestTool(spec.id),
      mode: runtime.mode,
      mode_label: MODE_AR[runtime.mode],
      daily_limit: `${arabicPoints(runtime.dailyLimit)} لكل مستخدم في اليوم`,
      who: whoMayRunAr(spec),
      price: priceRuleAr(spec, settings),
      last_run: lastRun(runs.get(spec.id)),
      sample,
      note: entry === null ? "لم تُجهَّز لهذه الأداة بيانات تجريبية بعد." : "why" in entry ? entry.why : entry.note ?? null,
      href: sample ? null : (entry as { href?: string } | null)?.href ?? null,
    };
  });
}
