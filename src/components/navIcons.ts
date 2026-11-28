/**
 * navIcons.ts — the navbar's icon names (NavItem.icon in
 * src/constants/navigation.navbar.ts) mapped to the icons themselves.
 *
 * The names are plain strings in the nav constants, so the navbar used to
 * look them up on the whole icon package (`import * as`), which put every
 * icon of the package, in every weight, into the bundle of every page. This
 * explicit map ships only the icons the navbar really shows.
 *
 * A name missing here falls back to NAV_ICON_FALLBACK instead of rendering
 * nothing; navIcons.test.ts fails when navigation.navbar.ts names an icon
 * this map does not hold.
 *
 * No JSX and relative imports only, so `node --test` loads it.
 */
import type { Icon } from "@phosphor-icons/react";
import {
  ArrowLeft,
  Article,
  BookOpen,
  BookmarksSimple,
  Brain,
  Buildings,
  ChartBar,
  ChatCircle,
  ChatCircleDots,
  ChatDots,
  Circle,
  ClipboardText,
  Clock,
  Database,
  Envelope,
  FileArrowUp,
  FileText,
  FileX,
  Gavel,
  Gear,
  GraduationCap,
  Lightbulb,
  MagnifyingGlass,
  Money,
  PencilSimple,
  PlayCircle,
  Robot,
  ShieldCheck,
  Stamp,
  Storefront,
  Sword,
  TrademarkRegistered,
  User,
  UserCircle,
  Users,
} from "@phosphor-icons/react";

export const NAV_ICON_FALLBACK: Icon = Circle;

export const NAV_ICONS: Readonly<Record<string, Icon>> = Object.freeze({
  ArrowLeft,
  Article,
  BookOpen,
  BookmarksSimple,
  Brain,
  Buildings,
  ChartBar,
  ChatCircle,
  ChatCircleDots,
  ChatDots,
  ClipboardText,
  Clock,
  Database,
  Envelope,
  FileArrowUp,
  FileText,
  // The icon package has no «FileWarning»; the nav constant's name is kept
  // and shown with the nearest file icon.
  FileWarning: FileX,
  Gavel,
  Gear,
  GraduationCap,
  Lightbulb,
  MagnifyingGlass,
  Money,
  PencilSimple,
  PlayCircle,
  Robot,
  ShieldCheck,
  Stamp,
  Storefront,
  Sword,
  TrademarkRegistered,
  User,
  UserCircle,
  Users,
});

/** The icon for a nav name: the mapped one, or the neutral fallback. */
export function navIcon(name: string): Icon {
  return Object.prototype.hasOwnProperty.call(NAV_ICONS, name) ? NAV_ICONS[name] : NAV_ICON_FALLBACK;
}
