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
