/**
 * lawyerInvitation.ts — owner v3 (09 item 3): a practical answer ends with an
 * invitation to a Nezamy lawyer (one line for every case since owner v9, 16
 * Dec 2026, OWN16-09), and a «اطلب الخدمة» button to an EXISTING client form with the service
 * pre-selected through its `?type=` — always the catalogue's own route for
 * that service, so the button bypasses no flow.
 *
 *   contract case — the simplified contract tool, or a question that names a
 *                   contract AND asks to review / draft / sign / amend it or
 *                   its clauses (G3 of the fix pass: «فصلني … قبل انتهاء
 *                   العقد» or a marriage contract is not that) →
 *                   «مراجعة من محام متخصص» (`contract-review`) on
 *                   the request form (/dashboard/client/requests/new);
 *   anything else → «طلب عام» (`general`) on the same
 *                   request form, so the consent box is offered in every
 *                   case (the consultation form does not read `fromRun`).
 *
 *   a government, NGO or provider account → the contact page: the request
 *                   form is closed to it (auth/routeAccess.ts).
 *
 * The link carries the run id only (`fromRun`), never his question or the
 * answer: the form reads his own run back and asks before attaching anything.
 *
 * Pure: no I/O, no framework imports — `node --test` runs it directly.
 */

/** The owner's line (v9, OWN16-09), verbatim. */
export const PRACTICAL_INVITATION_AR = "للحصول على دقة أفضل تواصل مع محامٍ مرخّص من نظامي";
export const INVITATION_BUTTON_AR = "اطلب الخدمة";
export const INVITATION_CONTACT_BUTTON_AR = "تواصل معنا";
/** Account types the client request form is closed to. */
const CONTACT_ONLY_TYPES: ReadonlySet<unknown> = new Set(["government", "ngo", "provider"]);

export type InvitationService = "contract-review" | "general";

export interface LawyerInvitation {
  line: string;
  serviceType: InvitationService;
  href: string;
  buttonLabel: string;
}

/** Each service's catalogue route (clientServiceCatalog.ts), and whether that form reads `fromRun`. */
const SERVICE_ROUTES: Readonly<Record<InvitationService, { route: string; readsRun: boolean }>> = {
  "contract-review": { route: "/dashboard/client/requests/new?type=contract-review", readsRun: true },
  general: { route: "/dashboard/client/requests/new?type=general", readsRun: true },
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
export function invitationFor(input: { tool?: unknown; question?: unknown; runId?: unknown; userType?: unknown }): LawyerInvitation {
  const contract = isContractCase(input.tool, input.question);
  const serviceType: InvitationService = contract ? "contract-review" : "general";
  const contact = CONTACT_ONLY_TYPES.has(input.userType);
  return {
    line: PRACTICAL_INVITATION_AR,
    serviceType,
    href: contact ? "/contact" : invitationHref(serviceType, input.runId),
    buttonLabel: contact ? INVITATION_CONTACT_BUTTON_AR : INVITATION_BUTTON_AR,
  };
}
