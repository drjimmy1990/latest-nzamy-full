import { Gavel, Buildings, Stamp, Shield, Scales, Briefcase } from "@phosphor-icons/react";
import { ProviderType } from "./types";
import { LAWYER_SPECIALTIES_AR, LAWYER_SPECIALTIES_EN } from "./stableOptions";

export const providerTypes = {
  ar: [
    { id: "lawyer" as ProviderType, icon: Gavel, label: "محامي", desc: "ممارسة المحاماة وتقديم الاستشارات", color: "bg-royal/5 text-royal", borderActive: "border-royal/30 bg-royal/5" },
    { id: "firm" as ProviderType, icon: Buildings, label: "شركة محاماة", desc: "مكتب قانوني أو شركة متكاملة", color: "bg-gold/10 text-gold-dark", borderActive: "border-gold/30 bg-gold/5" },
    { id: "notary" as ProviderType, icon: Stamp, label: "موثّق", desc: "توثيق العقود والمحررات الرسمية", color: "bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400", borderActive: "border-blue-200 dark:border-blue-500/20 bg-blue-50 dark:bg-blue-500/10" },
    { id: "tracker" as ProviderType, icon: Shield, label: "مراجع حكومي", desc: "إنجاز المعاملات الحكومية", color: "bg-orange-50 dark:bg-orange-500/10 text-orange-600 dark:text-orange-400", borderActive: "border-orange-200 dark:border-orange-500/20 bg-orange-50 dark:bg-orange-500/10" },
    { id: "arbitrator" as ProviderType, icon: Scales, label: "محكّم", desc: "التحكيم وفض النزاعات", color: "bg-purple-50 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400", borderActive: "border-purple-200 dark:border-purple-500/20 bg-purple-50 dark:bg-purple-500/10" },
    // Owner answer ٢١٩: a lawyer account with practice_kind 'consultant' — no
    // pleading or hearings (Art. 18). Licensed in Saudi Arabia only; see
    // signupMetadata.ts for what the signup sends.
    { id: "consultant" as ProviderType, icon: Briefcase, label: "مستشار قانوني", desc: "المكتبة القانونية — دون ترافع (المادة ١٨)، وأدوات العمل بتفويض من مكتب أو محامٍ", color: "bg-teal-50 dark:bg-teal-500/10 text-teal-600 dark:text-teal-400", borderActive: "border-teal-200 dark:border-teal-500/20 bg-teal-50 dark:bg-teal-500/10" },
  ],
  en: [
    { id: "lawyer" as ProviderType, icon: Gavel, label: "Lawyer", desc: "Practice law and provide consultations", color: "bg-royal/5 text-royal", borderActive: "border-royal/30 bg-royal/5" },
    { id: "firm" as ProviderType, icon: Buildings, label: "Law Firm", desc: "Full legal office or firm", color: "bg-gold/10 text-gold-dark", borderActive: "border-gold/30 bg-gold/5" },
    { id: "notary" as ProviderType, icon: Stamp, label: "Notary", desc: "Contract and document notarization", color: "bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400", borderActive: "border-blue-200 dark:border-blue-500/20 bg-blue-50 dark:bg-blue-500/10" },
    { id: "tracker" as ProviderType, icon: Shield, label: "Gov. Agent", desc: "Complete government transactions", color: "bg-orange-50 dark:bg-orange-500/10 text-orange-600 dark:text-orange-400", borderActive: "border-orange-200 dark:border-orange-500/20 bg-orange-50 dark:bg-orange-500/10" },
    { id: "arbitrator" as ProviderType, icon: Scales, label: "Arbitrator", desc: "Arbitration and dispute resolution", color: "bg-purple-50 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400", borderActive: "border-purple-200 dark:border-purple-500/20 bg-purple-50 dark:bg-purple-500/10" },
    { id: "consultant" as ProviderType, icon: Briefcase, label: "Legal Consultant", desc: "Legal library — no court pleading (Art. 18); work tools by delegation from a firm or lawyer", color: "bg-teal-50 dark:bg-teal-500/10 text-teal-600 dark:text-teal-400", borderActive: "border-teal-200 dark:border-teal-500/20 bg-teal-50 dark:bg-teal-500/10" },
  ],
};

// Review note S2-b: one list with the lawyer's specialties editor
// (/settings «المهنة»); it lives in stableOptions.ts.
export const specializations = {
  ar: [...LAWYER_SPECIALTIES_AR],
  en: [...LAWYER_SPECIALTIES_EN],
};

/**
 * LIVE-03 (batch l18): step 4 no longer reads a fixed three-card list for all
 * six roles. The paid cards are the price book's plans for the role
 * (src/lib/pricing/signupPlan.ts), named and described as /pricing describes
 * them; only the free card is written here, per role. Its promise is what the
 * free account gets today (owner س٢١٢, src/lib/auth/officePlan.ts): the
 * profile, the point tools and 1 GB of files — cases, clients, hearings and
 * tasks are «إدارة المكتب», a paid plan.
 */
export type FreeCardText = { name: string; price: string; desc: string; features: string[] };

type FreeCardKind = "office" | "consultant" | "provider";

const FREE_CARDS: Record<"ar" | "en", Record<FreeCardKind, FreeCardText>> = {
  ar: {
    office: {
      name: "الحساب المجاني",
      price: "مجاني",
      desc: "ابدأ مجانًا؛ إدارة المكتب (القضايا والموكّلون والجلسات) ضمن الباقات المدفوعة",
      features: ["الملف المهني", "أدوات الذكاء الاصطناعي بالنقاط من حزم الشحن", "مساحة ١ جيجابايت لحفظ ملفاتك"],
    },
    consultant: {
      name: "الحساب المجاني",
      price: "مجاني",
      desc: "ابدأ مجانًا، واشترك في باقة المستشار المستقل متى شئت",
      features: ["الملف المهني", "أدوات الذكاء الاصطناعي بالنقاط من حزم الشحن"],
    },
    provider: {
      name: "الحساب المجاني",
      price: "مجاني",
      desc: "حسابك مجاني الآن، والباقات المدفوعة لنوع حسابك قيد التفعيل",
      features: ["الملف المهني", "أدوات الذكاء الاصطناعي بالنقاط من حزم الشحن"],
    },
  },
  en: {
    office: {
      name: "Free account",
      price: "Free",
      desc: "Start free; office management (cases, clients and hearings) comes with the paid plans",
      features: ["Professional profile", "AI tools paid in points from top-ups", "1 GB for your files"],
    },
    consultant: {
      name: "Free account",
      price: "Free",
      desc: "Start free, and subscribe to the independent consultant plan whenever you like",
      features: ["Professional profile", "AI tools paid in points from top-ups"],
    },
    provider: {
      name: "Free account",
      price: "Free",
      desc: "Your account is free for now; paid plans for your account type are being activated",
      features: ["Professional profile", "AI tools paid in points from top-ups"],
    },
  },
};

export function freeCardFor(providerType: ProviderType, isAr: boolean): FreeCardText {
  const kind: FreeCardKind =
    providerType === "lawyer" || providerType === "firm" ? "office" : providerType === "consultant" ? "consultant" : "provider";
  return FREE_CARDS[isAr ? "ar" : "en"][kind];
}
