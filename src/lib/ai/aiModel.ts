/**
 * aiModel.ts — owner س٢١٩ (batch l16): the AI tools' model is chosen in the
 * admin settings, not in code. platform_settings 'ai_model' =
 * {"model": "models/gemini-3.5-flash-lite"} (the default, the model every
 * workflow ran on before this setting existed).
 *
 * The app reads it once per run (runCore readAiModel) and sends it as `model`
 * in the package to n8n — the tool's call and the library search writer's.
 * Every Gemini node takes it through an expression with a fallback to the
 * workflow's own model (n8n/ai/workflows.mjs MODEL_EXPR), and the parse step
 * reports the same name in `usage.model`, so the admin AI usage page prices
 * the run at the chosen model (modelPrices.ts).
 *
 * Allow-list = the models with a price row in modelPrices.ts: a model the
 * table cannot price cannot be chosen, so no run is ever left unpriced by the
 * setting. To offer another model, add its published price there first.
 *
 * A missing, malformed or unknown stored value reads as the default — a typo
 * can never send a name n8n would reject.
 *
 * Pure: relative imports only, so `node --test` runs it.
 */
import { MODEL_PRICES } from "./modelPrices.ts";

export const AI_MODEL_SETTING = "ai_model";
export const AI_MODEL_DEFAULT = "models/gemini-3.5-flash-lite";

/**
 * Owner answer ٢٢٦ (27 Nov 2026): a model Google refused is no longer offered.
 * It keeps its price row (older runs are still priced by it), but it is not a
 * choice: a setting that still names it reads as the default (parseAiModel),
 * so no tool runs on it, and the admin page says so (retiredAiModelNoteAr).
 */
export const AI_MODEL_RETIRED: ReadonlySet<string> = new Set(["models/gemini-3.1-flash-lite"]);

/** Every model the admin may choose ("models/<id>"), the default first. */
export const AI_MODEL_CHOICES: readonly string[] = Object.freeze([
  AI_MODEL_DEFAULT,
  ...Object.keys(MODEL_PRICES)
    .map((id) => `models/${id}`)
    .filter((m) => m !== AI_MODEL_DEFAULT && !AI_MODEL_RETIRED.has(m)),
]);

/** Arabic notes the admin page shows next to a choice (none = no note). */
export const AI_MODEL_NOTES_AR: Readonly<Record<string, string>> = Object.freeze({
  // What stays on Gemini whatever is chosen: the library search (embeddings) and the paragraph
  // it is searched with from the files (filesFacts.ts). The tools' file reading moved to Claude on
  // 10 Dec 2026, Sayegh v2 on 20 Dec.
  "models/claude-haiku-5-5": "تُكتب ردود الأدوات بنموذج Claude بالمفتاح المدفوع. ويبقى على نموذج Google المعتاد: بحث المكتبة، ومنه استخلاص ما يُبحث به من الملفات المرفوعة؛ فأبقِ رصيد Google مفعّلاً. جرّب «اختبار الاتصال» عبر النموذج (فوري ومؤجَّل) بعد الحفظ.",
  "models/claude-sonnet-5-5": "أدق من Haiku وأعلى سعراً بنحو عشرين ضعفاً، وقد تتجاوز الصياغات الطويلة مهلتها. تُكتب ردود الأدوات بنموذج Claude بالمفتاح المدفوع. ويبقى على نموذج Google المعتاد: بحث المكتبة، ومنه استخلاص ما يُبحث به من الملفات المرفوعة؛ فأبقِ رصيد Google مفعّلاً. جرّب «اختبار الاتصال» عبر النموذج (فوري ومؤجَّل) بعد الحفظ.",
});

/**
 * The stored setting names a retired model → the note the admin page shows
 * (the tools already run on the default); otherwise null.
 */
export function retiredAiModelNoteAr(value: unknown): string | null {
  const m = value && typeof value === "object" && !Array.isArray(value) ? (value as { model?: unknown }).model : undefined;
  if (typeof m !== "string" || !AI_MODEL_RETIRED.has(m.trim())) return null;
  return `النموذج المحفوظ سابقًا (${aiModelId(m.trim())}) أُوقف لأن Google رفضته، فتعمل كل الأدوات الآن بالنموذج الافتراضي (${aiModelId(AI_MODEL_DEFAULT)}). احفظ النموذج من القائمة لإزالة هذا التنبيه.`;
}

/**
 * Owner note 6 (8 Dec 2026): the name a person reads for a model id (with or
 * without "models/"); an id this list does not know is shown as it is.
 */
const MODEL_LABELS: Readonly<Record<string, { name: string; maker: string }>> = Object.freeze({
  "gemini-3.5-flash-lite": { name: "Gemini 3.5 Flash-Lite", maker: "Google" },
  "gemini-3.1-flash-lite": { name: "Gemini 3.1 Flash-Lite", maker: "Google" },
  "claude-haiku-5-5": { name: "Claude Haiku 5.5", maker: "Anthropic" },
  "claude-sonnet-5-5": { name: "Claude Sonnet 5.5", maker: "Anthropic" },
});

export function aiModelLabel(model: string): string {
  const id = aiModelId(model.trim());
  return MODEL_LABELS[id]?.name ?? id;
}

/** The model list's line: the name, the maker and its price per million tokens (modelPrices.ts). */
export function aiModelChoiceLabelAr(model: string): string {
  const id = aiModelId(model.trim());
  const price = MODEL_PRICES[id];
  const maker = MODEL_LABELS[id]?.maker;
  const usd = (v: number) => "$" + String(v);
  const rate = price ? ` — ${usd(price.inputUsdPerM)} للإدخال · ${usd(price.outputUsdPerM)} للإخراج لكل مليون رمز` : "";
  return `${aiModelLabel(model)}${maker ? ` (${maker})` : ""}${rate}`;
}

/** "models/gemini-3.5-flash-lite" → "gemini-3.5-flash-lite" (the id usage.model and the price table use). */
export const aiModelId = (model: string) => model.replace(/^models\//, "");

/** The stored setting → the model to send. Anything missing, malformed or not allow-listed → the default. */
export function parseAiModel(value: unknown): string {
  const m = value && typeof value === "object" && !Array.isArray(value) ? (value as { model?: unknown }).model : undefined;
  if (typeof m !== "string") return AI_MODEL_DEFAULT;
  const name = m.trim();
  return AI_MODEL_CHOICES.includes(name) ? name : AI_MODEL_DEFAULT;
}

/** The admin settings validator: exactly {"model": "<one of AI_MODEL_CHOICES>"}. */
export function aiModelSettingIssue(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return `قيمة ai_model يجب أن تكون كائناً بالشكل {"model":"${AI_MODEL_DEFAULT}"}`;
  }
  const keys = Object.keys(value as Record<string, unknown>);
  const m = (value as { model?: unknown }).model;
  if (keys.length !== 1 || keys[0] !== "model" || typeof m !== "string") {
    return `قيمة ai_model يجب أن تكون {"model": "اسم النموذج"} فقط`;
  }
  if (!AI_MODEL_CHOICES.includes(m)) {
    return `النموذج غير مسموح به. المسموح: ${AI_MODEL_CHOICES.join("، ")} (كل نموذج يجب أن يكون له سعر في جدول الأسعار أولاً)`;
  }
  return null;
}
