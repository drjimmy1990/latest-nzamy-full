/**
 * hubCards.ts — the /ai hub's cards and who is shown which (signed-in hub).
 *
 * Moved out of AiHub.tsx (batch l24, owner item ١٧ of 1 Dec 2026) so node --test
 * can build each account's hub: the data and the rules are unchanged; the icon
 * is a key AiHub.tsx maps to its Phosphor component. What is new is the last
 * step, withoutDeadHubCards: a card whose page is still «قريباً» (or whose badge
 * or text says «قريباً» / «قيد التفعيل» / «غير متاح») is not drawn for any
 * account but the admin's own all-tools view (navigation.deadRoutes.ts).
 *
 * Pure: relative `.ts` imports (type-only `@/` imports are erased).
 */
import type { UserPermission } from "@/hooks/useUser";
import { LAWYER_AI_TOOLS, type LawyerAiTool } from "../../../constants/lawyerAiCatalog.ts";
import { getLawyerAiBadge } from "../../../constants/lawyerAiBadges.ts";
import { isDeadRow } from "../../../constants/navigation.deadRoutes.ts";
import { isConsultantBlockedPath } from "../../../lib/auth/practiceKind.ts";
import { canSeeLawyerTools, isLawyerOnlyAiHref } from "../../../lib/ai/lawyerOnlyTools.ts";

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
  | "Globe";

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
  { id: "ai:quick-answer", href: "/ai/quick-answer", titleAr: "المجيب القانوني السريع", titleEn: "Quick Legal Responder", iconKey: "ChatCircleDots", descAr: "سؤال محدد ← إجابة فورية مستندة للنظام السعودي", descEn: "One question → instant answer grounded in Saudi law", badge: "جديد" },
  { id: "ai:memo-studio", href: "/ai/wargaming", titleAr: "المحاكي الشامل للقضايا", titleEn: "Litigation Studio", iconKey: "Gavel", descAr: "دمج الذكاء الاصطناعي (قوة الموقف، الخصوم، الجلسات، والمذكرات)", descEn: "Integrated AI for position strength, opponents, hearings & memos", badge: "مُدمَج" },
  { id: "ai:consult", href: "/ai/consult", titleAr: "المستشار الذكي", titleEn: "AI Advisor", iconKey: "ChatCircleDots", descAr: "غير متاحة حالياً — قيد الإعداد.", descEn: "Not available yet — in preparation.", badgeAr: "قريباً", badgeEn: "Soon" },
  // Wave 1 task 6: the client analyzer ends at the beta gate's "not
  // available" card (betaGatedRoutes.ts), so its card promises nothing live.
  { id: "ai:analyze", href: "/ai/analyze", titleAr: "فاحص المستندات والقضايا", titleEn: "Case & Doc Analyzer", iconKey: "MagnifyingGlass", descAr: "غير متاحة حالياً — قيد الإعداد.", descEn: "Not available yet — in preparation.", badgeAr: "قريباً", badgeEn: "Soon" },
  { id: "ai:legal-opinion", href: "/ai/legal-opinion", titleAr: "الرأي الفصل", titleEn: "Al-Ra'y Al-Fasl", iconKey: "Brain", descAr: "رأي · دراسة · بحث قانوني · عناية واجبة — متعدد الوكلاء", descEn: "Opinion · Study · Research · Due Diligence — Multi-Agent", badge: "PRO", badgeAr: "احترافية" },
  { id: "ai:brief-check", href: "/ai/brief-check", titleAr: "مراجعة وتدقيق مذكرة", titleEn: "Brief Review", iconKey: "FileMagnifyingGlass", descAr: "ارفع مذكرتك ويراجعها فريق نظامي: تقرير بالثغرات أو تنقيح كامل", descEn: "Upload your brief for review by the Nezamy team: a gaps report or a full revision" },
  { id: "ai:procedures", href: "/ai/procedures", titleAr: "المرشد القضائي", titleEn: "Court Guide", iconKey: "UserCheck", descAr: "توجيهك للإجراءات الصحيحة أمام المحاكم", descEn: "Guide to court procedures" },
  { id: "ai:communicate", href: "/ai/communicate", titleAr: "المتحدث الذكي", titleEn: "Smart Communicator", iconKey: "Envelope", descAr: "AI يكتب رسائلك وإيميلاتك بالأسلوب المناسب", descEn: "AI writes your messages and emails in the right tone" },
  { id: "ai:assistant", href: "/ai/assistant", titleAr: "المساعد المتقدم", titleEn: "Advanced Assistant", iconKey: "Robot", descAr: "مساعد قانوني شخصي دائم عبر محادثة ذكية مطولة", descEn: "Persistent personal legal assistant through smart chat" },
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
 * businesses only (SIMPLE_CONTRACT_ROLES; never the lawyer or the firm). It
 * ships off: the hub marks it «قيد التفعيل» until tool-status says it runs
 * (useLiveTools), and its page says the same. Owner ١٧ (l24): a card marked
 * «قيد التفعيل» is no longer drawn — it appears once the tool runs.
 */
export const SIMPLE_CONTRACT_HREF = "/ai/simple-contract";
const SIMPLE_CONTRACT_AUDIENCE: ReadonlySet<string> = new Set(["individual", "corporate", "admin"]);
const SIMPLE_CONTRACT_CARD: AiToolCard = {
  id: null,
  href: SIMPLE_CONTRACT_HREF,
  titleAr: "صائغ العقود المبسّط",
  titleEn: "Simple Contract Drafter",
  iconKey: "PencilSimple",
  descAr: "اختر نوع العقد واكتب بياناته، فتصلك مسوّدة عقد مبسّطة استرشادية بلغة واضحة.",
  descEn: "Pick the contract type and fill in its details to get a simple, guidance-only draft.",
};

export const AI_TOOLS: AiToolCard[] = [
  GLOBAL_RESEARCH_CARD,
  SIMPLE_CONTRACT_CARD,
  ...LAWYER_AI_TOOLS.map((tool) => ({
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
  ...LEGACY_AI_TOOLS.filter((tool) => tool.id === "ai:tracker" || tool.id?.startsWith("ai:corp:")),
];

/**
 * The client-side card for /ai/analyze (owner ١١٥, fix round 2). The catalog
 * row "ai:analyze" is the LAWYER tool «عصارة المرفقات» (the case-brief job);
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
}

/** The cards this account's plan and type allow, before the dead-card step. */
export function allowedHubTools(user: HubUser): AiToolCard[] {
  // Same condition as src/app/ai/analyze/page.tsx (cannedOutputGate.test.ts).
  const seesLawyerAnalyzer = user.userType === "lawyer" || user.userType === "firm" || user.userType === "admin";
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
    // …and its place is taken by the tool it now opens (legacyConsultTarget):
    // a plan that offered «المستشار الذكي» offers the quick legal question,
    // so no account's hub is left with a gap where the dead card was (an
    // individual's plans list "ai:consult" but not "ai:quick-answer").
    if (t.href === "/ai/quick-answer" && user.permissions.includes("ai:consult")) return true;
    if (t.href === SIMPLE_CONTRACT_HREF) return SIMPLE_CONTRACT_AUDIENCE.has(user.userType ?? "");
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
 * carries no card for a page that cannot work yet. The admin's all-tools view
 * (useAdminToolsView().showAll) does not pass through here.
 */
export function withoutDeadHubCards(cards: AiToolCard[], userType: string | null | undefined): AiToolCard[] {
  return cards.filter((card) => !isDeadHubCard(card, userType));
}

/** The hub a non-admin account is drawn (the admin's all-tools view aside). */
export function hubCardsFor(user: HubUser, simpleContractLive: boolean): AiToolCard[] {
  return withoutDeadHubCards(withSimpleContractBadge(allowedHubTools(user), simpleContractLive), user.userType);
}
