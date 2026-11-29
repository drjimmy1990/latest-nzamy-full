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
 * The founding year — owner ٢٦٧ (29 Nov 2026, batch seo4). The only date the
 * owner has confirmed: /about prints it and the Organization JSON-LD carries
 * it as foundingDate. No other year or stage date is stated anywhere.
 */
export const FOUNDING_YEAR = 2026;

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

/**
 * Who contracts with whom for a legal service — owner ٢٦٣ (29 Nov 2026, batch
 * seo4: «في خدمات إحنا بنقدمها، وفي خدمات تعاقد مباشر مع المكتب»), read with
 * the consultation sentence above: some services the platform gives itself as
 * the law firm, others the client contracts for directly with the independent
 * law office or the licensed lawyer who joined the platform. /refund-policy
 * prints it.
 */
export const CONTRACT_PARTIES_AR =
  `الخدمات القانونية على المنصة نوعان: خدمات تقدّمها المنصة بنفسها بصفتها شركة محاماة مهنية مرخّصة (${LEGAL_NAME_AR})، فيكون التعاقد عليها بين العميل والمنصة؛ وخدمات يتعاقد عليها العميل مباشرة مع مكتب المحاماة المستقل أو المحامي المرخّص المنضم إلى المنصة.`;

export const CONTRACT_PARTIES_EN =
  `Legal services on the platform are of two kinds: services the platform provides itself as a licensed professional law firm (${LEGAL_NAME_EN}), contracted between the client and the platform; and services the client contracts for directly with the independent law office or the licensed lawyer who has joined the platform.`;
