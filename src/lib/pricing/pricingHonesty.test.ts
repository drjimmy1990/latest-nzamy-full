/**
 * pricingHonesty.test.ts — copy guards for the pricing and checkout surfaces.
 *
 * Owner decisions this file holds the code to:
 *   - Q164 (2026-10-03): no popularity or superlative badges — no data backs
 *     «الأكثر طلباً», «الأكثر اعتماداً», «الأكثر قيمة», "Best Value" …
 *   - no discount the prices do not produce (struck-through "was" prices that
 *     were never charged, «خصم ٥٠٪», «-15%», «وفر ٥٥٪», «وفّر ١٦٪»).
 *   - Q3/Q28 and ١٨٠ (2026-10-16): payments happen outside the platform, there
 *     is no Escrow and no 8% / 15% commission, and a digital subscription is
 *     refundable within 14 days while no more than 5% of its points are used
 *     and no paid memo was exported.
 * Plus: a working checkout path, Arabic plan names on the Arabic page, and
 * no price for an AI tool whose page is «قريباً».
 *
 * Source text is read with readFileSync (the pattern pricingApprovals.test.ts
 * uses): the pricing constants import phosphor icons and React at runtime, and
 * the pages are .tsx, so neither can be loaded by `node --test`. Comments are
 * stripped first, because the comments that explain each removal quote the
 * removed wording.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { LAWYER_AI_TOOLS } from "../../constants/lawyerAiCatalog.ts";
import { TOOL_POINT_LABELS, getLawyerAiBadge } from "../../constants/lawyerAiBadges.ts";
import type { AudienceTab } from "../../constants/pricing/pricing.types.ts";
import { PAYABLE_ITEMS } from "../payments/catalog.ts";
import { VAT_NOTICE, vatNoticeFor } from "./vatNotice.ts";
import { USER_TYPE_TO_AUDIENCE } from "./audienceForUserType.ts";
import { isArticle18Restricted } from "./plans.ts";

function src(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
}

/** Source with block comments, JSX comments and line comments removed. */
function code(path: string): string {
  return src(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // A line comment, but not the `//` inside "https://…".
    .replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
}

const PRICING_SURFACES = [
  "constants/pricing/pricing.common.ts",
  "constants/pricing/pricing.companies.comparison.ts",
  "constants/pricing/pricing.companies.legaldept.ts",
  "constants/pricing/pricing.companies.ts",
  "constants/pricing/pricing.firms.ts",
  "constants/pricing/pricing.government.ts",
  "constants/pricing/pricing.individuals.ts",
  "constants/pricing/pricing.lawyers.ts",
  "constants/pricing/pricing.library.ts",
  "constants/pricing/pricing.micro.ts",
  "constants/pricing/pricing.ngo.ts",
  "constants/pricing/pricing.providers.ts",
  "lib/pricing/plans.ts",
  "lib/pricing/vatNotice.ts",
  "components/pricing/PricingCards.tsx",
  "components/pricing/PricingHero.tsx",
  // P3 Task 8: the lawyer founder card and the module that holds its copy.
  "components/pricing/FounderPlanCard.tsx",
  "lib/pricing/founderCard.ts",
  // P3 Task 9: «عضويتي المؤسسة» on the lawyer dashboard and its copy.
  "app/dashboard/lawyer/_components/FounderMembershipCard.tsx",
  "app/dashboard/lawyer/_components/founderMembershipCardView.ts",
  "app/laws/components/PaywallModal.tsx",
  "app/laws/subscribe/page.tsx",
  "app/pro/page.tsx",
  "app/services/consultations/page.tsx",
  "app/services/contracts/page.tsx",
  "app/services/arbitration/page.tsx",
];

const SUPERLATIVE_BADGES: RegExp[] = [
  /الأكثر\s*(طلب|اعتماد|قيمة|مبيع|شعبية|استخدام|شيوع|إنجاز)/,
  /الأوفر/,
  /الأفضل/,
  /most popular/i,
  /best value/i,
  /best choice/i,
];

test("Q164: no popularity or superlative badge is rendered on a pricing surface", () => {
  for (const path of PRICING_SURFACES) {
    const text = code(path);
    for (const pattern of SUPERLATIVE_BADGES) {
      assert.doesNotMatch(text, pattern, `${path} still carries ${pattern}`);
    }
  }
});

test("no invented discount: the 50% launch claim and the made-up «was» prices are gone", () => {
  for (const path of PRICING_SURFACES) {
    const text = code(path);
    assert.doesNotMatch(text, /خصم\s*٥٠٪|50%\s*launch/i, `${path}: «خصم ٥٠٪» launch claim`);
  }
  // The library and firm-library plans had struck-through prices nobody charged.
  assert.doesNotMatch(code("constants/pricing/pricing.library.ts"), /priceOriginal/);
  // /laws/subscribe struck through ٦٠٠ / ٢,٤٠٠ ﷼ above the real price.
  const subscribe = code("app/laws/subscribe/page.tsx");
  assert.doesNotMatch(subscribe, /line-through/);
  assert.doesNotMatch(subscribe, /٦٠٠ (?:﷼|ر\.س)|٢,٤٠٠ (?:﷼|ر\.س)|SAR 600|SAR 2,400/);
  // …and a «وفّر ١٦٪» toggle over plans whose price never changes with it.
  assert.doesNotMatch(subscribe, /وفّر|وفر|Save \d/);
});

test("Q131: prices are written «ر.س» — no «﷼» symbol, no «ريال» unit and no «ر.س.» on a price surface", () => {
  for (const path of PRICING_SURFACES) {
    const text = code(path);
    assert.doesNotMatch(text, /﷼/, `${path}: «﷼» instead of «ر.س»`);
    assert.doesNotMatch(text, /ريال/, `${path}: «ريال» instead of «ر.س»`);
    assert.doesNotMatch(text, /ر\.س\./, `${path}: «ر.س.» instead of «ر.س»`);
  }
  // Price surfaces outside the pricing pages that used to print «﷼».
  for (const path of [
    "components/LegalLibraryBanner.tsx",
    "components/EscalationFlow.tsx",
    "app/services/business/company-formation/page.tsx",
    "app/services/business/trademark/page.tsx",
    "app/dashboard/lawyer/finance/page.tsx",
    "app/dashboard/admin/subscriptions/page.tsx",
  ]) {
    assert.doesNotMatch(code(path), /﷼/, `${path}: «﷼» instead of «ر.س»`);
  }
});

test("no percentage saving that the prices do not produce", () => {
  // Annual = 10 × monthly on every toggled plan: two months (≈17%), not 15%.
  assert.doesNotMatch(code("components/pricing/PricingHero.tsx"), /-15%|١٥٪-/);
  // «وفر ٥٥٪»: no combination of the listed plans gives 55%.
  const individuals = code("constants/pricing/pricing.individuals.ts");
  assert.doesNotMatch(individuals, /٥٥٪|55%/);
});

test("no insurance boilerplate and no instant-activation promise on individuals plans", () => {
  const individuals = code("constants/pricing/pricing.individuals.ts");
  assert.doesNotMatch(individuals, /فحص طبي|medical/i);
  // Every subscription request is reviewed before activation.
  assert.doesNotMatch(individuals, /قبول فوري|Instant activation/);
});

test("no amount mixes Arabic-Indic and Latin digits (the «٥,٩٨8» typo)", () => {
  for (const path of PRICING_SURFACES) {
    assert.doesNotMatch(code(path), /[٠-٩][,٬]?[0-9]|[0-9][,٬]?[٠-٩]/, `${path}: mixed-digit amount`);
  }
});

test("Q3/Q28: no Escrow promise on plans, provider pricing or the firm wallet", () => {
  const escrow = /escrow|الضمان المالي|حساب الأمانات|محفظة الضمان/i;
  for (const path of [
    ...PRICING_SURFACES,
    "app/dashboard/provider/profile/page.tsx",
    "app/dashboard/firm/wallet/page.tsx",
    "app/refund-policy/page.tsx",
  ]) {
    assert.doesNotMatch(code(path), escrow, `${path} still promises Escrow`);
  }
});

test("Q3/Q28: no page says the platform holds fees and releases them on delivery", () => {
  // Escrow by function, without the word: «لا تُصرف إلا بعد الإنجاز»,
  // «تُسدَّد عبر المنصة», "released to the lawyer", «ضمان مالي كامل».
  const holding = /تُصرف|صرف الأتعاب عبر المنصة|تُسدَّد الأتعاب عبر|عبر قنوات الدفع المعتمدة|ضمان مالي كامل|released|paid through the platform|financial guarantee/i;
  for (const path of [
    "app/services/individuals/page.tsx",
    // Its cards and FAQ render on /services/individuals (N7, 2026-10-16).
    "constants/servicesData.ts",
    "app/services/business/page.tsx",
    "app/services/legal-representation/page.tsx",
    "app/pro/page.tsx",
    // Owner answer ١٨٠: sections ٢ and ٤ used to collect, hold and pay out fees.
    "app/refund-policy/page.tsx",
  ]) {
    assert.doesNotMatch(code(path), holding, `${path} still describes the platform holding fees`);
  }
});

test("١٨٠ → ٢٦٣: the refund policy's professional-fees clause (his subscription clause gave way to ٦٤, l8)", () => {
  const refund = code("app/refund-policy/page.tsx");
  // Owner 18 Nov (٦٤ + message 1.2): subscriptions follow the founder's no-AI
  // rule and the 5 % belongs to top-ups only — refundPolicy.test.ts pins the new lines.
  assert.ok(!refund.includes("بشرط عدم استهلاك أكثر من ٥٪ من رصيد وحدات الاستخدام"), "the 5 % subscription clause is gone");
  assert.ok(refund.includes("SUBSCRIPTION_REFUND_LINE_AR") && refund.includes("TOPUP_REFUND_LINE_AR"));
  // Owner ٢٦٣ (decisions file of 29 Nov, batch l20, over seo4): the platform
  // or its joined licensed lawyers give the service, the fees go through the
  // platform (٢٥٤ + ٢٣٤), the SAMA-licensed gateway stays; the 24-hour
  // cancellation rule is word for word. Negative control: on ba7869f6 the
  // first assertion fails.
  assert.ok(
    refund.includes(
      "`**أتعاب الاستشارات والخدمات المهنية**: ${CONSULTATION_PROVISION_AR} ${FEES_VIA_PLATFORM_AR} ${SAMA_GATEWAY_AR} وتخضع لسياسة الإلغاء الكامل قبل ٢٤ ساعة من موعد الجلسة الاستشارية.`",
    ),
    "the professional-fees clause is missing from /refund-policy",
  );
  assert.ok(!refund.includes("علاقة تعاقدية مباشرة بين العميل ومكتب المحاماة المستقل المرخص عبر بوابة"), "the old one-party sentence is gone");
  assert.ok(!refund.includes("no more than 5% of the usage units (points) has been consumed"), "the English 5 % subscription clause is gone");
});

test("١٨٠: no platform commission on the refund page or the pricing price list", () => {
  const commission = /عمولة المنصة|٥٪–١٥٪|٨٪ عمولة|رسوم منصة|عمولة منصة|platform fee|platform's commission|8% commission|15% fee/i;
  for (const path of ["app/refund-policy/page.tsx", "constants/pricing/pricing.common.ts"]) {
    assert.doesNotMatch(code(path), commission, `${path} still states a platform commission`);
  }
});

test("checkout: the pay-per-piece CTA points at a client page that exists", () => {
  const individuals = code("constants/pricing/pricing.individuals.ts");
  assert.doesNotMatch(individuals, /\/dashboard\/client\/draft/);
  assert.equal((individuals.match(/ctaHref: "\/dashboard\/client\/services"/g) ?? []).length, 2);
  assert.ok(existsSync(new URL("../../app/dashboard/client/services/page.tsx", import.meta.url)));
});

test("checkout: /pricing asks for a plan by id, not by its display name", () => {
  const cards = code("components/pricing/PricingCards.tsx");
  assert.doesNotMatch(cards, /requested_ref:\s*plan\.name/);
  // l16 (A-59): an attached discount code may ride along (manualRequest.readRequestCoupon);
  // release 30 review L2 (18 Dec 2026): the kind comes from pausedRequestKind (a library pass is a library request)
  assert.match(cards, /requestEntitlement\(\{ \.\.\.planEntitlementRequest\(plan, \{ libraryMode: ask === "library" \}\),/);
});

test("checkout: client signup keeps ?plan= and no longer offers the retired shield/group plans", () => {
  const page = code("app/register/client/page.tsx");
  assert.match(page, /params\.get\("plan"\)/);
  assert.match(page, /requestedPlan=\{/);
  const steps = code("app/register/client/components/Steps.tsx");
  assert.doesNotMatch(steps, /عرض التأسيس|Founder 296|٧٥٠ ر\.س/);
  // The request card is shared with the onboarding wizard (P1 item 4).
  assert.match(steps, /import PlanRequestCard from "@\/components\/pricing\/PlanRequestCard";/);
  // l18 LIVE-04: with the cycle chosen on /pricing.
  assert.match(steps, /<PlanRequestCard plan=\{requestedPlan\} canRequestNow=\{canRequestNow\} billing=\{billing\} \/>/);
  const card = code("components/pricing/PlanRequestCard.tsx");
  assert.match(card, /requestEntitlement\(planEntitlementRequest\(plan\)\)/);
});

/** The `ar` and `en` plan lists of every `export const plans…` object in a file. */
function planLists(path: string): { name: string; ar: string; en: string }[] {
  const text = code(path);
  const out: { name: string; ar: string; en: string }[] = [];
  for (const chunk of text.split(/export const /).slice(1)) {
    const name = chunk.slice(0, chunk.search(/[\s:=]/));
    if (!name.startsWith("plans")) continue;
    const arAt = chunk.indexOf("ar: [");
    const enAt = chunk.indexOf("\n  en: [");
    if (arAt < 0 || enAt < 0) continue;
    out.push({ name, ar: chunk.slice(arAt, enAt), en: chunk.slice(enAt) });
  }
  return out;
}

const PLAN_FILES = PRICING_SURFACES.filter((p) => p.startsWith("constants/pricing/pricing."));

test("Arabic plan lists show Arabic plan names (no «Firm Basic», no «/ Enterprise»)", () => {
  let lists = 0;
  for (const path of PLAN_FILES) {
    for (const list of planLists(path)) {
      lists++;
      for (const m of list.ar.matchAll(/\bname: "([^"]*)"/g)) {
        // "AI" alone is accepted (the owner's «الباقة الذكية (AI الذاتي)»).
        assert.doesNotMatch(m[1], /[A-Za-z]{3,}/, `${path} ${list.name}.ar: «${m[1]}»`);
      }
    }
  }
  assert.ok(lists >= 10, `expected the pricing plan lists, found ${lists}`);
  const firms = code("constants/pricing/pricing.firms.ts").split("\n  en: [")[0];
  assert.doesNotMatch(firms, /Beta-ready|Backend-ready|اختيار (Growth|Scale)|target: "Enterprise"/);
});

test("no plan id repeats inside one list (React key), and each language keeps its own cards", () => {
  for (const path of PLAN_FILES) {
    for (const list of planLists(path)) {
      for (const [lang, seg] of [["ar", list.ar], ["en", list.en]] as const) {
        const ids = [...seg.matchAll(/\bid: "([^"]*)"/g)].map((m) => m[1]);
        assert.equal(new Set(ids).size, ids.length, `${path} ${list.name}.${lang}: duplicate id in ${ids.join(", ")}`);
      }
    }
  }
  const providers = planLists("constants/pricing/pricing.providers.ts")[0];
  assert.doesNotMatch(providers.ar, /Independent Consultant/);
  assert.match(providers.en, /Independent Consultant/);
});

test("a coming-soon AI tool is neither priced on the hub nor sold on /pricing", () => {
  const soon = LAWYER_AI_TOOLS.filter((t) => t.comingSoon);
  assert.ok(soon.some((t) => t.permission === "ai:direction-support"), "direction-support is a «قريباً» page");
  const soonIds = new Set<string>(soon.map((t) => t.permission));
  const lawyerTables = code("constants/pricing/pricing.lawyers.ts");

  // By id, not by name (owner ١١٥ fix round): a row is tied to its tools by
  // `tools: [...]`, and a row's wording need not start with a tool's title —
  // «التفريغ الصوتي الذكي وأوامر السكرتير» sold two «قريباً» tools and passed
  // the old title-prefix check. Every `tools` list anywhere in the file counts.
  const lists = [...lawyerTables.matchAll(/tools: \[([^\]]*)\]/g)];
  assert.ok(lists.length >= 5, `found only ${lists.length} tools lists — the parser broke`);
  for (const [, list] of lists) {
    for (const [, id] of list.matchAll(/"([^"]+)"/g)) {
      assert.ok(!soonIds.has(id), `${id} is «قريباً» but a pricing.lawyers.ts row still prices it`);
    }
  }

  for (const tool of soon) {
    assert.equal(getLawyerAiBadge(tool, "ar"), "قريباً");
    assert.equal(getLawyerAiBadge(tool, "en"), "Coming soon");
    // No second price source on the hub side either.
    assert.ok(!(tool.permission in TOOL_POINT_LABELS), `${tool.permission} still has a hub point label`);
  }

  // And no row, plan-card line or feature bullet that opens with its name, in
  // ANY pricing file (fix round 2): the lawyer card listed «عصارة المرفقات
  // وتلخيص ملف القضية: ٨ نقاط» with no tools id, and the provider-elite card
  // in pricing.providers.ts sold «السكرتير الذكي + تنبيهات».
  const pricingDir = new URL("../../constants/pricing/", import.meta.url);
  const pricingFiles = readdirSync(pricingDir).filter((f) => f.endsWith(".ts"));
  assert.ok(pricingFiles.length >= 10, `found only ${pricingFiles.length} pricing files — the listing broke`);
  for (const file of pricingFiles) {
    const body = code(`constants/pricing/${file}`);
    for (const tool of soon) {
      for (const title of [tool.titleAr, tool.titleEn]) {
        assert.ok(!body.includes(`"${title}`), `«${title}» is «قريباً» but constants/pricing/${file} still sells it`);
      }
    }
  }
});

test("the comment stripper keeps string content that merely contains '//'", () => {
  // Guard for the helper above: the URL must survive, the trailing comment
  // must not, so a badge hidden after a URL on one line would still be seen.
  const sample = 'const a = "https://x.test/p"; // «الأكثر طلباً»\nconst b = "الأوفر";';
  const stripped = sample
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
  assert.match(stripped, /https:\/\/x\.test\/p/);
  assert.doesNotMatch(stripped, /الأكثر طلباً/);
  assert.match(stripped, /الأوفر/);
});

// ── N7 (fix plan 2026-10-16): claims nothing on the platform backs ───────────

test("N7: no library size literal — the subscribe page shows the live count", () => {
  const size = /5,000\+|\+٥٬٠٠٠|٥٬٠٠٠\+/;
  for (const path of PRICING_SURFACES) assert.doesNotMatch(code(path), size, `${path}: library size literal`);
  const subscribe = code("app/laws/subscribe/page.tsx");
  assert.match(subscribe, /useLibraryStats\(\)/);
  assert.match(subscribe, /formatLibraryCount\(library\.stats\[key\],/);
  assert.match(subscribe, /LIBRARY_STAT_KEYS\.map\(/);
  assert.match(subscribe, /statTiles\.map\(/);
});

test("N7: /services/individuals promises no ministry accreditation and no response time", () => {
  for (const path of ["app/services/individuals/page.tsx", "constants/servicesData.ts"]) {
    const c = code(path);
    assert.doesNotMatch(c, /معتمدون من وزارة العدل|Ministry of Justice certified/, `${path}: MoJ accreditation`);
    assert.doesNotMatch(c, /١٥ دقيقة|15 minutes|بدون انتظار|no wait/i, `${path}: response-time promise`);
  }
});

test("N7: the government dashboard shows no invented KPIs or activity", () => {
  const gov = code("app/dashboard/government/page.tsx");
  assert.doesNotMatch(gov, /KPI_BY_ROLE|RECENT_ACTIONS|آخر النشاطات|بياناتك التشغيلية/);
  assert.doesNotMatch(gov, /معدل الإنجاز|أعلى من المعدل الوطني/);
});

test("N7: the admin overview reads nothing it invents, and every shortcut opens a real page", () => {
  const admin = code("app/dashboard/admin/page.tsx");
  assert.doesNotMatch(admin, /MRR_DATA|USERS_TABLE|PLAN_DIST|AI_TOOLS|ALERTS|MRRChart|981000/);
  assert.doesNotMatch(admin, /تصدير|<Download/, "no export button wired to nothing");
  const hrefs = [...admin.matchAll(/href: "(\/dashboard\/admin[^"]*)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 6, "the shortcuts are listed");
  for (const href of hrefs) {
    assert.ok(existsSync(new URL(`../../app${href}/page.tsx`, import.meta.url)), `${href} has no page`);
  }
});

test("N7: the firm wallet is an honest coming-soon page, not mock transactions", () => {
  const wallet = code("app/dashboard/firm/wallet/page.tsx");
  assert.match(wallet, /<DashboardComingSoon title="محفظة المكتب"/);
  assert.doesNotMatch(wallet, /MOCK_TRANSACTIONS|TRX-\d+/);
});

// ── P1 item 2 (fix plan 2026-10-16): the claims seen next to N7's ────────────

/** Every surface the P1 claims pass touched, plus the pricing surfaces above. */
const CLAIM_SURFACES = [
  ...PRICING_SURFACES,
  "app/login/page.tsx",
  "constants/servicesData.ts",
  "constants/clientServiceCatalog.ts",
  "components/pricing/PricingCTA.tsx",
  "app/services/individuals/page.tsx",
  "app/services/business/page.tsx",
  "app/services/notary/page.tsx",
  "app/services/tracking/page.tsx",
  "app/services/lawyers/page.tsx",
  "app/services/corporate/seconded-counsel/page.tsx",
  "app/settings/components/tabs/HelpTab.tsx",
  "components/floating/wa-steps/StepSuccessAndService.tsx",
  "app/dashboard/client/consultation/new/page.tsx",
  "app/invite/[code]/page.tsx",
  "app/join/page.tsx",
  "app/faq/page.tsx",
  "app/faq/FaqView.tsx",
  "app/faq/faqData.ts",
  "components/legal-opinion/ContextConsult.tsx",
  "components/legal-opinion/ContextStudy.tsx",
];

const UNSUPPORTED_CLAIMS: [RegExp, string][] = [
  // Support keeps the hours on /contact; no AI tool has an uptime commitment.
  [/٢٤\/٧|24\/7|على مدار الساعة|around the clock/i, "round-the-clock availability"],
  // Nothing watches for new legislation: the library is loaded by hand.
  [/تحديثات (يومية|فورية)|تحديثات تشريعية لحظية|لحظة الصدور|فور (صدور|الصدور)|تتبع التحديثات فوراً|daily updates|updated in real-time|instant (legislative|amendment) alerts/i, "real-time / daily legislative updates"],
  [/واتساب أولوية|أولوية عبر واتساب|priority whatsapp/i, "priority WhatsApp support"],
  // l20 fixer (review F9): the provider plans' perks no code delivers (no provider plan is sold)
  [/واتساب VIP|VIP WhatsApp|دعم واتساب بأولوية|priority whatsapp support/i, "VIP / priority WhatsApp support"],
  [/شارة «محترف»|badge "محترف"|"Professional" badge|Professional badge/i, "a plan badge on the profile"],
  [/إحصائيات أداء|Basic analytics/i, "provider performance analytics"],
  [/استخدامات?\/أسبوع|استخداماً\/أسبوع|uses\/week|AI مفتوح لدورك|Unlimited AI for your role/i, "a weekly / unlimited AI allowance"],
  // Points replaced the 2,500 SAR/year AI add-on (gap analysis 2026-10-16 §2).
  [/إضافة باحث|مساعد باحث الذكاء|AI (Legal )?Researcher Add-on|AI Add-on/i, "the withdrawn AI add-on"],
  [/معتمدون رسمياً|معتمدون لدى الجهات الرسمية|officially certified|accredited with official/i, "official accreditation"],
  [/ضمان استرداد|money-back guarantee|refund guarantee/i, "a refund guarantee beyond the 14-day rule"],
  [/متابعة لحظية|تحديث القضية لحظياً|real-time (case|transaction) tracking|إشعارا?ت? فوري|instant (completion )?notification/i, "real-time tracking / instant notification"],
  [/٢٧ قسم|27 قسم/, "a «27 sections» count with no source"],
];

test("P1 item 2: no surface makes a claim the product cannot support", () => {
  for (const path of CLAIM_SURFACES) {
    // Batch l20 (owner ٢٦٨): a line marked «(قيد التفعيل)» / "(coming soon)"
    // is not sold as live — the elite plan's market alerts are shown that way.
    const c = code(path).replace(/"[^"\n]*\((?:قيد التفعيل|coming soon)\)"/g, '""');
    for (const [re, what] of UNSUPPORTED_CLAIMS) assert.doesNotMatch(c, re, `${path}: ${what}`);
  }
});

test("٢١٧: the sales team's internal seat range (200–250 SAR) is on no public page", () => {
  // Owner answer ٢١٧: extra seats are «تواصل مع المبيعات»; the range is a
  // negotiating guide for the CRM, not a public price.
  const range = /٢٠٠\s*[–-]\s*٢٥٠|200\s*[–-]\s*250/;
  let files = 0;
  for (const dir of ["app", "components", "constants"]) {
    const root = new URL(`../../${dir}/`, import.meta.url);
    for (const entry of readdirSync(root, { recursive: true }) as string[]) {
      if (!/\.tsx?$/.test(entry) || /\.test\.tsx?$/.test(entry)) continue;
      files++;
      assert.doesNotMatch(src(`${dir}/${entry.replace(/\\/g, "/")}`), range, `${dir}/${entry}`);
    }
  }
  assert.ok(files > 100, `scanned ${files} files`);
});

test("P1 item 2: /login shows live library counts, not «٢٤/٧» or «١٠٠٪ آمن»", () => {
  const login = code("app/login/page.tsx");
  // ("100%" alone is legitimate here: an SVG <rect width="100%">.)
  assert.doesNotMatch(login, /١٠٠٪|stat2Value|stat3Value|"Secure"/);
  assert.match(login, /STAT_KEYS\.map\(/);
  assert.match(login, /formatLibraryCount\(library\.stats\[key\],/);
});

test("P1 item 2: /services/individuals counts its own service cards", () => {
  const page = code("app/services/individuals/page.tsx");
  assert.doesNotMatch(page, /٦ خدمات|6 comprehensive|6 Comprehensive/);
  assert.match(page, /serviceList\.length\.toLocaleString\(/);
});

test("P1 item 2 + l8 (٦٤): the CTA's refund line states the refund page's conditions — no AI for subscriptions, 5 % for top-ups only", () => {
  const cta = code("components/pricing/PricingCTA.tsx");
  // l9 (register 16): plus the 5-full-text rule of the library-including plans
  assert.match(cta, /استرداد الاشتراك خلال ١٤ يوماً ما لم تُستخدم أي ميزة ذكاء اصطناعي ولم يُقرأ أكثر من ٥ ملفات نصاً كاملاً في المكتبة، وشحن النقاط ما لم يُستخدم أكثر من ٥٪ منه/);
  assert.doesNotMatch(cta, /ما لم يُستهلك أكثر من ٥٪ من النقاط/);
});

// ── Task 1.6 (owner ٢٠١–٢٠٣): an invite code opens the library, nothing else ──
// Since 2026-10-18 a library invitation code grants the legal library (a
// library grant, no plan tier, no AI search), so its copy may promise neither
// Pro nor «البحث الذكي». Since owner q378 (20261103_11) a code carries its own
// days (30 when it has none), so the copy may not promise a flat 30 days.

test("T1.6: the invite-code copy promises the library for the code's days (30 by default), not Pro or smart search", () => {
  const banner = code("components/InvitationBanner.tsx");
  assert.doesNotMatch(banner, /البحث الذكي/, "banner: smart search");
  assert.doesNotMatch(banner, /\bPro\b/, "banner: Pro");
  assert.match(banner, /فعّله لتفتح نصوص المكتبة القانونية كاملة للمدة التي يمنحها الكود \(٣٠ يوماً ما لم يُحدَّد غير ذلك\)\./);
  assert.doesNotMatch(banner, /لمدة ٣٠ يوماً/, "banner: a flat 30 days (a code may carry its own length, q378)");

  const subscribe = code("app/laws/subscribe/page.tsx");
  const faqs = subscribe.match(/faqs: \[[\s\S]*?\n {4}\],/g) ?? [];
  assert.equal(faqs.length, 2, "the Arabic FAQ and its English twin");
  for (const faq of faqs) {
    assert.doesNotMatch(faq, /باقة Pro/, "FAQ: «باقة Pro»");
    assert.doesNotMatch(faq, /Pro tier/i, "FAQ: Pro tier");
  }
  // Owner ٩٣ (l12): invitation codes are stopped, so the FAQ no longer offers one.
  for (const faq of faqs) assert.doesNotMatch(faq, /كود دعوة|invitation code/i, "FAQ: an invitation code");
  assert.doesNotMatch(subscribe, /كود دعوة، فإنه يفتح المكتبة القانونية كاملة لمدة ٣٠ يوماً/, "FAQ: a flat 30 days (q378)");
});

test("P1 item 1: the admin AI-usage pages show real runs or say they are coming", () => {
  // AI wave 0 (20261027_10): the main page now reads real rows from ai_runs.
  const main = code("app/dashboard/admin/ai-usage/page.tsx");
  assert.match(main, /fetch\("\/api\/v1\/admin\/ai-runs"/);
  assert.doesNotMatch(main, /TOP_CONSUMERS|Telemetry/, "the AI-usage page: invented figures");
  for (const path of [
    "app/dashboard/admin/ai-usage/credits/page.tsx",
    "app/dashboard/admin/ai-usage/reports/page.tsx",
  ]) {
    const c = code(path);
    assert.match(c, /<DashboardComingSoon\b/, path);
    assert.doesNotMatch(c, /TOOLS|TOP_CONSUMERS|CREDITS|QUALITY|Telemetry/, `${path}: invented figures`);
  }
});

// ── Task 5.4 (owner ١٩٩ / ٢٠٨, 2026-10-18): the library subscription is texts ──
// A library plan opens the library's texts, not the AI tools (those spend the
// user's points), and no plan says the library is free: it is a subscription.

const ADVANCED_SEARCH_AR = "بحث متقدّم في المكتبة القانونية";
const ADVANCED_SEARCH_EN = "Advanced search in the legal library";

test("١٩٩: no library plan mentions AI or «smart» search; each card says «بحث متقدّم في المكتبة القانونية»", () => {
  const library = code("constants/pricing/pricing.library.ts");
  assert.doesNotMatch(library, /\bAI\b/, "pricing.library.ts: «AI»");
  assert.doesNotMatch(library, /ذكي|الذكاء|[Ss]mart/, "pricing.library.ts: smart / AI search");
  // Four individual plans (l20: + lib-m1), in each language. Owner v9 (16 Dec
  // 2026, OWN16-28): the four firm cards are gone — a firm shows the same passes.
  assert.equal(library.split(`"${ADVANCED_SEARCH_AR}"`).length - 1, 4);
  assert.equal(library.split(`"${ADVANCED_SEARCH_EN}"`).length - 1, 4);

  // The same plans as plans.ts and the /laws paywall describe them.
  const plans = code("lib/pricing/plans.ts");
  const standalone = plans.slice(plans.indexOf("STANDALONE_LIBRARY_PLANS"), plans.indexOf("INDIVIDUALS_PYRAMID_PLANS"));
  assert.ok(standalone.length > 0, "STANDALONE_LIBRARY_PLANS was not found");
  assert.doesNotMatch(standalone, /ذكي|[Ss]mart|\bAI\b/, "plans.ts library plans: smart / AI search");
  const paywall = code("app/laws/components/PaywallModal.tsx");
  const paywallPlans = paywall.slice(paywall.indexOf("export const PLANS"), paywall.indexOf("export function PaywallModal"));
  assert.doesNotMatch(paywallPlans, /ذكي|[Ss]mart|\bAI\b/, "PaywallModal plans: smart / AI search");
});

// Owner v9 (16 Dec 2026, OWN16-28) supersedes ٢٠٠ («تبقى كما هي»): a team
// reaches the library through NAMED seats only, so the firm library cards no
// longer sell one price for a range of active seats.
test("G5 (owner v9): the firm library section is the book's passes, never a library for a range of seats", () => {
  const firmLibrary = code("constants/pricing/pricing.library.ts").split("export const plansFirmsLibrary")[1] ?? "";
  assert.match(firmLibrary, /plansLibrary\.ar\.filter\(\(plan\) => FIRM_LIBRARY_PASS_IDS\.includes\(plan\.id\)\)/);
  assert.match(code("constants/pricing/pricing.library.ts"), /const FIRM_LIBRARY_PASS_IDS: readonly string\[\] = \["lib-q1", "lib-q2", "lib-annual"\];/);
  for (const gone of ["٤٬٨٠٠", "١٢٬٠٠٠", "٢٤٬٠٠٠", "مقاعد نشطة", "مقعداً نشطاً", "lib-firm-", "/contact?type=firm-library"]) {
    assert.ok(!code("constants/pricing/pricing.library.ts").includes(gone), gone);
  }
});

test("٢٠٨: no plan says the legal library is free", () => {
  for (const path of PRICING_SURFACES) {
    assert.doesNotMatch(code(path), /المكتبة( القانونية)? مجان|[Ff]ree (legal )?[Ll]ibrary/, `${path}: a free-library claim`);
  }
  const providers = code("constants/pricing/pricing.providers.ts");
  assert.doesNotMatch(providers, /Full Legal Library/);
  assert.ok(providers.includes('"المكتبة القانونية باشتراك"'), "provider-elite (ar)");
  assert.ok(providers.includes('"Legal library by subscription"'), "provider-elite (en)");
  assert.match(providers, /feature: "المكتبة القانونية",[^}]*"provider-elite": "باشتراك"/);
  assert.match(providers, /feature: "Legal Library",[^}]*"provider-elite": "By subscription"/);
  // Fix round 1: nothing pays for the library in points either (١٩٩ / ٢٠٨).
  assert.doesNotMatch(providers, /المكتبة القانونية \(٥٠ نقطة|٥٠ نقطة\/شهر|Legal Library \(50 pts|50 pts\/mo/);
  assert.equal(providers.split('"المكتبة القانونية باشتراك"').length - 1, 2, "provider-pro and provider-elite (ar)");
  assert.equal(providers.split('"Legal library by subscription"').length - 1, 2, "provider-pro and provider-elite (en)");
  assert.match(providers, /feature: "المكتبة القانونية",[^}]*"provider-pro": "باشتراك"/);
  assert.match(providers, /feature: "Legal Library",[^}]*"provider-pro": "By subscription"/);
});

test("fix round 1: the library cards promise no legislative alerts and no invite-trial length", () => {
  const library = code("constants/pricing/pricing.library.ts");
  // No code notifies a library subscriber of new legislation.
  assert.doesNotMatch(library, /إشعارات تشريعية|legislative (alerts|notifications|updates)/i);
  // Nothing grants a 60- or 90-day invite trial: the redeem flow is 30 days
  // and a colleague invite uses the invitation's own trial_days (٢٠٣). So no
  // card — and not the header comment — states a length.
  const raw = src("constants/pricing/pricing.library.ts");
  assert.doesNotMatch(raw, /تجربة [١٢٣] ?(شهر|أشهر)|تجربة ٢ شهر|تجربة ٣ أشهر|\d-month trial|\d+-day invite trial/);
  // Owner ٩٣ (l12): invitation codes and the colleague invite are off, so no card promises one.
  assert.doesNotMatch(library, /دعوات للزملاء|دعوات مخصصة|colleague invit|invitations for colleagues|Custom invites/i);
});

test("P15: the subscribe and /pricing FAQs promise no prorated upgrade or billing cycle (there is no gateway)", () => {
  // /laws/subscribe, and the /pricing FAQ in pricing.common.ts (fix round 1).
  for (const path of ["app/laws/subscribe/page.tsx", "constants/pricing/pricing.common.ts"]) {
    const faq = code(path);
    assert.doesNotMatch(faq, /تناسبياً|دورة الفوترة|الترقية فورية|prorat|billing cycle|instant and free/i, path);
    assert.ok(faq.includes("يمكنك طلب الترقية أو التغيير في أي وقت؛ يراجع فريق نظامي الطلب ويفعّله لك."), `${path}: AR answer`);
    assert.ok(
      faq.includes("You can request an upgrade or a change at any time; the team reviews the request and activates it manually."),
      `${path}: EN answer`,
    );
  }
});

test("Task 7 ruling: /laws/subscribe says «reviewed» only while online payment is off", () => {
  const subscribe = code("app/laws/subscribe/page.tsx");
  // gateway off: today's review copy, unchanged
  assert.ok(subscribe.includes('plansSub: "اختر الخطة المناسبة — يُراجع طلبك ويُفعَّل الاشتراك بعد الموافقة.",'));
  assert.ok(subscribe.includes("عند الضغط على «اشترك الآن» يُرسَل طلبك للمراجعة، ويقوم فريقنا بتفعيل خطتك بعد الموافقة عليه."));
  // gateway on: the payment activates the subscription
  assert.ok(subscribe.includes("يُفعَّل الاشتراك فور إتمام الدفع الإلكتروني"), "intro, gateway on");
  assert.ok(subscribe.includes("بعد الدفع الإلكتروني يُفعَّل الاشتراك تلقائياً؛ وما زال بإمكانك تقديم طلب يراجعه الفريق"), "FAQ, gateway on");
  assert.ok(subscribe.includes("your subscription is activated as soon as the online payment completes"), "English twin");
  // …chosen by the same predicate the buy buttons use
  assert.match(subscribe, /const payOnline = gatewayAllowsCheckout\(payments\);/);
  assert.match(subscribe, /\{payOnline \? t\.plansSubPaid : t\.plansSub\}/);
  assert.match(subscribe, /\{payOnline && faq\.aPaid \? faq\.aPaid : faq\.a\}/);
});

test("٢٠٣: the colleague-invite page names the legal library and the length the server grants", () => {
  const invite = code("app/invite/[code]/page.tsx");
  // The length is the invitation's own (colleagueInviteTrialDays, 30 by
  // default), as the accept route grants it — never a hard-coded figure.
  assert.match(invite, /`وصول مجاني للمكتبة القانونية لمدة \$\{trialLengthLabel\(trialDays, true\)\}`/);
  assert.match(invite, /`Free access to the legal library for \$\{trialLengthLabel\(trialDays, false\)\}`/);
  assert.match(invite, /`سجّل الآن لتفتح المكتبة القانونية لمدة \$\{trialLengthLabel\(trialDays, true\)\}`/);
  assert.match(invite, /`Register now to open the legal library for \$\{trialLengthLabel\(trialDays, false\)\}`/);
  assert.match(invite, /`تجربة المكتبة القانونية مجانية لمدة \$\{trialLengthLabel\(trialDays, true\)\} — لا تتطلب بطاقة ائتمان`/);
  // «شهر كامل كاملة» and a vague "full access" are gone.
  assert.doesNotMatch(invite, /\$\{trialLengthLabel\(trialDays, true\)\} كاملة|of full access/);
});

// ── Owner ٢٥٨ (25 Oct, pricing doc §2 rule 5 and §13ب.2): one VAT sentence ──
// Every price is VAT-exclusive — individuals and the library included — and
// the screens say what the server charges (src/lib/payments/catalog.ts). It
// replaces ٢٤٨'s three sentences (exclusive / inclusive / by buyer). Each
// pricing section states it once, under its prices — not per card.

const VAT_ONE_AR = "جميع الأسعار المعروضة غير شاملة لضريبة القيمة المضافة ١٥٪ (تُضاف عند السداد وإصدار الفاتورة الضريبية)";
const VAT_ONE_EN = "All prices shown exclude 15% VAT (added at checkout and on the tax invoice)";
/** ٢٤٨'s sentences, superseded by ٢٥٨: none may come back. */
const SUPERSEDED_VAT = [
  "الأسعار غير شاملة ضريبة القيمة المضافة ١٥٪ وتُضاف عند الدفع ويصدر بها فاتورة ضريبية رسمية",
  "الأسعار شاملة ضريبة القيمة المضافة",
  "للأفراد: شامل الضريبة · للمحامين والمنشآت: غير شامل الضريبة",
  "Prices include VAT",
  "For individuals: VAT included",
];

test("٢٥٨: one VAT sentence, the owner's §13ب.2 wording verbatim, with its English twin", () => {
  assert.deepEqual(Object.keys(VAT_NOTICE), ["exclusive"]);
  assert.deepEqual(VAT_NOTICE.exclusive, { ar: VAT_ONE_AR, en: VAT_ONE_EN });
});

test("٢٥٨: every /pricing audience and mode carries the same sentence — individuals and the library included", () => {
  const audiences: AudienceTab[] = ["individuals", "lawyers", "firms", "providers", "companies", "micro", "ngo", "government"];
  for (const audience of audiences) {
    for (const libraryMode of [false, true, undefined]) {
      assert.deepEqual(vatNoticeFor(audience, libraryMode), VAT_NOTICE.exclusive, `${audience} ${libraryMode}`);
    }
  }
  // …and every user type's family (Settings → «الاشتراك والباقة» too).
  for (const audience of Object.values(USER_TYPE_TO_AUDIENCE)) {
    assert.deepEqual(vatNoticeFor(audience as AudienceTab, false), VAT_NOTICE.exclusive, audience as string);
  }

  // PricingCards renders the sentence once for the whole section, after the
  // cards, and no other VAT wording competes with it.
  const cards = code("components/pricing/PricingCards.tsx");
  assert.equal(cards.split("vatNoticeFor(audience, libraryMode)").length - 1, 1, "one VAT note per section");
  assert.ok(cards.includes("{isAr ? vatNotice.ar : vatNotice.en}"), "the VAT note is rendered");
  assert.doesNotMatch(cards, /SpotlightCard\([\s\S]*vatNoticeFor[\s\S]*function LawyerCreditsLayout/, "not per card");
  assert.doesNotMatch(cards, /لا تشمل ضريبة|Prices exclude VAT\./, "the old paraphrase under the points table");
});

test("٢٥٨: no price surface keeps a superseded VAT sentence or a second copy of the new one", () => {
  for (const path of [
    "components/pricing/PricingCards.tsx",
    "app/laws/subscribe/page.tsx",
    "app/laws/components/PaywallModal.tsx",
    "app/pro/page.tsx",
    "app/checkout/page.tsx",
    "components/payments/MoyasarCheckout.tsx",
    "app/services/individuals/page.tsx",
    "lib/payments/checkoutView.ts",
    "constants/pricing/pricing.common.ts",
  ]) {
    const text = code(path);
    for (const old of SUPERSEDED_VAT) assert.ok(!text.includes(old), `${path}: «${old}»`);
    assert.ok(!text.includes(VAT_ONE_AR) && !text.includes(VAT_ONE_EN), `${path}: a second copy of the sentence (read VAT_NOTICE)`);
  }
});

test("٢٥٨: /laws/subscribe shows the one sentence and its English twin", () => {
  const subscribe = code("app/laws/subscribe/page.tsx");
  assert.match(subscribe, /import \{ VAT_NOTICE \} from "@\/lib\/pricing\/vatNotice";/);
  assert.ok(subscribe.includes("vatNote: VAT_NOTICE.exclusive.ar,"), "Arabic sentence");
  assert.ok(subscribe.includes("vatNote: VAT_NOTICE.exclusive.en,"), "English sentence");
  assert.equal(subscribe.split("{t.vatNote}").length - 1, 1, "rendered once, under the plans");
});

test("٢٥٨: the /laws paywall shows the one sentence once, under its plans", () => {
  const paywall = code("app/laws/components/PaywallModal.tsx");
  assert.match(paywall, /import \{ VAT_NOTICE \} from "@\/lib\/pricing\/vatNotice";/);
  const render = "{isRTL ? VAT_NOTICE.exclusive.ar : VAT_NOTICE.exclusive.en}";
  assert.equal(paywall.split(render).length - 1, 1, "one sentence");
  const modal = paywall.slice(paywall.indexOf("export function PaywallModal"));
  assert.ok(modal.indexOf(render) > modal.indexOf("{PLANS.map("), "under the plan grid");
});

test("٢٥٨: /pro shows the one sentence once, under its lawyer and firm prices", () => {
  const pro = code("app/pro/page.tsx");
  assert.match(pro, /import \{ VAT_NOTICE \} from "@\/lib\/pricing\/vatNotice";/);
  const render = "{isRTL ? VAT_NOTICE.exclusive.ar : VAT_NOTICE.exclusive.en}";
  assert.equal(pro.split(render).length - 1, 1, "one sentence");
  assert.ok(pro.indexOf(render) > pro.indexOf("{plans.map("), "under the price cards");
});

test("٢٥٨: /services/individuals shows the one sentence under its plan prices", () => {
  const page = code("app/services/individuals/page.tsx");
  assert.match(page, /import \{ VAT_NOTICE \} from "@\/lib\/pricing\/vatNotice";/);
  assert.equal(page.split("{isAr ? VAT_NOTICE.exclusive.ar : VAT_NOTICE.exclusive.en}").length - 1, 1);
});

/**
 * «صالحة شهراً واحداً» / «صالحة شهرين» / «صالحة ٣ أشهر» / «صالحة ١٢ شهراً»:
 * Arabic agreement for 1, 2, 3–10 (plural) and 11+ (accusative singular).
 */
function validityAr(months: number): string {
  if (months === 1) return "صالحة شهراً واحداً";
  if (months === 2) return "صالحة شهرين";
  const digits = String(months).replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
  return months <= 10 ? `صالحة ${digits} أشهر` : `صالحة ${digits} شهراً`;
}

test("٢٤٩: each top-up card states the validity the catalog grants", () => {
  // l12 (owner Q87): the 50-point pack is retired — no card, so only the packs on sale
  const topups = Object.values(PAYABLE_ITEMS).filter((item) => item.kind === "topup" && item.onSale);
  assert.equal(topups.length, 7, "seven top-ups on sale (owner ٣٠٢; l9's 50-point pack retired in l12)");
  const lawyers = planLists("constants/pricing/pricing.lawyers.ts").find((l) => l.name === "plansLawyers");
  const individuals = planLists("constants/pricing/pricing.individuals.ts").find((l) => l.name === "plansIndividuals");
  assert.ok(lawyers, "plansLawyers was not found");
  assert.ok(individuals, "plansIndividuals was not found");
  for (const item of topups) {
    const months = item.pointsValidityMonths;
    assert.ok(months, `${item.id} has no validity in the catalog`);
    // ٣٠٢: 100 / 250 are the individuals' cards, 500 and up the lawyers'
    const forIndividuals = Array.isArray(item.buyers) && item.buyers.includes("individual");
    const forLawyers = Array.isArray(item.buyers) && item.buyers.includes("lawyer");
    const tabs = [...(forIndividuals ? [individuals] : []), ...(forLawyers ? [lawyers] : [])];
    for (const other of [individuals, lawyers].filter((l) => !tabs.includes(l))) {
      assert.ok(!other.ar.includes(`id: "${item.id}"`) && !other.en.includes(`id: "${item.id}"`), `${item.id}: not on the other audience's tab`);
    }
    for (const [lang, seg, expected] of tabs.flatMap((list) => [
      ["ar", list.ar, validityAr(months)],
      ["en", list.en, `valid for ${months} month${months === 1 ? "" : "s"}`],
    ] as const)) {
      const block = seg.slice(seg.indexOf(`id: "${item.id}"`));
      const desc = block.match(/desc: "([^"]*)"/);
      assert.ok(seg.includes(`id: "${item.id}"`) && desc, `${item.id}.${lang}: card not found`);
      assert.ok(desc[1].endsWith(` · ${expected}`), `${item.id}.${lang}: desc «${desc[1]}» should end with «${expected}»`);
    }
  }
  // The three wordings the owner wrote (٢٤٩).
  assert.deepEqual([3, 6, 12].map(validityAr), ["صالحة ٣ أشهر", "صالحة ٦ أشهر", "صالحة ١٢ شهراً"]);
  // …and the helper's own agreement, so a future 1- or 2-month pack is held to correct Arabic.
  assert.deepEqual([1, 2, 10, 11].map(validityAr), ["صالحة شهراً واحداً", "صالحة شهرين", "صالحة ١٠ أشهر", "صالحة ١١ شهراً"]);
});

test("Art. 18: the independent consultant plan is restricted, an individual plan is not", () => {
  assert.equal(isArticle18Restricted("consultant-independent"), true);
  assert.equal(isArticle18Restricted("ind-ai"), false);
});

/**
 * Q89 (batch l12 access + integration fix 11): only a library plan or grant
 * opens the library, so no other plan's card, description or comparison row
 * may present it as included. A line that names the library on a non-library
 * plan says it is a separate subscription. The source of every plan /pricing
 * and checkout draw is read (the icon imports keep these files out of node).
 */
const LIBRARY_WORD = /المكتبة القانونية|مكتبة قانونية|مكتبة لفريق|[Ll]egal [Ll]ibrary|\b[Ll]ibrary\b/;
const LIBRARY_INCLUDED = /المكتبة القانونية( الكاملة)? ✅|Full Legal Library|الوصول الكامل لمحرك البحث في المكتبة|^(?:مكتبة قانونية|Legal library) [—+]|^(?:مكتبة لفريق|Library for)/;
function nonLibraryPlanLibraryClaims(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
    const s = m[1];
    if (!LIBRARY_WORD.test(s) || /^[a-z0-9:_-]+$/.test(s)) continue; // ids («library-assistant») are not copy
    // The library assistant is a priced AI tool line, not a library claim.
    if (s === "البحث الدلالي وشرح المواد في المكتبة") continue;
    // A comparison row's bare label: its cells are checked line by line below.
    if (s === "المكتبة القانونية" || s === "Legal Library") continue;
    if (LIBRARY_INCLUDED.test(s) || !/باشتراك|subscription|By subscription/.test(s)) out.push(s);
  }
  for (const line of source.split("\n")) {
    if (/feature: "(?:المكتبة القانونية|Legal Library)"/.test(line) && /✅|"(?:مشمول|Included)"/.test(line)) out.push(line.trim());
  }
  return out;
}

test("Q89 (l12): no non-library plan card advertises the library as included (lawyer-pro, consultant, firm, company, legal department, …)", () => {
  // Negative control: the old card lines are caught.
  assert.deepEqual(nonLibraryPlanLibraryClaims('ai: ["المكتبة القانونية الكاملة ✅", "Full Legal Library ✅"]').length, 2);
  assert.deepEqual(nonLibraryPlanLibraryClaims('desc: "مكتبة قانونية — قريباً: نقاط"').length, 1);
  assert.deepEqual(nonLibraryPlanLibraryClaims('{ feature: "المكتبة القانونية", "biz-sm-basic": "✅" },').length, 1);
  const files = [
    "constants/pricing/pricing.lawyers.ts",
    "constants/pricing/pricing.firms.ts",
    "constants/pricing/pricing.companies.ts",
    "constants/pricing/pricing.companies.legaldept.ts",
    "constants/pricing/pricing.companies.comparison.ts",
    "constants/pricing/pricing.government.ts",
    "constants/pricing/pricing.ngo.ts",
    "constants/pricing/pricing.micro.ts",
    "constants/pricing/pricing.individuals.ts",
    "constants/pricing/pricing.providers.ts",
  ];
  // l14 (owner 23 Nov, §عاشرًا): the lawyers' tab also sells the ERP + library
  // bundle — a LIBRARY plan. Its card and its comparison cells are cut out
  // first; every other card there is still held to Q89. lawyer-pro's own line
  // says the library is NOT in it («بلا المكتبة القانونية»).
  const withoutBundle = (src: string) =>
    src
      .replace(/\n {4}\{\n(?:(?! {4}\},)[^\n]*\n)*? {6}id: "lawyer-bundle",[\s\S]*?\n {4}\},/g, "")
      .replace(/"lawyer-bundle": (?:"[^"]*"|true|false),\s*/g, "");
  const notIncluded = (claims: string[]) => claims.filter((s) => !/^اشتراك إدارة المكتب وحده، بلا المكتبة القانونية|^Office management on its own, without the legal library/.test(s));
  // negative control: cutting the bundle out leaves a lawyer-pro claim in place
  assert.equal(
    notIncluded(nonLibraryPlanLibraryClaims(withoutBundle('\n    {\n      id: "lawyer-pro", desc: "المكتبة القانونية الكاملة",\n    },\n    {\n      id: "lawyer-bundle", desc: "المكتبة القانونية الكاملة",\n    },'))).length,
    1,
  );
  for (const path of files) {
    let src = code(path).replace(/\r\n/g, "\n").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
    if (path === "constants/pricing/pricing.lawyers.ts") {
      assert.match(src, /id: "lawyer-bundle"/, "the bundle card is on the lawyers' tab");
      src = withoutBundle(src);
      assert.doesNotMatch(src, /lawyer-bundle/, "the whole bundle card was cut");
    }
    // Owner v9 (16 Dec 2026, decision 3 / OWN16-28): the firms' tab sells the
    // firm bundles — LIBRARY plans with NAMED seats (firmBundlePlan). Their
    // card builder is cut out like lawyer-bundle; firm-basic and
    // firm-enterprise are still held to Q89.
    if (path === "constants/pricing/pricing.firms.ts") {
      const from = src.indexOf("const BUNDLE_TARGET_AR");
      const to = src.indexOf("const FIRM_BUNDLES = firmBundleCards();");
      assert.ok(from > 0 && to > from, "the firm bundle card builder is in pricing.firms.ts");
      src = src.slice(0, from) + src.slice(to);
      assert.doesNotMatch(src, /function firmBundlePlan/, "the whole bundle builder was cut");
    }
    assert.deepEqual(notIncluded(nonLibraryPlanLibraryClaims(src)), [], path);
  }
  const plans = code("lib/pricing/plans.ts");
  const consultant = plans.slice(plans.indexOf("export const INDEPENDENT_CONSULTANT_PLAN"), plans.indexOf("export function getStandaloneLibraryPlan"));
  assert.deepEqual(nonLibraryPlanLibraryClaims(consultant), [], "consultant-independent");
  for (const path of ["app/api/library/laws/[slug]/route.ts", "app/book/[slug]/_stream-block.tsx", "app/laws/orders/[slug]/page.tsx"]) {
    assert.doesNotMatch(code(path), /المكتبة القانونية أو الباقة الاحترافية|library or professional plan/, `${path}: a lock note that says Pro opens the text`);
  }
});

test("l20 fixer (review F9): the provider plans' undelivered perks are shown «قيد التفعيل», never as live", () => {
  const providers = code("constants/pricing/pricing.providers.ts");
  for (const line of [
    '"دعم واتساب بأولوية (قيد التفعيل)"',
    '"Priority WhatsApp support (coming soon)"',
    '"شارة «محترف» على ملفك (قيد التفعيل)"',
    '"Professional badge (coming soon)"',
    '"إحصائيات أداء أساسية (قيد التفعيل)"',
    '"Basic analytics (coming soon)"',
    '"أدوات AI أساسية: ٥ استخدامات/أسبوع (قيد التفعيل)"',
    '"أدوات AI: ٣٠ استخداماً/أسبوع (قيد التفعيل)"',
    '"استخدام AI مفتوح لدورك (قيد التفعيل)"',
    '"Unlimited AI for your role (coming soon)"',
    '"provider-pro": "محترف (قيد التفعيل)"',
    '"provider-pro": "Professional (coming soon)"',
  ]) {
    assert.ok(providers.includes(line), line);
  }
  assert.match(providers, /"provider-free": SOON_AR\("٥\/أسبوع"\), "provider-pro": SOON_AR\("٣٠\/أسبوع"\), "provider-elite": SOON_AR\("مفتوح"\)/);
  assert.doesNotMatch(providers, /VIP/, "the VIP line is gone");
  // negative control: the same lines without the marker are refused by the claims list above
  const unmarked = providers.replace(/ \((?:قيد التفعيل|coming soon)\)"/g, '"');
  const hits = UNSUPPORTED_CLAIMS.filter(([re]) => re.test(unmarked)).map(([, what]) => what);
  for (const what of ["VIP / priority WhatsApp support", "a plan badge on the profile", "provider performance analytics", "a weekly / unlimited AI allowance"]) {
    assert.ok(hits.includes(what), what);
  }
});
