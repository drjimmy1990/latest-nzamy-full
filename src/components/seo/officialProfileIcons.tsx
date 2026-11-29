import {
  Globe,
  InstagramLogo,
  LinkedinLogo,
  SnapchatLogo,
  TiktokLogo,
  XLogo,
  YoutubeLogo,
  type Icon,
} from "@phosphor-icons/react";
import type { OfficialProfilePlatform } from "@/lib/publicSeo/officialProfiles";

/**
 * The icon of each official account (owner ٢٥٨, /contact «تابعنا على»).
 * Typed over every platform, so a new platform without an icon fails tsc;
 * officialProfileIcon() falls back to Globe for any other name (the list
 * comes from the network).
 */
export const OFFICIAL_PROFILE_ICONS: Readonly<Record<OfficialProfilePlatform, Icon>> = {
  linkedin: LinkedinLogo,
  youtube: YoutubeLogo,
  x: XLogo,
  instagram: InstagramLogo,
  tiktok: TiktokLogo,
  snapchat: SnapchatLogo,
  wikidata: Globe,
};

export const OFFICIAL_PROFILE_FALLBACK_ICON: Icon = Globe;

export function officialProfileIcon(platform: string): Icon {
  return (OFFICIAL_PROFILE_ICONS as Record<string, Icon | undefined>)[platform] ?? OFFICIAL_PROFILE_FALLBACK_ICON;
}
