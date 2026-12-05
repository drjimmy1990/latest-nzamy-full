/**
 * navigation.journal.ts — where «المجلة التشريعية» appears in the menus
 * (batch l21-journal; library/journal delivery 30 Nov §1.5). Pure, applied at
 * run time ONLY while the journal switch is on (GET /api/v1/journal/status);
 * off, loading or a failed read → every menu exactly as written.
 *
 *   1. the top bar: a link «المجلة التشريعية» right after «المكتبة
 *      القانونية» in every drop-down that lists the library
 *      (withJournalNavLink);
 *   2. the individual lawyer's and the law firm's menus ONLY (owner 1-Dec
 *      س٢٩, batch l23: «للمحامي الفرد وشركات/مكاتب المحاماة فقط»)
 *      (withJournalMenuRow):
 *      - the lawyer: the row «المجلة التشريعية» (/journal) takes the place of
 *        «راصد التشريعات» (/ai/monitor) where it stands;
 *      - the law firm (l26, owner B6: «نقل المجلة التشريعية من قسم ذكاء نظامي
 *        إلى التذييل/المعرفة»): the row is ADDED in the bottom group right
 *        after «المكتبة القانونية» (/laws), and «راصد التشريعات» stays in
 *        «ذكاء نظامي». A firm role whose menu has no /laws row gets no journal
 *        row.
 *      /journal opens on two tabs, «العدد الشهري» and «الراصد المباشر»
 *      (JournalTabs), and /ai/monitor stays, free, as before.
 *   Other menus (business / corporate, client, …) are left exactly as they are.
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

/** The account types whose menu carries the journal row (owner 1-Dec س٢٩: the lawyer and the law firm only). */
export function journalMenuAudience(userType: string | null | undefined): "lawyer" | "firm" | null {
  return userType === "lawyer" ? "lawyer" : userType === "firm" ? "firm" : null;
}

/**
 * The menu with «المجلة التشريعية»: in place of «راصد التشريعات» for the
 * lawyer; right after «/laws» for the law firm (l26). Never twice; nothing
 * when off.
 */
export function withJournalMenuRow(groups: SidebarGroup[], enabled: boolean, userType: string | null | undefined): SidebarGroup[] {
  const audience = journalMenuAudience(userType);
  if (!enabled || !audience) return groups;
  const hasRow = groups.some((g) => g.items.some((i) => i.href === JOURNAL_HREF));
  if (hasRow) return groups;
  if (audience === "firm") {
    let added = false;
    const withRow = groups.map((g) => {
      if (added) return g;
      const at = g.items.findIndex((i) => i.href === "/laws");
      if (at < 0) return g;
      added = true;
      return { ...g, items: [...g.items.slice(0, at + 1), { ...MENU_ROW }, ...g.items.slice(at + 1)] };
    });
    return added ? withRow : groups;
  }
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
  return replaced ? swapped : groups;
}

/** The «الراصد المباشر» tab's page for this account (the business account has its own). */
export function liveMonitorHref(userType: string | null | undefined): string {
  return userType === "corporate" ? "/ai/corp/monitor" : "/ai/monitor";
}
