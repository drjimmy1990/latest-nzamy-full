/**
 * taxonomyIcons.ts — LEGAL_TAXONOMY's icon names (LawCategory.iconName in
 * src/constants/taxonomies.ts) mapped to the icons themselves.
 *
 * The names are strings, so screens used to look them up on the whole icon
 * package (`import * as`), which bundled every icon of the package. This
 * explicit map holds only the icons the taxonomy names, and an unknown or
 * missing name (a new category, a name from the database) gets BookOpen —
 * the icon those screens already fell back to.
 *
 * Users: the consultation specialty list (src/components/consultation/
 * constants.ts) and the library's category tabs (src/constants/
 * lawsLibraryData.ts). taxonomyIcons.test.ts fails when taxonomies.ts names
 * an icon this map does not hold.
 *
 * No JSX and relative imports only, so `node --test` loads it.
 */
import type { Icon } from "@phosphor-icons/react";
import {
  AirplaneTilt,
  Bank,
  BookOpen,
  Briefcase,
  Buildings,
  Calculator,
  City,
  CurrencyCircleDollar,
  Factory,
  FirstAid,
  Gavel,
  Globe,
  GlobeHemisphereWest,
  GraduationCap,
  HandHeart,
  Handshake,
  House,
  Lightbulb,
  Lightning,
  Megaphone,
  Mosque,
  PersonSimpleRun,
  Plant,
  Scales,
  Scroll,
  ShieldCheck,
  ShieldStar,
  Star,
  TrendUp,
  Truck,
  Users,
} from "@phosphor-icons/react";

export const TAXONOMY_ICON_FALLBACK: Icon = BookOpen;

export const TAXONOMY_ICONS: Readonly<Record<string, Icon>> = Object.freeze({
  AirplaneTilt,
  Bank,
  BookOpen,
  Briefcase,
  Buildings,
  Calculator,
  City,
  CurrencyCircleDollar,
  Factory,
  FirstAid,
  Gavel,
  Globe,
  GlobeHemisphereWest,
  GraduationCap,
  HandHeart,
  // The icon package has no «HandshakeSimple»; the taxonomy's name is kept
  // and shown with the package's handshake.
  HandshakeSimple: Handshake,
  House,
  Lightbulb,
  Lightning,
  Megaphone,
  Mosque,
  PersonSimpleRun,
  Plant,
  Scales,
  Scroll,
  ShieldCheck,
  ShieldStar,
  Star,
  TrendUp,
  Truck,
  Users,
});

/** The icon for a taxonomy icon name: the mapped one, or BookOpen. */
export function taxonomyIcon(name: string | null | undefined): Icon {
  if (!name || !Object.prototype.hasOwnProperty.call(TAXONOMY_ICONS, name)) return TAXONOMY_ICON_FALLBACK;
  return TAXONOMY_ICONS[name];
}
