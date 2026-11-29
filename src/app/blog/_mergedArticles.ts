/**
 * Owner ٢٦٢ (batch l20): the addresses of the blog articles merged into another
 * article (seo3 merge, approved 2026-11-29), each mapped to the article that
 * now holds its content — 62 merged-away slugs and 12 of the 14 older aliases
 * (their stored canonical_url). Pure data + one lookup, so `node --test` loads it.
 *
 * /blog/[slug] consults this ONLY when the address has no published article
 * of its own and no published article stores it as canonical_url
 * (./[slug]/page.tsx): until 20261215_80_l20_article_merge.sql archives a
 * merged-away article it keeps answering 200, and an article the SQL skipped
 * (edited since) is never hidden. After the SQL the address answers a
 * permanent redirect to the kept article.
 *
 * The two aliases a /blog/[slug] route can never receive (a root address and
 * a two-segment one) are next.config.ts redirects (MERGED_ARTICLE_CONFIG_REDIRECTS).
 *
 * Keys are the decoded slug (Arabic as Arabic); lookups decode first.
 */
import { safeDecode } from "./_articleUrl.ts";

/** [old slug under /blog/, kept slug, merge group] */
export const MERGED_ARTICLE_REDIRECTS: ReadonlyArray<readonly [string, string, number]> = [
  ["saudi-real-estate-white-lands-fees-rules-2026", "white-lands-fees-saudi-arabia-2026", 1],
  ["wills-endowments-establishment-saudi-2026", "wills-endowments-saudi-2026", 2],
  ["check-without-balance-crimes-penalties-saudi", "bad-check-penalty-saudi-execution-steps", 3],
  ["insufficient-funds-check-crime-saudi-law", "bad-check-penalty-saudi-execution-steps", 3],
  ["civil-assignment-rights-debts", "assignment-of-right-debt-transfer-saudi-2026", 4],
  ["court-inheritance-division-saudi-2026", "inheritance-settlement-saudi-2026", 5],
  ["anti-harassment-punishments-saudi", "anti-harassment-crimes-saudi-law", 6],
  ["anti-begging-law-saudi", "combating-begging-penalties-deportation-saudi", 7],
  ["drug-possession-saudi-2026-use-trafficking", "drug-crimes-and-penalties-saudi-arabia", 8],
  ["حيازة-المخدرات-السعودية-2026-تعاطي-وترويج", "drug-crimes-and-penalties-saudi-arabia", 8], // older alias
  ["off-plan-buying-wafi-platform-saudi", "off-plan-sales-wafi-guarantees-saudi", 9],
  ["counter-letter-sham-sales-saudi-2026", "simulated-contracts-sham-sales-saudi-2026", 10],
  ["banking-disputes-committees-saudi-rules", "sama-banking-disputes-committee-guide", 11],
  ["sama-banking-finance-committees-jurisdiction", "sama-banking-disputes-committee-guide", 11],
  ["saudi-building-completion-certificate-rules-2026", "completion-certificate-building-electricity-connection-saudi", 12],
  ["marriage-saudi-man-foreign-woman", "marriage-permit-non-saudi-wife-2026", 13],
  ["juvenile-criminal-rights-saudi-law", "juvenile-law-and-penalties-in-saudi-arabia-2026", 14],
  ["legal-equivalent-safe-agreement-saudi-system", "safe-agreement-early-funding-equivalent-saudi", 15],
  ["المعادل-النظامي-لاتفاقية-safe-في-النظام-السعودي", "safe-agreement-early-funding-equivalent-saudi", 15], // older alias
  ["revocable-divorce-najiz-saudi-2026", "revocable-irrevocable-divorce-saudi-2026", 16],
  ["officers-individuals-military-retirement-system-saudi", "military-retirement-disability-injuries", 17],
  ["نظام-خدمة-الضباط-والافراد-والتقاعد-العسكري-بالسعودية", "military-retirement-disability-injuries", 17], // older alias
  ["non-saudi-real-estate-investment-2026", "non-saudi-real-estate-ownership-regulations-2026", 18],
  ["protecting-smart-apps-ip-startups", "protecting-software-applications-saudi-arabia", 20],
  ["well-drilling-licenses-groundwater-saudi-2026", "unlicensed-wells-groundwater-penalties-saudi-2026", 21],
  ["commercial-concealment-penalties-saudi", "commercial-concealment-types-penalties-saudi", 22],
  ["player-transfer-disputes-professional-contracts-saudi-arabia", "professional-players-contracts-saudi-arabia", 23],
  ["military-court-martial-disciplinary-procedures-saudi", "military-trials-rights-personnel-saudi", 24],
  ["لجان-المحاكمات-العسكرية-وإجراءات-التأديب-السعودية", "military-trials-rights-personnel-saudi", 24], // older alias
  ["professional-companies-saudi-conditions-procedures", "incorporating-professional-companies-lawyers-engineers", 25],
  ["الشركات-المهنية-في-النظام-السعودي-الشروط-والاجراءات", "incorporating-professional-companies-lawyers-engineers", 25], // older alias
  ["child-custody-priority-saudi-2026", "custody-conditions-repeal-saudi-2026", 26],
  ["waste-management-saudi-mowan-2026", "pollution-waste-dumping-penalties-saudi-2026", 27],
  ["prohibiting-non-saudis-flexible-work-rules", "flexible-remote-work-saudi-labor-law", 28],
  ["domestic-violence-penalties-saudi-law", "domestic-violence-and-child-protection-saudi", 29],
  ["real-estate-contributions-licensing-saudi", "real-estate-contributions-rules-saudi", 30],
  ["company-incorporation-saudi-arabia-2026", "company-incorporation-saudi-arabia", 31],
  ["protection-of-trade-secrets-saudi-arabia", "corporate-trade-secrets-protection-saudi", 32],
  ["property-expropriation-public-benefit-compensation-saudi", "expropriation-property-compensation-saudi-arabia-2026", 33],
  ["saudi-real-estate-expropriation-public-benefit-2026", "expropriation-property-compensation-saudi-arabia-2026", 33],
  ["updated-foreign-investment-system-saudi", "new-foreign-investment-system-saudi", 34],
  ["نظام-الاستثمار-الاجنبي-السعودية-المحدث", "new-foreign-investment-system-saudi", 34], // older alias
  ["foreign-investment-misa-licenses-saudi", "foreign-investment-saudi-misa-license", 35],
  ["رخص-الاستثمار-الأجنبي-MISA-في-السعودية", "foreign-investment-saudi-misa-license", 35], // older alias
  ["trademark-protection-saudi-arabia", "register-trademark-saudi-arabia-saip", 36],
  ["حماية-العلامات-التجارية-في-السعودية", "register-trademark-saudi-arabia-saip", 36], // older alias
  ["saudi-data-protection-compliance-pdpl-2026", "saudi-personal-data-protection-law-pdpl-2026", 37],
  ["drafting-commercial-contracts-conditions-nullity-saudi", "commercial-contracts-drafting-liquidated-damages-force-majeure", 38],
  ["real-estate-finance-problems-saudi", "real-estate-finance-contract-risks", 39],
  ["malicious-lawsuits-penalties-saudi-arabia", "abuse-of-rights-malicious-lawsuits-saudi-arabia", 40],
  ["abuse-office-corruption-disciplinary-system-saudi-2026", "power-influence-abuse-saudi-law", 41],
  ["trusteeship-minor-saudi-2026", "guardianship-minor-saudi-2026", 42],
  ["saudi-labor-law-new-amendments-2026", "saudi-labor-law-amendments-2026", 43],
  ["construction-contract-decennial-liability-saudi-2026", "decennial-liability-construction-contracts-saudi", 44],
  ["suspension-of-execution-in-saudi-law", "saudi-execution-court-suspension-of-judgments", 45],
  ["traffic-violation-appeal-saher-system", "traffic-violation-appeal-saudi-arabia", 46],
  ["freelance-document-vs-commercial-registration-saudi", "freelance-document-terms-effect-saned-social-security", 47],
  ["commercial-franchise-rights-obligations-saudi", "commercial-franchise-contract-disclosure-termination", 48],
  ["travel-ban-and-service-suspension-lifting-rules", "suspending-government-services-regulations-saudi-arabia-2026", 49],
  ["takhbeeb-spousal-alienation-crime-saudi", "domestic-takhbeeb-spouses-saudi", 50],
  ["takhbeeb-saudi", "domestic-takhbeeb-spouses-saudi", 50], // older alias
  ["perjury-saudi-system-penalties-procedures-2026", "perjury-and-false-oath-saudi-penalties", 51],
  ["شهادة-الزور-السعودية-عقوبات-وإجراءات-2026", "perjury-and-false-oath-saudi-penalties", 51], // older alias
  ["e-commerce-store-obligations-consumer-rights", "e-commerce-saudi-regulations-conditions-2026", 52],
  ["ecommerce-law-saudi-consumer-rights-2026", "e-commerce-saudi-regulations-conditions-2026", 52],
  ["التجارة-الالكترونية-التزامات-المتجر-وحقوق-المستهلك", "e-commerce-saudi-regulations-conditions-2026", 52], // older alias
  ["photography-public-places-privacy-saudi", "unauthorized-photography-penalty-saudi-arabia", 53],
  ["parental-abuse-penalties-saudi-2026", "parents-disobedience-elderly-rights-law-saudi-arabia", 54],
  ["labor-courts-jurisdictions-lawsuit-steps-saudi", "labor-courts-settlement-wage-claims-saudi", 55],
  ["judicial-receivership-partner-dismissal-saudi", "judicial-custody-requirements-and-procedures-saudi", 56],
  ["defamation-slander-twitter-cybercrime-saudi", "cyber-defamation-penalty-saudi-arabia", 57],
  ["registering-foreign-company-saudi", "foreign-companies-establishment-saudi-misa", 58],
  ["commercial-fraud-violations-reputation-businesses", "commercial-fraud-penalties-saudi", 59],
  ["الغش-التجاري-مخالفات-تهدد-سمعة-المنشآت", "commercial-fraud-penalties-saudi", 59], // older alias
];

/** The two aliases outside /blog/<one segment>: [source path, kept slug, group]. */
export const MERGED_ARTICLE_CONFIG_REDIRECTS: ReadonlyArray<readonly [string, string, number]> = [
  ["/blog/sec_04_civil/الحوالة-المدنية-حوالة-الحق-والدين", "assignment-of-right-debt-transfer-saudi-2026", 4],
  ["/registering-foreign-company-saudi", "foreign-companies-establishment-saudi-misa", 58],
];

const BY_SLUG: ReadonlyMap<string, string> = new Map(MERGED_ARTICLE_REDIRECTS.map(([from, to]) => [from, to]));

/** The kept article for a merged-away (or older alias) slug, or null. */
export function mergedArticleTarget(slug: string): string | null {
  const decoded = safeDecode(slug).trim().replace(/\/+$/, "");
  return BY_SLUG.get(decoded) ?? null;
}
