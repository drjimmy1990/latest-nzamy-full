/**
 * integrationStatus.ts — «حالة الربط» in the admin settings (owner package
 * v4.5, file 02 §3 step 4): green / red for each outside link the platform
 * needs, WITHOUT revealing any secret. The answer holds booleans, variable
 * NAMES, the time of the last AI result that came back, and whether the AI
 * workflow server answered its health check — never a value, a URL or a host.
 *
 *   ai_outbound   N8N_AI_BASE_URL + NZAMY_AI_KEY     the platform calls the AI workflows
 *   ai_callback   NZAMY_AI_CALLBACK_KEY              the workflows hand results back
 *   licence_ai    LAWYER_LICENCE_AI=on + GEMINI_API_KEY   «التحقق الآلي من الرخصة»
 *                 (l24: with GEMINI_CHECKS_BACKEND=vertex, VERTEX_SERVICE_ACCOUNT_JSON_B64
 *                 instead of the key — src/lib/ai/geminiChecks.ts; names only, as below;
 *                 10 Dec 2026: with a Claude GEMINI_LICENCE_MODEL, ANTHROPIC_API_KEY too —
 *                 src/lib/ai/claudeChecks.ts)
 *   whatsapp      ZERNIO_API_KEY + ZERNIO_WHATSAPP_ACCOUNT_ID   WhatsApp phase 1
 *   events        N8N_WEBHOOK_BASE_URL + N8N_WEBHOOK_SECRET    signed event webhooks
 *   points        platform_settings.points_enforcement           points are charged
 *
 * The health check (healthzUrl) is the n8n server's own GET /healthz on the
 * ORIGIN of N8N_AI_BASE_URL — no workflow, webhook or path of ours is called.
 *
 * Pure (no imports), so `node --test` loads it.
 */

export type Env = Record<string, string | undefined>;

export type PingState = "ok" | "unreachable" | "not_checked" | "not_configured";

export interface IntegrationFacts {
  /** finished_at of the newest AI job run that succeeded (its result came back), or null. */
  lastCallbackAt: string | null;
  /** platform_settings.points_enforcement; null when it could not be read. */
  pointsEnforcement: boolean | null;
  ping: PingState;
}

export interface IntegrationCheck {
  id: "ai_outbound" | "ai_callback" | "licence_ai" | "whatsapp" | "events" | "points";
  labelAr: string;
  ok: boolean;
  /** The variable names this check needs (names only — public in .env.example). */
  envNames: string[];
  /** The names among envNames that are missing on this server. */
  missing: string[];
}

export interface IntegrationReport {
  checks: IntegrationCheck[];
  lastCallbackAt: string | null;
  ping: PingState;
}

function has(v: string | undefined): boolean {
  return typeof v === "string" && v.trim().length > 0;
}

function on(v: string | undefined): boolean {
  return typeof v === "string" && v.trim().toLowerCase() === "on";
}

function check(id: IntegrationCheck["id"], labelAr: string, env: Env, names: string[], extra = true): IntegrationCheck {
  const missing = names.filter((n) => !has(env[n]));
  return { id, labelAr, ok: missing.length === 0 && extra, envNames: names, missing };
}

export function integrationReport(env: Env, facts: IntegrationFacts): IntegrationReport {
  const vertex = (env.GEMINI_CHECKS_BACKEND ?? "").trim().toLowerCase() === "vertex";
  // the same test as claudeChecks.ts isClaudeModel (this file stays import-free)
  const claude = /^claude-[0-9a-z.-]+$/.test((env.GEMINI_LICENCE_MODEL ?? "").trim().replace(/^models\//, ""));
  const licence = check(
    "licence_ai",
    "التحقق الآلي من الرخصة",
    env,
    ["LAWYER_LICENCE_AI", vertex ? "VERTEX_SERVICE_ACCOUNT_JSON_B64" : "GEMINI_API_KEY", ...(claude ? ["ANTHROPIC_API_KEY"] : [])],
    on(env.LAWYER_LICENCE_AI),
  );
  if (has(env.LAWYER_LICENCE_AI) && !on(env.LAWYER_LICENCE_AI)) licence.missing.push("LAWYER_LICENCE_AI=on");
  return {
    checks: [
      check("ai_outbound", "إرسال طلبات الذكاء الاصطناعي إلى مسارات العمل", env, ["N8N_AI_BASE_URL", "NZAMY_AI_KEY"]),
      check("ai_callback", "استقبال نتائج مسارات العمل (مفتاح الرد)", env, ["NZAMY_AI_CALLBACK_KEY"]),
      licence,
      check("whatsapp", "إشعارات واتساب (المرحلة الأولى)", env, ["ZERNIO_API_KEY", "ZERNIO_WHATSAPP_ACCOUNT_ID"]),
      check("events", "تنبيهات الأحداث الموقّعة إلى مسارات العمل", env, ["N8N_WEBHOOK_BASE_URL", "N8N_WEBHOOK_SECRET"]),
      {
        id: "points",
        labelAr: "خصم النقاط على أدوات الذكاء الاصطناعي",
        ok: facts.pointsEnforcement === true,
        envNames: [],
        missing: facts.pointsEnforcement === true ? [] : ["points_enforcement"],
      },
    ],
    lastCallbackAt: typeof facts.lastCallbackAt === "string" && facts.lastCallbackAt ? facts.lastCallbackAt : null,
    ping: has(env.N8N_AI_BASE_URL) ? facts.ping : "not_configured",
  };
}

/**
 * The n8n server's own health endpoint on the ORIGIN of the base URL
 * (https://host/healthz), or null when the base is not an http(s) URL. Never
 * a path of ours: no workflow runs.
 */
export function healthzUrl(baseUrl: string | undefined): string | null {
  if (!has(baseUrl)) return null;
  try {
    const u = new URL(baseUrl!.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.origin}/healthz`;
  } catch {
    return null;
  }
}
