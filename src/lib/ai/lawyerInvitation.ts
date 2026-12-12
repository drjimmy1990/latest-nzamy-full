/**
 * lawyerInvitation.ts — owner v3 (09 item 3): the individual's practical
 * answer ends with an invitation to a Nezamy lawyer that fits his case, and a
 * «اطلب الخدمة» button to an EXISTING client form with the service
 * pre-selected through its `?type=` — always the catalogue's own route for
 * that service, so the button bypasses no flow.
 *
 *   contract case — the simplified contract tool, or a question that names a
 *                   contract AND asks to review / draft / sign / amend it or
 *                   its clauses (G3 of the fix pass: «فصلني … قبل انتهاء
 *                   العقد» or a marriage contract is not that) → the owner's
 *                   own line + «مراجعة من محام متخصص» (`contract-review`) on
 *                   the request form (/dashboard/client/requests/new);
 *   anything else → a general line + «رأي قانوني مكتوب» (`written-opinion`,
 *                   category consultation) on the consultation form
 *                   (/dashboard/client/consultation/new).
 *
 * The request-form link carries the run id only (`fromRun`), never his
 * question or the answer: that form reads his own run back and asks before
 * attaching anything. The consultation form does not read it, so its link
 * carries none.
 *
 * Pure: no I/O, no framework imports — `node --test` runs it directly.
 */

/** The owner's example line (01/09 item 3), verbatim. */
export const CONTRACT_INVITATION_AR = "استعن بمحامٍ من نظامي لمراجعة عقدك وتحديد التعديلات المناسبة";
/** The general line: the owner's opening, a case-neutral ending. */
export const GENERAL_INVITATION_AR = "استعن بمحامٍ من نظامي لدراسة حالتك وتحديد الخطوة المناسبة";
export const INVITATION_BUTTON_AR = "اطلب الخدمة";

export type InvitationService = "contract-review" | "written-opinion";

export interface LawyerInvitation {
  line: string;
  serviceType: InvitationService;
  href: string;
  buttonLabel: string;
}

/** Each service's catalogue route (clientServiceCatalog.ts), and whether that form reads `fromRun`. */
const SERVICE_ROUTES: Readonly<Record<InvitationService, { route: string; readsRun: boolean }>> = {
  "contract-review": { route: "/dashboard/client/requests/new?type=contract-review", readsRun: true },
  "written-opinion": { route: "/dashboard/client/consultation/new?type=written-opinion", readsRun: false },
};
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Tools whose result IS a contract. */
const CONTRACT_TOOLS: ReadonlySet<string> = new Set(["simple-contract"]);
/**
 * «عقد» / «عقود» as a word: an optional و/ف, an optional ب/ل/ك, an optional
 * ال/لل, and an optional pronoun — never inside another word («معقد», «انعقاد»).
 */
const CONTRACT_WORD = /(?:^|[^\p{L}])[وف]?[بلك]?(?:ال|لل)?عقو?د(?:ي|ك|ه|ها|هم|هما|نا|كم)?(?=$|[^\p{L}])/u;
/**
 * G3: the cue that makes «عقد» a contract to review — the coordinator's five
 * words only (مراجعة / صياغة / بنود / توقيع / تعديل), as words, with و/ف,
 * ب/ل, ال/لل and their pronoun or plural forms. Not «فسخ», «انتهاء», «زواج».
 */
const CONTRACT_CUE =
  /(?:^|[^\p{L}])[وف]?[بل]?(?:ال|لل)?(?:مراجع(?:ة|ت(?:ه|ها|ي|ك))|صياغ(?:ة|ت(?:ه|ها|ي|ك))|بنود(?:ه|ها|ي|ك)?|بند(?:ه|ها)?|توقيع(?:ه|ها|ي|ك)?|تعديل(?:ه|ها|ات|اته|اتها)?)(?=$|[^\p{L}])/u;
/** Harakat, the superscript alef and tatweel: «مُراجَعة» and «مراجعـــة» read as «مراجعة». */
const MARKS = /[\u064B-\u0652\u0670\u0640]/g;

/** True for the simplified contract, or a question about reviewing, drafting, signing or amending a contract. */
export function isContractCase(tool: unknown, question: unknown): boolean {
  if (typeof tool === "string" && CONTRACT_TOOLS.has(tool)) return true;
  if (typeof question !== "string") return false;
  const q = question.replace(MARKS, "");
  return CONTRACT_WORD.test(q) && CONTRACT_CUE.test(q);
}

/** The service's own catalogue route; the run id only for the form that reads it, and only when it is one. */
export function invitationHref(serviceType: InvitationService, runId: unknown): string {
  const { route, readsRun } = SERVICE_ROUTES[serviceType];
  if (!readsRun || typeof runId !== "string" || !RUN_ID.test(runId)) return route;
  return `${route}&fromRun=${runId}`;
}

/** The invitation that closes a practical answer. */
export function invitationFor(input: { tool?: unknown; question?: unknown; runId?: unknown }): LawyerInvitation {
  const contract = isContractCase(input.tool, input.question);
  const serviceType: InvitationService = contract ? "contract-review" : "written-opinion";
  return {
    line: contract ? CONTRACT_INVITATION_AR : GENERAL_INVITATION_AR,
    serviceType,
    href: invitationHref(serviceType, input.runId),
    buttonLabel: INVITATION_BUTTON_AR,
  };
}
