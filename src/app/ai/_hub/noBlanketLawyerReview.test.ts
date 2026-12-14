/**
 * Owner package v6 (13 Dec 2026, QA13-11): /ai said every AI output passes an
 * extra check by licensed Saudi lawyers (AiHub.tsx «مراجعة المحامين
 * المرخّصين»). No run is sent to a lawyer on its own — the tools' own notes
 * say «لم يراجعها محامٍ». A lawyer's view is a separate service the user asks
 * for, priced before the request (the consultation, «اطلب محامياً»).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const hub = readFileSync(join(import.meta.dirname, "AiHub.tsx"), "utf8");

test("/ai: no claim that every AI output is reviewed by lawyers", () => {
  assert.doesNotMatch(hub, /كل مخرجات AI تمر بمرحلة تحقق/);
  assert.doesNotMatch(hub, /All AI outputs pass through an additional verification stage/);
  assert.doesNotMatch(hub, /titleAr: "مراجعة المحامين المرخّصين"/);
});

test("/ai: the lawyer card says the AI is automatic and a lawyer is a separate, priced request", () => {
  assert.match(hub, /titleAr: "محامٍ مرخّص عند الحاجة"/);
  assert.match(hub, /descAr: "إجابات الذكاء الاصطناعي آلية ولا يراجعها محامٍ تلقائياً\. وإن أردت رأي محامٍ فاطلب استشارة من محامٍ مرخّص، خدمةً مستقلة يظهر سعرها قبل الطلب\."/);
  assert.match(hub, /descEn: "AI answers are automatic and not reviewed by a lawyer on their own\. For a lawyer's view, request a consultation with a licensed lawyer — a separate service whose price shows before you request it\."/);
});
