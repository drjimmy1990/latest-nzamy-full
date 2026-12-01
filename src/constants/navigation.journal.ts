/**
 * navigation.journal.ts — where «المجلة التشريعية» appears in the menus
 * (batch l21-journal; library/journal delivery 30 Nov §1.5). Pure, applied at
 * run time ONLY while the journal switch is on (GET /api/v1/journal/status);
 * off, loading or a failed read → every menu exactly as written.
 *
 *   1. the top bar: a link «المجلة التشريعية» right after «المكتبة
 *      القانونية» in every drop-down that lists the library
 *      (withJournalNavLink);
 *   2. the lawyer and business menus: the row «المجلة التشريعية» (/journal)
 *      takes the place of «راصد التشريعات» (/ai/monitor) — the lawyer's row
 *      is replaced where it stands; the business menu had no monitor row, so
 *      the journal row is added to its «الخدمات القانونية» group
 *      (withJournalMenuRow). /journal opens on two tabs, «العدد الشهري» and
 *      «الراصد المباشر» (JournalTabs), and /ai/monitor + /ai/corp/monitor
 *      stay, free, as before.
 *   Other menus (the firm's included) are left as they are.
 *
 * Relative imports only, so `node --test` loads it.
 */
import type { NavItem, SidebarGroup, SidebarItem } from "./navigation.types.ts";

export const JOURNAL_HREF = "/journal";
export const JOURNAL_LABEL_AR = "المجلة التشريعية";
export const JOURNAL_LABEL_EN = "Legislative Journal";
/** The monitor rows the journal row replaces. */
export const MONITOR_HREFS: readonly string[] = Object.freeze(["/ai/monitor", "/ai/corp/monitor"]);

const NAV_LINK: NavItem = Object.freeze({ label: JOURNAL_LABEL_AR, labelEn: JOURNAL_LABEL_EN, href: JOURNAL_HREF, icon: "Article" });
const MENU_ROW: SidebarItem = Object.freeze({ label: JOURNAL_LABEL_AR, labelEn: JOURNAL_LABEL_EN, href: JOURNAL_HREF, icon: "Article" });

/** The top bar with the journal link after every «/laws» child of a drop-down. */
export function withJournalNavLink(nav: readonly NavItem[], enabled: boolean): NavItem[] {
  if (!enabled) return [...nav];
  const walk = (items: readonly NavItem[]): NavItem[] => {
    if (items.some((i) => i.href === JOURNAL_HREF)) return items.map((i) => (i.children ? { ...i, children: walk(i.children) } : i));
    const out: NavItem[] = [];
    for (const i of items) {
      out.push(i.children ? { ...i, children: walk(i.children) } : i);
      if (i.href === "/laws" && !i.children) out.push({ ...NAV_LINK });
    }
    return out;
  };
  // Only inside drop-downs: a top-level «/laws» link stays alone in the bar.
  return nav.map((top) => (top.children ? { ...top, children: walk(top.children) } : top));
}

/** The account types whose menu carries the journal row (owner: «للمحامي والمنشأة»). */
export function journalMenuAudience(userType: string | null | undefined): "lawyer" | "corporate" | null {
  return userType === "lawyer" ? "lawyer" : userType === "corporate" ? "corporate" : null;
}

/**
 * The menu with «المجلة التشريعية» in place of «راصد التشريعات» (lawyer), or
 * added to «الخدمات القانونية» (business). Never twice; nothing when off.
 */
export function withJournalMenuRow(groups: SidebarGroup[], enabled: boolean, userType: string | null | undefined): SidebarGroup[] {
  const audience = journalMenuAudience(userType);
  if (!enabled || !audience) return groups;
  const hasRow = groups.some((g) => g.items.some((i) => i.href === JOURNAL_HREF));
  if (hasRow) return groups;
  let replaced = false;
  const swapped = groups.map((g) => ({
    ...g,
    items: g.items.map((i) => {
      if (!replaced && MONITOR_HREFS.includes(i.href)) {
        replaced = true;
        return { ...MENU_ROW, ...(i.divider ? { divider: true } : {}) };
      }
      return i;
    }),
  }));
  if (replaced || audience !== "corporate") return replaced ? swapped : groups;
  const at = groups.findIndex((g) => g.title === "الخدمات القانونية");
  if (at === -1) return groups;
  return groups.map((g, i) => (i === at ? { ...g, items: [...g.items, { ...MENU_ROW }] } : g));
}

/** The «الراصد المباشر» tab's page for this account (the business account has its own). */
export function liveMonitorHref(userType: string | null | undefined): string {
  return userType === "corporate" ? "/ai/corp/monitor" : "/ai/monitor";
}
