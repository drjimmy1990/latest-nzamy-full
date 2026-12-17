/**
 * entityAnswerLevel.ts — OWN16-23 (owner v9, 16 Dec 2026; release 30): the words of
 * the professional AI level of an entity whose legal department, lawyer or adviser
 * the team verified — for its people (the entity's data page) and for the team (the
 * admin user page). Who gets the level is decided on the server
 * (entityFullAnswersServer.ts, public.entity_full_answers_of).
 *
 * Pure: relative imports only, so `node --test` loads it.
 */
import type { AnswerPresentation } from "./answerPresentation.ts";

/** The account types the team may verify: a company, a government body, an association. */
export const VERIFIABLE_ENTITY_TYPES = ["corporate", "government", "ngo"] as const;
export type VerifiableEntityType = (typeof VERIFIABLE_ENTITY_TYPES)[number];

export function isVerifiableEntity(userType: unknown): userType is VerifiableEntityType {
  return (VERIFIABLE_ENTITY_TYPES as readonly unknown[]).includes(userType);
}

/** GET /api/v1/me/answer-level */
export interface AnswerLevelReply {
  level: AnswerPresentation;
  /** The team's mark on an entity he belongs to; "unreadable": the read failed; null: not in use yet. */
  entity: boolean | "unreadable" | null;
}

const ENTITY_AR: Record<VerifiableEntityType, string> = { corporate: "الشركة", government: "الجهة", ngo: "الجمعية" };

export type EntityLevelNotice =
  | { state: "verified" | "practical" | "unreadable"; title: string; body: string; href?: string; hrefLabel?: string }
  | null;

/** The card on the entity's data page; null where there is nothing true to say. */
export function entityLevelNotice(userType: unknown, entity: AnswerLevelReply["entity"]): EntityLevelNotice {
  if (!isVerifiableEntity(userType) || entity === null) return null;
  const name = ENTITY_AR[userType];
  if (entity === "unreadable") {
    return { state: "unreadable", title: "مستوى أدوات الذكاء القانوني", body: "تعذّرت قراءة حالة التوثيق الآن. حدّث الصفحة." };
  }
  if (entity) {
    return {
      state: "verified",
      title: "المستوى المهني الكامل مفعّل",
      body:
        `تحقق فريق نظامي من وجود إدارة قانونية أو محامٍ أو مستشار لدى ${name}. تعطي أدوات الذكاء القانوني المالك والأعضاء الذين قبلوا الدعوة إجابة مهنية كاملة بنصوص المواد ومصادرها.` +
        (userType === "corporate" ? " إيقاف خيار «لدى الشركة إدارة قانونية داخلية» يلغي هذا المستوى." : ""),
    };
  }
  return {
    state: "practical",
    title: "المستوى العملي المبسّط",
    body: `تعطي أدوات الذكاء القانوني أعضاء ${name} إجابة عملية مبسّطة دون نصوص المواد. إن كانت لدى ${name} إدارة قانونية أو محامٍ أو مستشار مرخّص، فاكتب إلى فريق نظامي ليطلب ما يثبت ذلك ثم يفعّل المستوى المهني الكامل.`,
    href: "/contact",
    hrefLabel: "طلب التحقق",
  };
}

// ── the administration's switch ─────────────────────────────────────────────

type Answer = { status: number; error: string };

/** What each answer of public.entity_full_answers_set() means; ok and unchanged are successes. */
export const ENTITY_LEVEL_ANSWER: Readonly<Record<string, Answer>> = Object.freeze({
  invalid: { status: 400, error: "اكتب سبباً من ١٠ إلى ٣٠٠ حرف." },
  not_authorized: { status: 403, error: "هذا الإجراء لفريق الإدارة المخوّل بالتحقق." },
  no_entity: { status: 404, error: "لا يملك هذا الحساب شركة أو جهة أو جمعية." },
  rejected_entity: { status: 409, error: "توثيق هذه المنشأة مرفوض أو موقوف. سوِّ حالة التوثيق أولاً." },
});
export const ENTITY_LEVEL_NOT_READY = { error: "توثيق الإدارة القانونية غير متاح بعد. لم يتغيّر شيء.", code: "not_ready" } as const;
export const ENTITY_LEVEL_DONE_AR = {
  on: "فُعّل المستوى المهني الكامل لأعضاء هذه المنشأة، وسُجّل السبب.",
  off: "أُلغي المستوى المهني الكامل، وعاد أعضاء هذه المنشأة إلى المستوى العملي، وسُجّل السبب.",
} as const;
/** The notice to the entity's owner. */
export const ENTITY_LEVEL_OWNER_NOTICE_AR = {
  on: { title: "فُعّل المستوى المهني الكامل", body: "تحقق فريق نظامي من الإدارة القانونية أو المحامي لدى منشأتك، وأصبحت أدوات الذكاء القانوني تعطي أعضاءها الإجابة المهنية الكاملة." },
  off: { title: "تغيّر مستوى أدوات الذكاء القانوني", body: "عادت أدوات الذكاء القانوني في منشأتك إلى المستوى العملي المبسّط. للاستفسار تواصل مع فريق نظامي." },
} as const;

/** The POST body { on, reason }, or null. */
export function parseEntityLevelBody(input: unknown): { on: boolean; reason: string } | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const { on, reason } = input as { on?: unknown; reason?: unknown };
  if (typeof on !== "boolean" || typeof reason !== "string") return null;
  const text = reason.replace(/\s+/g, " ").trim();
  return text.length >= 10 && text.length <= 300 ? { on, reason: text } : null;
}
