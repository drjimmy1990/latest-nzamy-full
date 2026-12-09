/**
 * libraryAiAccessCopy.ts — owner reply of 8 Dec 2026, note 1: what the /laws
 * library assistant (the AI tab, /laws/research, «اشرح لي») says when
 * GET /api/v1/ai/tool-status refuses it. Before this every refusal — the
 * licence included — read «قريباً — الذكاء الاصطناعي قيد التفعيل». Now each
 * reason (src/lib/ai/toolStatusClient.ts readToolAccess) has its own words and,
 * where there is one, the link that clears it. «قريباً» stays for the one case
 * it is true: the tool is switched off.
 *
 * A tier below the library's, the points and a library lock are refused by
 * the run itself (POST /api/v1/ai/runs), before any charge, with their own
 * sentence and link (_library-assistant.ts) — tool-status does not cover them.
 *
 * Pure, no I/O.
 */
import type { ToolAccessReason } from "./toolStatusClient.ts";

/** _library-assistant.ts LIBRARY_AI_SOON, word for word (libraryAiAccessCopy.test.ts pins them equal). */
export const LIBRARY_AI_SOON_TEXT =
  "الذكاء الاصطناعي قيد التفعيل وقريباً سيتوفر.\nحالياً يمكنك تصفح المواد والاستعانة بالفهرس والمبادئ والسوابق.";

export interface LibraryAiAccessCopy {
  title: string;
  body: string;
  action: { label: string; href: string } | null;
  /** Only for `unavailable`: the screen offers to ask again. */
  retry: boolean;
}

export function libraryAiAccessCopy(
  access: { reason: ToolAccessReason | null; verifyHref: string | null },
  loginNext = "/laws",
): LibraryAiAccessCopy {
  switch (access.reason) {
    case "tool_off":
      return { title: "قريباً", body: LIBRARY_AI_SOON_TEXT, action: null, retry: false };
    case "licence":
      return access.verifyHref
        ? {
            title: "وثّق رخصتك لتفعيل باحث المكتبة الذكي",
            body: "يُتاح باحث المكتبة الذكي لحسابك بعد أن يعتمد فريق المنصة توثيق ترخيصك. أكمل التوثيق، وتُفتح الأداة فور اعتماده.",
            action: { label: "إكمال توثيق الرخصة", href: access.verifyHref },
            retry: false,
          }
        : {
            title: "توثيق مكتبك لم يكتمل بعد",
            body: "يُتاح باحث المكتبة الذكي لحساب المكتب بعد أن يعتمد فريق المنصة توثيق مكتبك.",
            action: null,
            retry: false,
          };
    case "role":
      return {
        title: "باحث المكتبة الذكي غير متاح لنوع حسابك",
        body: "يُتاح باحث المكتبة الذكي لحسابات الأفراد والمحامين والمكاتب والشركات والجهات. ويمكنك تصفح المواد والفهرس والمبادئ والسوابق كالمعتاد.",
        action: { label: "تواصل معنا", href: "/contact" },
        retry: false,
      };
    case "consultant_blocked":
      return {
        title: "غير متاح للمستشار المستقل",
        body: "هذه الأداة لا تُتاح للمستشار المستقل. ويمكنك تصفح المواد والفهرس والمبادئ والسوابق كالمعتاد.",
        action: null,
        retry: false,
      };
    case "signed_out":
      return {
        title: "سجّل الدخول",
        body: "سجّل الدخول لتستخدم باحث المكتبة الذكي. يفتحه اشتراك المكتبة، وكل سؤال بنقاط.",
        action: { label: "تسجيل الدخول", href: `/login?next=${encodeURIComponent(loginNext)}` },
        retry: false,
      };
    case "unavailable":
    default:
      return {
        title: "تعذّر التحقق الآن",
        body: "تعذّر التحقق من إتاحة باحث المكتبة الذكي لحسابك. أعد المحاولة بعد قليل.",
        action: null,
        retry: true,
      };
  }
}
