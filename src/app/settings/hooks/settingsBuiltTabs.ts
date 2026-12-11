/**
 * Owner question ح٢٢ (package v3, 11 Dec 2026): «إخفاء تبويبات الإعدادات غير
 * المبنية». /settings shows a tab only when its panel does real work for this
 * account type — reads or saves the account's data, or opens the page where
 * that data is kept. A panel that only says the feature is not there yet is
 * hidden until it is built.
 *
 * Built, by panel (src/app/settings/components/tabs/):
 *   - delegation — corporate only: links the company's delegation register
 *     (/dashboard/business/delegations). Every other type reads «تفويض
 *     الصلاحيات غير متاح بعد».
 *   - team — firm and corporate only: reads firm_members / business_members.
 *     Every other type reads «إدارة الفريق غير متاحة لهذا النوع من الحسابات».
 *   - signature — lawyer and firm only: links the vault's letterhead, stamp
 *     and signature. A provider (notary) reads «رفع التوقيع أو الختم غير متاح».
 *   - profession — lawyer only: reads and saves lawyer_profiles. A provider
 *     reads «إعدادات المهنة متاحة لحسابات المحامين فقط».
 *   - compliance, referral, invoice — for nobody yet: «محرك الامتثال غير متاح
 *     بعد»، «برنامج الإحالة غير مفعَّل حالياً»، and invoice fields that save
 *     nothing («— قريباً»).
 * Every other tab is built. When one of these panels gets its backend, change
 * this file in the same commit.
 *
 * The role policy (getSettingsRolePolicy) still says what a role MAY have;
 * this only drops what is not built. A `?tab=` link to a hidden tab falls back
 * to the first shown tab with the refusal line (settingsActiveTab.ts).
 *
 * Pure, no imports: `npm run test:unit` loads it directly.
 */

const BUILT_FOR: Readonly<Record<string, readonly string[]>> = Object.freeze({
  delegation: ["corporate"],
  team: ["firm", "corporate"],
  signature: ["lawyer", "firm"],
  profession: ["lawyer"],
  compliance: [],
  referral: [],
  invoice: [],
});

/** Is this settings tab built for this account type? */
export function isSettingsTabBuilt(tabId: string, userType: string | null | undefined): boolean {
  if (!Object.prototype.hasOwnProperty.call(BUILT_FOR, tabId)) return true;
  return BUILT_FOR[tabId].includes(userType ?? "");
}

/** The role's tabs, in order, without the ones not built for this account type. */
export function builtSettingsTabs<T extends string>(tabIds: readonly T[], userType: string | null | undefined): T[] {
  return tabIds.filter((id) => isSettingsTabBuilt(id, userType));
}
