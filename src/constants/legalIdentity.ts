/**
 * The platform's legal identity — owner decision ٢٥٧ (29 Nov 2026, batch
 * seo2), which replaces his answer Q27 of 2026-10-06.
 *
 * The legal name is the literal name on the commercial registration and the
 * ZATCA certificate, with its unified registration number and VAT number
 * (public business identifiers, printed on every receipt). The consultation
 * sentence is the owner's own wording, quoted as he approved it.
 *
 * ONE source: every public page that names the operator (footer, terms,
 * contact, FAQ, llms.txt, the site assistant) and the Organization JSON-LD
 * read these constants, so they cannot drift apart. The admin setting
 * billing_company (the receipt issuer) is a separate record for receipts; it
 * is not read for the public pages.
 *
 * Latin digits on purpose: the numbers are copied into forms and searches.
 */

/** The name on the commercial registration and the ZATCA certificate. */
export const LEGAL_NAME_AR = "شركة نيزامي للمحاماة والاستشارات القانونية";
export const LEGAL_NAME_EN = "NEZAMY Company For Lawyership and Legal Consultations";

/** The commercial registration (unified national) number. */
export const COMMERCIAL_REGISTRATION_NUMBER = "7049168854";

/** The VAT registration number. */
export const VAT_NUMBER = "312890255700003";

/**
 * The founding year — owner ٢٦٧ (decisions file of 29 Nov 2026, batch l20;
 * seo4 had written 2026): 2025, the year the commercial registration was
 * issued. The only date the owner has confirmed: /about prints it and the
 * Organization JSON-LD carries it as foundingDate (the year alone — no day or
 * month). No other year or stage date is stated anywhere.
 */
export const FOUNDING_YEAR = 2025;

/** Who operates the platform. */
export const LEGAL_IDENTITY_AR =
  `نظامي منصة قانونية تشغّلها ${LEGAL_NAME_AR} (السجل التجاري ${COMMERCIAL_REGISTRATION_NUMBER}، الرقم الضريبي ${VAT_NUMBER}).`;

export const LEGAL_IDENTITY_EN =
  `Nezamy is a legal platform operated by ${LEGAL_NAME_EN} (Commercial Registration ${COMMERCIAL_REGISTRATION_NUMBER}, VAT number ${VAT_NUMBER}).`;

/** Who gives the consultations and services — the owner's sentence (٢٥٧), verbatim. */
export const CONSULTATION_PROVISION_AR =
  "تقدّم المنصة الاستشارات والخدمات القانونية بنفسها (بصفتها شركة محاماة مهنية مرخّصة) أو بواسطة المحامين المرخّصين المنضمين إليها.";

export const CONSULTATION_PROVISION_EN =
  "The platform provides legal consultations and services itself (as a licensed professional law firm) or through the licensed lawyers who have joined it.";

// Batch l20 (owner ٢٦٣, decisions file of 29 Nov 2026): the professional-fees
// clause of /refund-policy says who gives the service with the sentence above
// (CONSULTATION_PROVISION_*) — the platform itself as the licensed law firm,
// or the licensed lawyers who joined it. seo4's CONTRACT_PARTIES_* («a direct
// contract with the independent law office») is gone: the owner dropped
// «المستقل» and the direct-contract wording.
