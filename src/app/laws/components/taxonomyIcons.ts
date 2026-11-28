/**
 * taxonomyIcons — the icons a legal section (src/constants/taxonomies.ts
 * `iconName`) is drawn with in /laws, imported by name (batch seo1): looking
 * an icon up on the whole `@phosphor-icons/react` namespace ships every icon
 * in every weight to the browser.
 *
 * Every `iconName` in LEGAL_TAXONOMY must be a key here
 * (taxonomyIcons.test.ts); an unknown or missing name — a section added in
 * the database later — draws DEFAULT_TAXONOMY_ICON instead of nothing.
 */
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
  type Icon,
} from "@phosphor-icons/react";

export const DEFAULT_TAXONOMY_ICON: Icon = BookOpen;

export const TAXONOMY_ICONS: Readonly<Record<string, Icon>> = {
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
  // No «HandshakeSimple» icon exists; the name looked up on the namespace drew the default.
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
};

/** The icon for a section's `iconName`; the default for an unknown or empty name. */
export function taxonomyIcon(iconName: string | null | undefined): Icon {
  const name = String(iconName ?? "");
  return Object.prototype.hasOwnProperty.call(TAXONOMY_ICONS, name) ? TAXONOMY_ICONS[name] : DEFAULT_TAXONOMY_ICON;
}
