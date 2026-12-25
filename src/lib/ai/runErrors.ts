/**
 * runErrors.ts — what a failed AI run tells its owner. The one source for the
 * job poll (useAiRun) and the run viewer (/ai/runs/[id]).
 *
 * A credit run gets its founder credit back, never «أُعيدت نقاطك» (R20). A run
 * whose refund did not happen, or that was never charged, claims none.
 *
 * CHAT-13 (owner v10, 19 Dec 2026): a reply cut at the length limit has one
 * sentence for every way of paying. A run ends failed and gives back what paid
 * for it in one transaction (ai_fail_run), so it is true whenever it is shown.
 *
 * Pure; a client page may import it, so it never imports runCore.ts.
 */
import { FOUNDER_CREDIT_REFUNDED_FAILURE } from "../membership/founderPlan.ts";

const REFUNDED_FAILURE = "تعذّر إكمال الطلب، وأُعيدت نقاطك";
const UNREFUNDED_FAILURE = "تعذّر إكمال الطلب";

/**
 * A job's failure now reaches the user by polling, as its error_code, so the
 * specific sentence travels here. Literal copies of runCore's AI_COPY
 * (runErrors.test.ts pins them equal), so the client bundle never imports it.
 */
export const RUN_ERROR_AR: Readonly<Record<string, string>> = {
  no_sources: "لم أجد في مكتبة الأنظمة نصوصاً تتعلق بسؤالك، وأُعيدت نقاطك — جرّب صياغة أخرى",
  ungrounded: "لم تُجب نصوص المكتبة التي وجدتها عن سؤالك، وأُعيدت نقاطك — جرّب صياغة أخرى",
  citation_invented: "تضمّنت النتيجة إحالة نظامية لا نجدها في مكتبتنا ولا في نص مستندك، فلم نسلّمها وأُعيدت نقاطك — أعد المحاولة",
  citation_unread_file: "تضمّنت النتيجة إحالة نظامية لا نجدها في مكتبتنا، ولم نتمكن من قراءة نص مرفقك للتأكد من أنها منه، فلم نسلّمها وأُعيدت نقاطك — اكتب نص الإحالة في الطلب أو ارفع المرفق بصيغة Word",
  citation_malformed: "تضمّنت النتيجة إحالة ناقصة لا يمكن التحقق منها، فلم نسلّمها وأُعيدت نقاطك — أعد المحاولة",
  citation_unavailable: "تعذّر التحقق من الإحالات النظامية مؤقتاً، وأُعيدت نقاطك — أعد المحاولة بعد قليل",
  citation_limit: "تضمّنت النتيجة إحالات نظامية أكثر مما يمكن التحقق منه في طلب واحد، فلم نسلّمها وأُعيدت نقاطك — قسّم الطلب على جزأين",
  output_truncated: "انقطع الرد قبل أن يكتمل، فلم يُحسب عليك شيء من نقاطك ولا من حصتك — أعد المحاولة، وإن تكرّر ذلك فاختصر الطلب أو قسّمه",
  timeout: "استغرق الطلب وقتاً أطول من المسموح، وأُعيدت نقاطك — حاول مرة أخرى",
  schema_invalid: "وصل الرد ناقصاً أو بصيغة لا يمكن عرضها، فلم نسلّمه وأُعيدت نقاطك — أعد المحاولة",
  no_queries: REFUNDED_FAILURE,
  store_failed: REFUNDED_FAILURE,
  bad_reply: REFUNDED_FAILURE,
  model_error: REFUNDED_FAILURE,
  unreachable: REFUNDED_FAILURE,
  internal: REFUNDED_FAILURE,
};

const reasonOf = (code: string | null | undefined): string | null =>
  code && Object.prototype.hasOwnProperty.call(RUN_ERROR_AR, code) ? RUN_ERROR_AR[code] : null;
/** A reason without its word on points: nothing was taken, or nothing is known to have been given back. */
const withoutPoints = (message: string): string =>
  message.replace(/،? وأُعيدت نقاطك/, "").replace("، فلم يُحسب عليك شيء من نقاطك ولا من حصتك", "");

/**
 * v14 (25 Dec 2026): a run that took no points (an admin's, a free one) says why it failed too; it used to
 * say «تعذّر إكمال الطلب» alone, so the owner's own tests could not tell him what had stopped.
 */
export function runFailureMessage(code: string | null, refunded: boolean, creditUsed: boolean): string {
  if (code === "output_truncated") return RUN_ERROR_AR.output_truncated;
  if (creditUsed) return FOUNDER_CREDIT_REFUNDED_FAILURE;
  const reason = reasonOf(code);
  if (!refunded) return reason ? withoutPoints(reason) : UNREFUNDED_FAILURE;
  return reason ?? REFUNDED_FAILURE;
}

/**
 * C2, C3: the same sentence for a tool's free later stage. A run that fails as it starts
 * answers with the texts above, but this one took no points: the first stage's stay paid,
 * so the screen must claim neither a refund nor that nothing was charged. One that ended
 * failed has no refund stored either, so its message is the general one: `code` names why.
 */
export function freeStageFailure(message: string, code?: string | null): string {
  return withoutPoints((message === UNREFUNDED_FAILURE ? reasonOf(code) : null) ?? message);
}

/**
 * A page gave up watching, and the run may still end by itself. /ai/runs/<id> is
 * the one place that is real for every account. No alert exists, so none is
 * promised, and a run abandoned by a restart ends only when the sweep reaches it,
 * so no result or refund is promised either.
 */
export const RUN_STILL_RUNNING_AR = "ما زال الطلب قيد التنفيذ — تابعه من صفحة الطلب، ولا تُعِد تشغيله الآن حتى لا يُحتسب مرتين";
export const RUN_SESSION_LOST_AR = "توقفت متابعة الطلب لأن جلستك انتهت. قد يكون الطلب ما زال يعمل وقد تكون نقاطه خُصمت — سجّل الدخول وتحقق من صفحة الطلب قبل تشغيله مرة أخرى";
export const RUN_NOT_FOUND_AR = "تعذّر العثور على هذا الطلب";

export interface ProgressItem {
  id: number;
  kind: string;
  label: string;
}

const PROGRESS_KEEP = 60;

/** What the waiting screen holds: each event once, oldest first, the latest 60. */
export function mergeProgressEvents(prev: ProgressItem[], next: ProgressItem[]): ProgressItem[] {
  const byId = new Map<number, ProgressItem>();
  for (const e of prev) byId.set(e.id, e);
  for (const e of next) byId.set(e.id, e);
  return [...byId.values()].sort((a, b) => a.id - b.id).slice(-PROGRESS_KEEP);
}
