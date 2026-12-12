/**
 * lawyerInvitation.ts — owner v3 (09 item 3): the individual's practical
 * answer ends with an invitation to a Nezamy lawyer that fits his case, and a
 * «اطلب الخدمة» button to the EXISTING client request form
 * (/dashboard/client/requests/new, NewRequestWizard) with the service
 * pre-selected through its `?type=` (the category follows the service).
 *
 *   contract case — the simplified contract tool, or a question about his
 *                   contract → the owner's own line + «مراجعة من محام متخصص»
 *                   (`contract-review`, category contracts);
 *   anything else → a general line + «طلب عام» (`general`).
 *
 * The link carries the run id only (`fromRun`), never his question or the
 * answer: the form reads his own run back and asks before attaching anything.
 *
 * Pure: no I/O, no framework imports — `node --test` runs it directly.
 */

/** The owner's example line (01/09 item 3), verbatim. */
export const CONTRACT_INVITATION_AR = "استعن بمحامٍ من نظامي لمراجعة عقدك وتحديد التعديلات المناسبة";
/** The general line: the owner's opening, a case-neutral ending. */
export const GENERAL_INVITATION_AR = "استعن بمحامٍ من نظامي لدراسة حالتك وتحديد الخطوة المناسبة";
export const INVITATION_BUTTON_AR = "اطلب الخدمة";

export type InvitationService = "contract-review" | "general";

export interface LawyerInvitation {
  line: string;
  serviceType: InvitationService;
  href: string;
  buttonLabel: string;
}

const REQUEST_FORM = "/dashboard/client/requests/new";
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Tools whose result IS a contract. */
const CONTRACT_TOOLS: ReadonlySet<string> = new Set(["simple-contract"]);
/**
 * «عقد» / «عقود» as a word: an optional و/ف, an optional ب/ل/ك, an optional
 * ال/لل, and an optional pronoun — never inside another word («معقد», «انعقاد»).
 */
const CONTRACT_WORD = /(?:^|[^\p{L}])[وف]?[بلك]?(?:ال|لل)?عقو?د(?:ي|ك|ه|ها|هم|هما|نا|كم)?(?=$|[^\p{L}])/u;

/** True for the simplified contract, or a question that names his contract. */
export function isContractCase(tool: unknown, question: unknown): boolean {
  if (typeof tool === "string" && CONTRACT_TOOLS.has(tool)) return true;
  return typeof question === "string" && CONTRACT_WORD.test(question);
}

/** The existing request form, the service pre-selected; a run id only when it is one. */
export function invitationHref(serviceType: InvitationService, runId: unknown): string {
  const params = new URLSearchParams({ type: serviceType });
  if (typeof runId === "string" && RUN_ID.test(runId)) params.set("fromRun", runId);
  return `${REQUEST_FORM}?${params.toString()}`;
}

/** The invitation that closes a practical answer. */
export function invitationFor(input: { tool?: unknown; question?: unknown; runId?: unknown }): LawyerInvitation {
  const contract = isContractCase(input.tool, input.question);
  const serviceType: InvitationService = contract ? "contract-review" : "general";
  return {
    line: contract ? CONTRACT_INVITATION_AR : GENERAL_INVITATION_AR,
    serviceType,
    href: invitationHref(serviceType, input.runId),
    buttonLabel: INVITATION_BUTTON_AR,
  };
}
