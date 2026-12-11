import type { Metadata, Viewport } from "next";
import { Cairo, IBM_Plex_Sans_Arabic } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import ThemeProvider from "@/components/ThemeProvider";
import FloatingButtons from "@/components/FloatingButtons";
import SiteAssistantWidget from "@/components/chatbot/SiteAssistantWidget";
import AnalyticsConsent from "@/components/analytics/AnalyticsConsent";
import LibraryChallengeHost from "@/components/library/LibraryChallengeHost";
import SessionIdleGuard from "@/components/auth/SessionIdleGuard";
import LatinDigitsEverywhere from "@/components/forms/LatinDigitsEverywhere";
import PhoneGateRedirect from "@/components/auth/PhoneGateRedirect";
import SiteJsonLd from "@/components/seo/SiteJsonLd";
import { densityInitSnippet } from "@/lib/density";

// Self-hosted via next/font (no runtime request to fonts.googleapis.com).
// Weights match the previous Google Fonts CSS2 <link> exactly so rendering
// is identical; variables are consumed by the --font-* tokens in globals.css.
// `subsets` names only what is PRELOADED (next/font still declares and serves
// every subset by unicode-range): the Arabic files of the two Arabic families
// are fetched up front, Latin ones when a page first uses them.
const cairo = Cairo({
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700", "800", "900"],
  display: "swap",
  variable: "--font-cairo",
});

const ibmPlexSansArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["300", "400", "500", "600", "700"],
  display: "swap",
  variable: "--font-ibm-plex-sans-arabic",
});

// JetBrains Mono ships from the repo (latin subset, variable 400–700, OFL):
// on 2026-11-14 Google Fonts began answering the production server with
// /l/font?kit= URLs that Turbopack's next/font/google cannot resolve, which
// failed every deploy build. Not preloaded: it only sets code snippets.
const jetbrainsMono = localFont({
  src: "./fonts/JetBrainsMono-latin-var.woff2",
  weight: "400 700",
  style: "normal",
  display: "swap",
  preload: false,
  variable: "--font-jetbrains-mono",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0B3D2E",
};

export const metadata: Metadata = {
  title: "نظامي - المنصة القانونية الذكية في السعودية",
  description:
    "المنصة القانونية الذكية في السعودية: استشارات، عقود، تمثيل قضائي، توثيق، وذكاء اصطناعي قانوني متقدم.",
  // No `manifest` here: src/app/manifest.ts serves /manifest.webmanifest and
  // Next links it from every page (L-13). public/manifest.json stays for sw.js.
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "نظامي",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon.png", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
    shortcut: "/icon.svg",
  },
  openGraph: {
    title: "نظامي - المنصة القانونية الذكية في السعودية",
    description:
      "استشارات قانونية فورية، صياغة عقود بالذكاء الاصطناعي، وتمثيل قضائي في منصة واحدة.",
    // No `url` here: a page without its own openGraph would inherit the home
    // page's address as its og:url. Each page states its own (buildMetadata).
    siteName: "نظامي",
    locale: "ar_SA",
    type: "website",
    images: [
      {
        url: "https://nezamy.sa/og-image.png",
        width: 1200,
        height: 630,
        alt: "نظامي - المنصة القانونية الذكية في السعودية",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "نظامي - المنصة القانونية الذكية في السعودية",
    description:
      "استشارات قانونية فورية، صياغة عقود بالذكاء الاصطناعي، وتمثيل قضائي في منصة واحدة.",
  },
};

// Display density (T28-31; default 75 since the owner's Q153 answer). The
// resolved value goes onto <html data-density> here, before first paint, so
// the page never flashes at another size first; globals.css turns 85/75 into
// `zoom` (desktop only). The snippet is built in src/lib/density.ts from the
// same constants as resolveStoredDensity() — density.test.ts runs it against a
// fake storage to prove the two agree. The attribute is deliberately NOT in the
// <html> JSX below: a server re-render would put the server's value back over
// the user's.
const themeInitScript = `
(function () {
  try {
    var theme = localStorage.getItem("nezamy-theme") || "dark";
    var lang = localStorage.getItem("nezamy-lang") || "ar";
    if (theme !== "light" && theme !== "dark") theme = "dark";
    if (lang !== "ar" && lang !== "en") lang = "ar";
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.style.colorScheme = theme;
  } catch (error) {
    document.documentElement.classList.add("dark");
    document.documentElement.lang = "ar";
    document.documentElement.dir = "rtl";
    document.documentElement.style.colorScheme = "dark";
  }
${densityInitSnippet()}
})();
`;

const serviceWorkerRegisterScript = `
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("/sw.js").catch(function () {});
  });
}
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="ar"
      dir="rtl"
      suppressHydrationWarning
      className={`${cairo.variable} ${ibmPlexSansArabic.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <script dangerouslySetInnerHTML={{ __html: serviceWorkerRegisterScript }} />
      </head>
      <body className="antialiased" suppressHydrationWarning>
        {/* «تخطَّ», not «تخطى».
            This is an imperative addressed to the reader, and the imperative of
            «تخطّى» drops the final alif: «تخطَّ». «تخطى» is the past tense — the
            link was telling the user that somebody skipped, in the one string
            a screen-reader announces first on every page in the product.
            It is also the string the owner's FOUC screenshot (shot 17) rendered
            unstyled and therefore visible, which is how it got read at all. */}
        <a href="#main-content" className="skip-to-content">
          تخطَّ إلى المحتوى الرئيسي
        </a>
        <SiteJsonLd />{/* seo1: the site's Organization + WebSite JSON-LD, static (src/lib/publicSeo/siteSchema.ts) */}
        <ThemeProvider>
          <main id="main-content">{children}</main>
          <FloatingButtons />
          {/* O20 / A21 (l11-misc): «مساعد نظامي» — behind the site_assistant switch; draws nothing until GET /api/v1/chatbot says on. */}
          <SiteAssistantWidget />
          {/* Visitor analytics: nothing without the env ids and the visitor's consent (src/lib/analytics/analytics.ts). */}
          <AnalyticsConsent />
          {/* Owner item 2 (l8): the library's human check — wraps library API fetches only. */}
          <LibraryChallengeHost />
          {/* T5 (l11): the idle sign-out the user chose in Settings → Security (nothing when unset). */}
          <SessionIdleGuard />
          {/* File 10 ب24 (l12): Arabic-Indic digits typed in any number field become Latin. */}
          <LatinDigitsEverywhere />
          {/* Batch l15: a 403 «phone_unverified» from /api/v1 on any page → /verify-phone (nothing for anyone else). */}
          <PhoneGateRedirect />
        </ThemeProvider>
      </body>
    </html>
  );
}
