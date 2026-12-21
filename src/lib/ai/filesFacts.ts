/**
 * filesFacts.ts — l27 P0 (owner item ٢, 6 Dec 2026). A drafting run whose facts
 * are only in the attached files (legal-drafter's analysis with
 * facts_in_files, sayegh-v2's intake with no typed facts) had nothing to
 * search the library with but the branch and the memo kind («عمالي لائحة
 * دعوى»): it found unrelated texts and failed «ungrounded» (runs d0659783,
 * d99bf842). Here the files are read once, before the search, by the platform's
 * Gemini checks backend (geminiChecks.ts — the operator's choice, Vertex on
 * production), and the facts they hold lead the search.
 *
 * Best effort: off, a failed download or a model error is a short code and the
 * search goes on as before (runCore never refuses a run for it). Only the kinds
 * the model opens itself are sent (PDF, images); files go inline in order up to
 * FILES_FACTS_INLINE_BYTES (the request limit), the rest are left out. The
 * facts are not stored: they seed the searches only.
 *
 * 20 Dec 2026: the texts the court applied come FIRST in the paragraph. A case
 * under the civil-service regulation was searched as labour law because its
 * paragraph opened with the story and the regulation's name fell to the end.
 */

import type { AiFile } from "./aiFiles.ts";
import { AI_FILE_MIMES } from "./aiFiles.ts";
import { geminiGenerateContent, noThinkingFor, type GeminiChecksBackend } from "./geminiChecks.ts";
import { DEFAULT_GEMINI_LICENCE_MODEL } from "../lawyerSignup/providerConfig.ts";

/** The facts kept for the search writer (it cuts its own input at 3,000). */
export const FILES_FACTS_MAX = 2000;
/** What a generateContent request carries inline (20 MB with base64's third on top). */
export const FILES_FACTS_INLINE_BYTES = 14 * 1024 * 1024;
/** One call, downloads included. The run is already deferred (a job's 202 went out). */
export const FILES_FACTS_TIMEOUT_MS = 60_000;
/** Shorter than this is not facts (a refusal, «لا يوجد»). */
const FACTS_MIN = 20;

export const FILES_FACTS_PROMPT = [
  "المستندات أعلاه ملف قضية سعودية. استخلص منها ما يُبحث به عن نصوصها النظامية، في فقرة واحدة متصلة لا تتجاوز ٢٠٠٠ حرف، بهذا الترتيب:",
  "أولاً الأنظمة واللوائح والقرارات التي طبّقها الحكم أو احتج بها الأطراف، باسمها كاملاً مع رقم كل مادة؛ ثم موضوع النزاع وجهة القضاء (إدارية، عامة، تجارية، عمالية، جزائية…) والمسائل التي فصل فيها الحكم؛",
  "ثم الوقائع: صفة كل طرف (مدعٍ، مدعى عليه، موظف، عامل، صاحب عمل…)، والعلاقة بينهما، والتواريخ والمبالغ والمدد، وما حدث بالترتيب، وما يطلبه كل طرف.",
  "اكتب الوقائع كما هي في المستندات دون رأي أو تكييف، ولا تضف شيئاً ليس فيها.",
  "إن لم تجد وقائع قضية فاكتب: لا وقائع.",
].join("\n");

/** What the files are: a case (its facts lead the search), or a contract under review (its kind and its legal questions do). */
export type FilesFactsKind = "case" | "contract";

/** 21 Dec 2026: read as a case file, a contract answered «ليس ملف قضية», and its review was searched with that. */
export const FILES_FACTS_CONTRACT_PROMPT = [
  "المستند أعلاه عقد أو اتفاقية سعودية. اكتب ما يُبحث به عن النصوص النظامية التي تحكمه، في فقرة واحدة متصلة لا تتجاوز ١٢٠٠ حرف، بهذا الترتيب:",
  "أولاً نوع العقد في جملة قصيرة (عمل، إيجار، بيع، مقاولة، خدمات، توريد…)؛ ثم المسائل النظامية التي تثيرها بنوده فعلاً، كل مسألة بمصطلحها في الأنظمة السعودية، وأشدها أثراً على أحد الطرفين أولاً. من هذه المصطلحات: تحديد مقدار التعويض مقدماً، الإعفاء من المسؤولية عن الغش والخطأ الجسيم، فسخ العقد بعد الإعذار، الشروط التعسفية في عقد الإذعان، مكافأة نهاية الخدمة.",
  "لا تذكر إلا مسألة لها بند في هذا المستند، ولا تذكر أسماء الأطراف ولا المبالغ ولا بند النظام الواجب التطبيق والمحكمة المختصة، ولا تسمِّ نظاماً أو مادة لم يسمِّها العقد، ولا تبدِ رأياً.",
  "إن لم يكن المستند عقداً فاكتب: لا وقائع.",
].join("\n");

/**
 * The model: GEMINI_FACTS_MODEL, else the licence check's (GEMINI_LICENCE_MODEL — the
 * model already probed on this backend), else its default.
 */
export function filesFactsModel(env: Record<string, string | undefined>): string {
  return (env.GEMINI_FACTS_MODEL ?? "").trim() || (env.GEMINI_LICENCE_MODEL ?? "").trim() || DEFAULT_GEMINI_LICENCE_MODEL;
}

export type FilesFactsResult = { ok: true; text: string } | { ok: false; code: string };

/** The generateContent request: the files inline in order, the instruction after them. */
export function filesFactsRequest(parts: ReadonlyArray<{ mime: string; data: string }>, model: string, kind: FilesFactsKind = "case"): unknown {
  return {
    contents: [
      {
        role: "user",
        parts: [...parts.map((p) => ({ inlineData: { mimeType: p.mime, data: p.data } })), { text: kind === "contract" ? FILES_FACTS_CONTRACT_PROMPT : FILES_FACTS_PROMPT }],
      },
    ],
    generationConfig: { temperature: 0, maxOutputTokens: 2048, ...noThinkingFor(model) },
  };
}

/** The reply's text parts, joined and cut; null when there are no facts in it. */
export function factsFromReply(body: unknown): string | null {
  const candidates = (body as { candidates?: unknown } | null)?.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const parts = (candidates[0] as { content?: { parts?: unknown } } | null)?.content?.parts;
  if (!Array.isArray(parts)) return null;
  const text = parts
    .map((p) => (p && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : ""))
    .join("")
    .trim();
  if (text.length < FACTS_MIN || /^لا وقائع\.?$/.test(text)) return null;
  return text.slice(0, FILES_FACTS_MAX);
}

/** Reads the facts of the files a run was started with. Never throws. */
export async function readFilesFacts(
  files: ReadonlyArray<AiFile>,
  opts: { backend: GeminiChecksBackend | null; model: string; kind?: FilesFactsKind; fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<FilesFactsResult> {
  if (!opts.backend) return { ok: false, code: "off" };
  const readable = files.filter((f) => AI_FILE_MIMES[String(f.mime ?? "").toLowerCase()]);
  if (readable.length === 0) return { ok: false, code: "no_readable_file" };
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? FILES_FACTS_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;

  const parts: Array<{ mime: string; data: string }> = [];
  let budget = FILES_FACTS_INLINE_BYTES;
  for (const f of readable) {
    // The recorded size first: a file that cannot fit is not downloaded.
    if (f.bytes > budget) continue;
    let bytes: Uint8Array;
    try {
      const res = await fetchImpl(f.url, { signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) });
      if (!res.ok) return { ok: false, code: "download_failed" };
      bytes = new Uint8Array(await res.arrayBuffer());
    } catch {
      return { ok: false, code: "download_failed" };
    }
    if (bytes.byteLength > budget) continue;
    budget -= bytes.byteLength;
    parts.push({ mime: String(f.mime).toLowerCase(), data: Buffer.from(bytes).toString("base64") });
  }
  if (parts.length === 0) return { ok: false, code: "too_large" };

  const left = deadline - Date.now();
  if (left <= 0) return { ok: false, code: "timeout" };
  const called = await geminiGenerateContent({
    backend: opts.backend,
    model: opts.model,
    request: filesFactsRequest(parts, opts.model, opts.kind),
    timeoutMs: left,
    fetchImpl,
  });
  if (!called.ok) return { ok: false, code: called.detail };
  const text = factsFromReply(called.body);
  return text ? { ok: true, text } : { ok: false, code: "empty" };
}
