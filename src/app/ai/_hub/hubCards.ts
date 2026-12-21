/**
 * hubCards.ts — the /ai hub's cards and who is shown which (signed-in hub).
 *
 * Moved out of AiHub.tsx (batch l24, owner item ١٧ of 1 Dec 2026) so node --test
 * can build each account's hub: the data and the rules are unchanged; the icon
 * is a key AiHub.tsx maps to its Phosphor component. What is new is the last
 * step, withoutDeadHubCards: a card whose page is still «قريباً» (or whose badge
 * or text says «قريباً» / «قيد التفعيل» / «غير متاح») is not drawn for any
 * account (navigation.deadRoutes.ts). l26 (owner, 4 Dec 2026): the admin's own
 * all-tools view included — l24 had kept the dead cards there for him.
 *
 * Pure: relative `.ts` imports (type-only `@/` imports are erased).
 */
import type { UserPermission } from "@/hooks/useUser";
import { LAWYER_AI_TOOLS, type LawyerAiTool } from "../../../constants/lawyerAiCatalog.ts";
import { getLawyerAiBadge } from "../../../constants/lawyerAiBadges.ts";
import { isDeadRow } from "../../../constants/navigation.deadRoutes.ts";
import { isConsultantBlockedPath } from "../../../lib/auth/practiceKind.ts";
import { isIndependentConsultantSession } from "../../../lib/auth/consultantScope.ts";
import { canSeeLawyerTools, isLawyerOnlyAiHref } from "../../../lib/ai/lawyerOnlyTools.ts";
import { adminAiOrder } from "../../../lib/ai/adminAiTools.ts";
import { CONTRACT_REVIEW_HREF } from "../contracts/_mode.ts";
import { BRIEF_REVIEW_HREF } from "../draft/_tab.ts";
import { advisorModeFor } from "../assistant/_mode.ts";

/** The Phosphor icons AiHub.tsx maps these keys to. */
export type HubIconKey =
  | "ChatCircleDots"
  | "PencilSimple"
  | "FileMagnifyingGlass"
  | "Notebook"
  | "FileText"
  | "Gavel"
  | "Sparkle"
  | "MagnifyingGlass"
  | "Brain"
  | "UserCheck"
  | "Translate"
  | "Robot"
  | "Database"
  | "Envelope"
  | "Globe"
  | "Handshake";

export type AiToolCard = {
  id: string | null;
  href: string;
  titleAr: string;
  titleEn: string;
  iconKey: HubIconKey;
  descAr: string;
  descEn: string;
  badge?: string;
  badgeAr?: string;
  badgeEn?: string;
};

const LAWYER_AI_ICON_MAP: Record<LawyerAiTool["permission"], HubIconKey> = {
  "ai:consult": "ChatCircleDots",
  "ai:quick-answer": "ChatCircleDots",
  "ai:draft": "PencilSimple",
  "ai:brief-check": "FileMagnifyingGlass",
  "ai:collector": "Notebook",
  "ai:contracts": "FileText",
  "ai:contract-drafter": "FileText",
  "ai:wargaming": "Gavel",
  "ai:analyze-strength": "Sparkle",
  "ai:analyze": "MagnifyingGlass",
  "ai:legal-opinion": "Brain",
  "ai:procedures": "UserCheck",
  "ai:fee-calculator": "Sparkle",
  "ai:najiz-optimizer": "Sparkle",
  "ai:direction-support": "Sparkle",
  "ai:legal-translate": "Translate",
  "ai:transcriber": "Notebook",
  "ai:compare": "Sparkle",
  "ai:secretary": "Robot",
  "ai:monitor": "Database",
  "ai:communicate": "Envelope",
  "ai:assistant": "Robot",
};

export const LEGACY_AI_TOOLS: AiToolCard[] = [
  { id: "ai:draft", href: "/ai/draft", titleAr: "الصائغ القانوني", titleEn: "Legal Drafter", iconKey: "PencilSimple", descAr: "صياغة عقود ومذكرات قانونية احترافية", descEn: "Draft professional legal contracts and memos" },
  { id: "ai:contracts", href: "/ai/contract-drafter", titleAr: "محترف العقود المختصر", titleEn: "Contract Drafter Lite", iconKey: "FileText", descAr: "أنشئ مسودة عقد بسيطة في دقائق ثم احصل على مراجعة محامٍ", descEn: "Create a simple contract draft in minutes, then get lawyer review", badgeAr: "بالنقاط", badgeEn: "Points" },
  { id: "ai:quick-answer", href: "/ai/assistant", titleAr: "المستشار القانوني الذكي", titleEn: "Smart Legal Advisor", iconKey: "ChatCircleDots", descAr: "سؤال محدد ← إجابة فورية مستندة للنظام السعودي", descEn: "One question → instant answer grounded in Saudi law", badge: "جديد" },
  { id: "ai:memo-studio", href: "/ai/wargaming", titleAr: "المحاكي الشامل للقضايا", titleEn: "Litigation Studio", iconKey: "Gavel", descAr: "دمج الذكاء الاصطناعي (قوة الموقف، الخصوم، الجلسات، والمذكرات)", descEn: "Integrated AI for position strength, opponents, hearings & memos", badge: "مُدمَج" },
  { id: "ai:consult", href: "/ai/consult", titleAr: "المستشار الذكي", titleEn: "AI Advisor", iconKey: "ChatCircleDots", descAr: "غير متاحة حالياً — قيد الإعداد.", descEn: "Not available yet — in preparation.", badgeAr: "قريباً", badgeEn: "Soon" },
  // Wave 1 task 6: the client analyzer ends at the beta gate's "not
  // available" card (betaGatedRoutes.ts), so its card promises nothing live.
  { id: "ai:analyze", href: "/ai/analyze", titleAr: "فاحص المستندات والقضايا", titleEn: "Case & Doc Analyzer", iconKey: "MagnifyingGlass", descAr: "غير متاحة حالياً — قيد الإعداد.", descEn: "Not available yet — in preparation.", badgeAr: "قريباً", badgeEn: "Soon" },
  { id: "ai:legal-opinion", href: "/ai/legal-opinion", titleAr: "الرأي الفصل", titleEn: "Al-Ra'y Al-Fasl", iconKey: "Brain", descAr: "استشارة وخطاب (آلياً حيث يُتاحان) · دراسة · بحث قانوني · عناية واجبة", descEn: "Consultation and letter (automatic where available) · Study · Research · Due Diligence", badge: "PRO", badgeAr: "احترافية" },
  // l28 item F (owner ٩): the review tab of «الصائغ القانوني».
  { id: "ai:brief-check", href: BRIEF_REVIEW_HREF, titleAr: "مراجعة وتدقيق مذكرة", titleEn: "Brief Review", iconKey: "FileMagnifyingGlass", descAr: "ارفع مذكرتك ليراجعها الذكاء الاصطناعي: الثغرات مع تصحيح مقترح، والتحقق من كل مادة تستشهد بها", descEn: "Upload your brief for an AI review: its gaps with a suggested fix, and every cited article checked in the library" },
  { id: "ai:procedures", href: "/ai/procedures", titleAr: "المرشد القضائي", titleEn: "Court Guide", iconKey: "UserCheck", descAr: "توجيهك للإجراءات الصحيحة أمام المحاكم", descEn: "Guide to court procedures" },
  // l28 (owner ٩): «المتحدث الذكي» is the short message of «الرأي الفصل» now; no card of its own.
  { id: "ai:assistant", href: "/ai/assistant", titleAr: "المستشار القانوني الذكي", titleEn: "Smart Legal Advisor", iconKey: "Robot", descAr: "مساعد قانوني شخصي دائم عبر محادثة ذكية مطولة", descEn: "Persistent personal legal assistant through smart chat" },
  // Corporate specific. Owner answer ١١٥: /ai/corp/compliance and /ai/tracker
  // (a redirect to /ai/corp/corpmind) render DashboardComingSoon now — both
  // pages printed fixed results — so their cards say «قريباً» and promise
  // nothing live.
  { id: "ai:corp:compliance", href: "/ai/corp/compliance", titleAr: "مراقب الامتثال", titleEn: "Compliance", iconKey: "Database", descAr: "فحص امتثال الشركة للأنظمة — قيد الإعداد", descEn: "Company regulatory compliance check — in preparation", badgeAr: "قريباً", badgeEn: "Soon" },
  { id: "ai:tracker", href: "/ai/tracker", titleAr: "المُعقّب الذكي", titleEn: "AI Agent", iconKey: "Sparkle", descAr: "وكيل لمتابعة المعاملات — قيد الإعداد", descEn: "Agent to follow up on transactions — in preparation", badgeAr: "قريباً", badgeEn: "Soon" },
  { id: "ai:monitor", href: "/ai/monitor", titleAr: "راصد التشريعات", titleEn: "Law Monitor", iconKey: "Database", descAr: "الأنظمة قيد النفاذ والنافذة حديثاً وأحدث الإصدارات من المكتبة", descEn: "Upcoming, newly in-force and latest laws from the library" }
];

// Renamed by the owner (Q154): «القضاء والتشريع المقارن». The page renders
// DashboardComingSoon in both its tabs, so the card says «قريباً» and promises
// nothing live — it used to read «بحث حي» over a timer-driven mock.
const GLOBAL_RESEARCH_CARD: AiToolCard = {
  id: null,
  href: "/ai/global",
  titleAr: "القضاء والتشريع المقارن",
  titleEn: "Comparative Law",
  iconKey: "Globe",
  descAr: "السوابق القضائية الدولية والتشريعات المقارنة — قيد الإعداد والربط الدولي",
  descEn: "International precedents and comparative legislation — in preparation",
  badgeAr: "قريباً",
  badgeEn: "Soon",
};

/**
 * Owner ١٢٣ (batch l12 simpledraft): «صائغ العقود المبسّط» for individuals and
 * businesses only (SIMPLE_CONTRACT_ROLES — micro too since l27, owner q٦٤;
 * never the lawyer or the firm). It
 * ships off: the hub marks it «قيد التفعيل» until tool-status says it runs
 * (useLiveTools), and its page says the same. Owner ١٧ (l24): a card marked
 * «قيد التفعيل» is no longer drawn — it appears once the tool runs.
 */
export const SIMPLE_CONTRACT_HREF = "/ai/simple-contract";

/** l28 item A (owner ٩): «المستشار القانوني الذكي» — the quick question and the assistant on one page. */
export const ADVISOR_HREF = "/ai/assistant";
const ADVISOR_PERMISSIONS: readonly string[] = ["ai:quick-answer", "ai:assistant", "ai:consult"];
/** The permissions of the catalog rows merged into this card's row (LawyerAiTool.mergedInto). */
function mergedPermissionsOf(cardId: string): string[] {
  return LAWYER_AI_TOOLS.filter((tool) => tool.mergedInto === cardId).map((tool) => tool.permission);
}
const SIMPLE_CONTRACT_AUDIENCE: ReadonlySet<string> = new Set(["individual", "corporate", "micro", "admin"]);
const SIMPLE_CONTRACT_CARD: AiToolCard = {
  id: null,
  href: SIMPLE_CONTRACT_HREF,
  titleAr: "صائغ العقود المبسّط",
  titleEn: "Simple Contract Drafter",
  iconKey: "PencilSimple",
  descAr: "اختر نوع العقد واكتب بياناته، فتصلك مسوّدة عقد مبسّطة استرشادية بلغة واضحة.",
  descEn: "Pick the contract type and fill in its details to get a simple, guidance-only draft.",
};

/**
 * l28 item D (owner ٩): «مفاوض العقود» is deleted (its page is a 308 to the review)
 * and the review of «محترف العقود» has a card of its own, «مراجعة وتفاوض عقد» —
 * the third of the owner's «استوديو العقود». Its page is /ai/contracts, so it is
 * drawn when that card is (the plan's ai:contracts) and the lawyer-only rule
 * (LAWYER_ONLY_AI_PAGES reads the path). l28 fix round 1 (M6): it also keeps the
 * negotiator card's own rule (l26) — a lawyer-tools account while tool-status says
 * contract-negotiator runs for it (HubView.negotiatorLive) — so a firm on free or
 * shield, which has no ai:contracts, does not lose the card it had. No price
 * badge: the review's price is not shown before it runs (q296); the page says
 * what the account can do (the AI review or the team order).
 */
const CONTRACT_REVIEW_CARD: AiToolCard = {
  id: null,
  href: CONTRACT_REVIEW_HREF,
  titleAr: "مراجعة وتفاوض عقد",
  titleEn: "Contract Review & Negotiation",
  iconKey: "Handshake",
  descAr: "ارفع عقدك الحالي لمراجعته بنداً بنداً وكشف مخاطره لمصلحة الطرف الذي تمثّله.",
  descEn: "Upload your current contract for a clause-by-clause review of its risks, for the party you represent.",
};

/** l28 item D (owner ٩): «استوديو العقود» — the contract pages, in the owner's order: simple, pro, review. */
export const CONTRACT_STUDIO_TITLE_AR = "استوديو العقود";
export const CONTRACT_STUDIO_TITLE_EN = "Contract Studio";
export const CONTRACT_STUDIO_HREFS: readonly string[] = [SIMPLE_CONTRACT_HREF, "/ai/contract-drafter", "/ai/contracts", CONTRACT_REVIEW_HREF];

/**
 * The hub's cards around the studio: the cards before its first card, the studio's
 * own in the owner's order, and the rest. Each account's order (the admin's
 * included) is kept outside the studio; nothing is added or dropped.
 */
export function groupContractStudio<T extends { href: string }>(cards: readonly T[]): { before: T[]; studio: T[]; after: T[] } {
  const rank = (t: T) => CONTRACT_STUDIO_HREFS.indexOf(t.href);
  const first = cards.findIndex((t) => rank(t) >= 0);
  if (first < 0) return { before: [...cards], studio: [], after: [] };
  return {
    before: cards.slice(0, first),
    studio: cards.filter((t) => rank(t) >= 0).sort((a, b) => rank(a) - rank(b)),
    after: cards.slice(first).filter((t) => rank(t) < 0),
  };
}

export const AI_TOOLS: AiToolCard[] = [
  GLOBAL_RESEARCH_CARD,
  SIMPLE_CONTRACT_CARD,
  // l28 (owner ٩): a row merged into another row's page has no card of its own.
  ...LAWYER_AI_TOOLS.filter((tool) => !tool.mergedInto).map((tool) => ({
    id: tool.permission,
    href: tool.href,
    titleAr: tool.titleAr,
    titleEn: tool.titleEn,
    iconKey: LAWYER_AI_ICON_MAP[tool.permission],
    // A «قريباً» tool (owner ١١٥) is not described as part of the credit
    // catalog: its page cannot answer yet.
    descAr: tool.permission === "ai:analyze"
      ? "لخّص ملف القضية واستخرج الوقائع والتناقضات والنواقص من أوراقك"
      : tool.comingSoon
      ? "غير متاحة حالياً — قيد الإعداد."
      : tool.betaStatus === "beta-free"
        ? "أداة قانونية رسمية في المرحلة التجريبية؛ تُفتح بعد أن تعتمد الإدارة سعرها بالنقاط."
        : "أداة قانونية رسمية تُدفع بالنقاط بسعرها المعلن.",
    descEn: tool.permission === "ai:analyze"
      ? "Summarize a case file and extract its facts, contradictions and gaps from your papers"
      : tool.comingSoon
      ? "Not available yet — in preparation."
      : tool.betaStatus === "beta-free"
        ? "Official beta tool; it opens once the admin approves its price in points."
        : "Official tool, paid in points at its listed price.",
    // The registry's charge (lawyerAiBadges.ts); no badge for a tool the
    // registry does not price.
    badgeAr: getLawyerAiBadge(tool, "ar") ?? undefined,
    badgeEn: getLawyerAiBadge(tool, "en") ?? undefined,
  })),
  CONTRACT_REVIEW_CARD,
  ...LEGACY_AI_TOOLS.filter((tool) => tool.id === "ai:tracker" || tool.id?.startsWith("ai:corp:")),
];

/**
 * The client-side card for /ai/analyze (owner ١١٥, fix round 2). The catalog
 * row "ai:analyze" is the LAWYER tool «إحاطة القضية وطلبات الموكل» (the case-brief job);
 * /ai/analyze/page.tsx renders it only for lawyer, firm and admin accounts and
 * gives everyone else SmartAnalyzer, whose results are gated. The hub uses the
 * same split, so a client is never offered the lawyer tool or its price.
 */
const CLIENT_ANALYZE_CARD: AiToolCard = LEGACY_AI_TOOLS.find((t) => t.id === "ai:analyze")!;

/** What the hub needs to know about the signed-in account (useUser()). */
export interface HubUser {
  userType: string | null | undefined;
  practiceKind?: string | null;
  country?: string | null;
  permissions: readonly string[];
  /** useUser().firmMembership: an active firm member is not the independent consultant. */
  firmMembership?: unknown;
}

/**
 * l26 (م/١٨): /ai/analyze/page.tsx draws the independent consultant the client
 * analyzer (isIndependentConsultantSession — a consultant who is an active
 * firm member keeps the studio), and so does the admin's «مستشار (م ١٨)»
 * preview, which AiHub.tsx hands the hub as practiceKind "consultant" (the
 * preview has no membership of its own). His hub card follows the page.
 */
function readsClientAnalyzer(user: HubUser): boolean {
  if (user.userType === "admin") return user.practiceKind === "consultant";
  return isIndependentConsultantSession(user.userType, user.practiceKind, !!user.firmMembership);
}

/** The cards this account's plan and type allow, before the dead-card step. */
export function allowedHubTools(user: HubUser): AiToolCard[] {
  // Same condition as src/app/ai/analyze/page.tsx (cannedOutputGate.test.ts).
  const seesLawyerAnalyzer = !readsClientAnalyzer(user) && (user.userType === "lawyer" || user.userType === "firm" || user.userType === "admin");
  const hubTools = seesLawyerAnalyzer
    ? AI_TOOLS
    : AI_TOOLS.map((t) => (t.id === "ai:analyze" ? CLIENT_ANALYZE_CARD : t));

  // Filter tools based on user permissions
  // If a tool has no ID required (null), it's public (like generic consult)
  // Otherwise, user must have the exact permission.
  return hubTools.filter((t) => {
    // Art. 18 (owner ١٧٣ / ٢١٩): a consultant may not plead or manage
    // hearings, so the court tools are not offered to him here either.
    if (user.practiceKind === "consultant" && isConsultantBlockedPath(t.href)) return false;
    // Owner ٤١٧ (8 Nov 2026): a lawyer tool is not offered to any other account,
    // whatever its plan's permissions say (src/lib/ai/lawyerOnlyTools.ts).
    if (isLawyerOnlyAiHref(t.href) && !canSeeLawyerTools(user.userType)) return false;
    // ── Access Control Logic ──
    if (t.href === "/ai/global") {
      if (user.userType === "admin") return true;
      if (user.country && user.country !== "SA") return true;
      if (user.country === "SA" && (user.userType === "lawyer" || user.userType === "firm")) return true;
      return false;
    }
    // /ai/consult is open to everyone again, non-Saudi individuals included
    // (owner Q172 default, 2026-10-04): /ai/global is coming-soon, not a substitute.
    // Owner ١٧ (l24): the address now redirects (src/proxy.ts) and the card is
    // dropped by withoutDeadHubCards below.
    if (t.href === "/ai/consult") return true;
    // …and its place is taken by the page it now opens (legacyConsultTarget):
    // a plan that offered «المستشار الذكي» offers «المستشار القانوني الذكي»,
    // so no account's hub is left with a gap where the dead card was (an
    // individual's plans list "ai:consult" but not "ai:quick-answer"). l28
    // (owner ٩): the card is the quick question and the assistant in one, so
    // either permission draws it.
    if (t.href === ADVISOR_HREF && ADVISOR_PERMISSIONS.some((p) => user.permissions.includes(p))) return true;
    // l28 (owner ٩): a card also opens for the permission of a row merged into
    // its page (ai:communicate → «الرأي الفصل»), so no plan loses a tool it had.
    if (t.id && mergedPermissionsOf(t.id).some((p) => user.permissions.includes(p))) return true;
    if (t.href === SIMPLE_CONTRACT_HREF) return SIMPLE_CONTRACT_AUDIENCE.has(user.userType ?? "");
    // l28 item D + fix round 1 (M6): the lawyer tools' audience here; hubCardsFor then keeps
    // it for ai:contracts (the /ai/contracts card's permission) or the negotiator's live rule.
    if (t.href === CONTRACT_REVIEW_HREF) return canSeeLawyerTools(user.userType);
    if (!t.id) return true;
    return user.permissions.includes(t.id as UserPermission);
  });
}

/** Owner ١٢٣: the simple contract drafter is «قيد التفعيل» until it runs for this account. */
export function withSimpleContractBadge(cards: AiToolCard[], simpleContractLive: boolean): AiToolCard[] {
  return cards.map((t) =>
    t.href === SIMPLE_CONTRACT_HREF && !simpleContractLive ? { ...t, badgeAr: "قيد التفعيل", badgeEn: "Activating soon" } : t,
  );
}

/** A card that opens a «قريباً» page, or whose badge or text says the tool is not there yet. */
export function isDeadHubCard(card: AiToolCard, userType: string | null | undefined): boolean {
  return isDeadRow({ href: card.href, badge: card.badgeAr ?? card.badge, label: card.titleAr, sub: card.descAr }, userType);
}

/**
 * Owner item ١٧ (1 Dec 2026): «أي شيء زي كدا يتشال». The hub a user is drawn
 * carries no card for a page that cannot work yet. l26 (owner, 4 Dec 2026): the
 * admin's all-tools view (useAdminToolsView().showAll) passes through here too.
 */
export function withoutDeadHubCards(cards: AiToolCard[], userType: string | null | undefined): AiToolCard[] {
  return cards.filter((card) => !isDeadHubCard(card, userType));
}

/** What AiHub.tsx knows besides the account. */
export interface HubView {
  /** useAdminToolsView().showAll: the admin's all-tools view — his order, no badge. */
  adminShowAll?: boolean;
  /** useLiveTools: tool-status says «مفاوض العقود» (contract-negotiator) runs for this account (l26; l28 M6: the review card). */
  negotiatorLive?: boolean;
}

/**
 * l28 fix round 1 (M4): the advisor card is the catalog's quick-answer row, so it
 * carries the quick question's price. It prints the price of the mode the
 * account lands on (advisorModeFor, assistant/_mode.ts): the lawyer, the firm
 * and, since M7, the admin land on the chat, so their card prints the chat's
 * price, from the same registry functions (getLawyerAiBadge on the merged
 * ai:assistant row); every other account keeps the quick price. The admin's
 * all-tools view shows no badge at all.
 */
const ASSISTANT_ROW = LAWYER_AI_TOOLS.find((tool) => tool.permission === "ai:assistant");
export function withAdvisorPrice(cards: AiToolCard[], userType: string | null | undefined): AiToolCard[] {
  if (!ASSISTANT_ROW || advisorModeFor(null, userType) !== "chat") return cards;
  const badgeAr = getLawyerAiBadge(ASSISTANT_ROW, "ar") ?? undefined;
  const badgeEn = getLawyerAiBadge(ASSISTANT_ROW, "en") ?? undefined;
  return cards.map((t) => (t.href === ADVISOR_HREF && t.id === "ai:quick-answer" ? { ...t, badgeAr, badgeEn } : t));
}

/**
 * The hub AiHub.tsx draws. Every account, the admin's all-tools view included
 * (l26, owner 4 Dec 2026 — l24 kept the dead cards for him), gets no card for a
 * page that cannot work yet; the all-tools view then takes his order with no
 * badge (adminAiTools.ts). The dead-card step runs before the badges go, since
 * a «قريباً» / «قيد التفعيل» badge is how some cards say they are not there yet.
 */
export function hubCardsFor(user: HubUser, simpleContractLive: boolean, view: HubView = {}): AiToolCard[] {
  const cards = withSimpleContractBadge(allowedHubTools(user), simpleContractLive).filter(
    (t) => t.href !== CONTRACT_REVIEW_HREF || user.permissions.includes("ai:contracts") || view.negotiatorLive === true,
  );
  // M4: the chat's price goes on after the dead-card step, which reads badges.
  if (!view.adminShowAll) return withAdvisorPrice(withoutDeadHubCards(cards, user.userType), user.userType);
  return adminAiOrder(withoutDeadHubCards(cards, "admin")).map((t) => ({ ...t, badge: undefined, badgeAr: undefined, badgeEn: undefined }));
}
