/**
 * stableOptions.ts — L-34 (owner 11-Dec live test, «قيم ثابتة مستقلة عن
 * الترجمة، وخصوصاً سنوات الخبرة»): the provider form's pick lists keep one
 * value whatever the language on screen.
 *
 * The years-of-experience <select> and the specialty chips used the label of
 * the language on screen as the value. After an Arabic ⇄ English switch the
 * held value matched no option: the select showed «Select» while step 2
 * (step2Missing: a non-empty value) still counted it complete, and the chips
 * looked unticked — ticking them again sent both languages in
 * provider_specialties. The value is now the Arabic text — what an Arabic
 * screen has always sent, and what the sign-up trigger maps for
 * experience_years (20270106_10_years_experience_from_signup.sql, review note
 * S2-a; experienceYearsSql.test.ts pins the two together) — and only the
 * text shown follows the language.
 *
 * Pure, no imports: `node --test` loads it (stableOptions.test.ts).
 */

export interface StableOption {
  /** Sent and held in the form: the Arabic text, the same in both languages. */
  readonly value: string;
  /** Shown on an English screen. */
  readonly en: string;
}

export const EXPERIENCE_OPTIONS: readonly StableOption[] = Object.freeze([
  { value: "أقل من سنة", en: "Less than 1 year" },
  { value: "١-٣ سنوات", en: "1-3 years" },
  { value: "٣-٧ سنوات", en: "3-7 years" },
  { value: "٧-١٥ سنة", en: "7-15 years" },
  { value: "أكثر من ١٥ سنة", en: "15+ years" },
]);

/** The text an option shows on the screen's language. */
export function optionLabel(option: StableOption, isAr: boolean): string {
  return isAr ? option.value : option.en;
}

/** Two parallel lists (Arabic, English) as options: Arabic is the value. */
export function zipOptions(ar: readonly string[], en: readonly string[]): StableOption[] {
  return ar.map((value, i) => ({ value, en: en[i] ?? value }));
}

/**
 * Review note S2-b: the lawyer specialties — the sign-up chips (data.ts
 * `specializations`, Steps.tsx) and the list of the lawyer's specialties
 * editor (/settings «المهنة», ProfessionTab.tsx). One list, so a value chosen
 * at sign-up is one of the editor's own options. The Arabic text is stored in
 * lawyer_profiles.specialties.
 */
export const LAWYER_SPECIALTIES_AR: readonly string[] = Object.freeze([
  "عمالي", "تجاري", "أحوال شخصية", "جنائي", "إداري", "عقاري", "ملكية فكرية", "بنكي/مالي", "شركات", "تنفيذ",
]);
export const LAWYER_SPECIALTIES_EN: readonly string[] = Object.freeze([
  "Labor", "Commercial", "Family", "Criminal", "Administrative", "Real Estate", "IP", "Banking/Finance", "Corporate", "Enforcement",
]);

/**
 * An editor's specialty chips: the canonical list first, then every stored
 * value it does not hold (an older vocabulary, an English label), in stored
 * order, once each and as stored — so a save never drops or rewrites one.
 */
export function specialtyChoices(
  stored: readonly string[],
  canonical: readonly StableOption[] = zipOptions(LAWYER_SPECIALTIES_AR, LAWYER_SPECIALTIES_EN),
): StableOption[] {
  const out = [...canonical];
  const seen = new Set(out.map((o) => o.value));
  for (const v of stored) {
    if (typeof v !== "string" || !v.trim() || seen.has(v)) continue;
    seen.add(v);
    out.push({ value: v, en: v });
  }
  return out;
}
