/**
 * directoryStatus.test.ts — owner q٦٥ (batch l27, 6 Dec 2026): the two public
 * lawyer directory pages, /dashboard/client/find-lawyer and /lawyers/browse,
 * are closed for now with a clear message («دليل المحامين قيد التجهيز») and a
 * way on — back, or request a service. A lawyer's own profile link,
 * /lawyers/[slug], stays open and unchanged; nothing is put in
 * src/app/lawyers/layout.tsx (a redirect there once closed every profile).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/lawyers/directoryStatus.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LAWYER_DIRECTORY_CLOSED_DESCRIPTION_AR,
  LAWYER_DIRECTORY_CLOSED_TITLE_AR,
  PUBLIC_LAWYER_DIRECTORY_OPEN,
} from "./directoryStatus.ts";

const root = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8").replace(/\r\n/g, "\n");

test("the switch and the message", () => {
  assert.equal(PUBLIC_LAWYER_DIRECTORY_OPEN, false, "closed for now (owner q٦٥)");
  assert.equal(LAWYER_DIRECTORY_CLOSED_TITLE_AR, "دليل المحامين قيد التجهيز");
  assert.match(LAWYER_DIRECTORY_CLOSED_DESCRIPTION_AR, /رابط ملفه/, "a lawyer's shared profile link still works");
  assert.match(LAWYER_DIRECTORY_CLOSED_DESCRIPTION_AR, /اطلب|طلب/);
});

test("the closed screen: an optional second action and a back label, the old use unchanged", () => {
  const ui = read("src/components/ui/DashboardComingSoon.tsx");
  assert.match(ui, /action\?: \{ href: string; label: string \};/);
  assert.match(ui, /backLabel\?: string;/);
  assert.match(ui, /\{backLabel \?\? "العودة"\}/, "the default label is the old one");
});

test("/dashboard/client/find-lawyer: the closed screen while the switch is off; the directory kept behind it", () => {
  const page = read("src/app/dashboard/client/find-lawyer/page.tsx");
  const gate = page.slice(page.indexOf("export default function FindLawyerPage()"));
  assert.match(gate, /^export default function FindLawyerPage\(\) \{\n {2}if \(!PUBLIC_LAWYER_DIRECTORY_OPEN\) \{\n {4}return \(\n {6}<DashboardComingSoon/, "no hook before the gate");
  assert.match(gate, /title=\{LAWYER_DIRECTORY_CLOSED_TITLE_AR\}/);
  assert.match(gate, /backHref="\/dashboard\/client"/);
  assert.match(gate, /action=\{\{ href: "\/dashboard\/client\/services", label: "اطلب خدمة" \}\}/);
  assert.match(gate, /return <FindLawyerDirectory \/>;/);
  assert.match(page, /\nfunction FindLawyerDirectory\(\) \{/, "the directory itself, unchanged, for the day it opens");
  // its profile redirect stays: /dashboard/client/find-lawyer/<id> → /lawyers/<id>
  assert.match(read("src/app/dashboard/client/find-lawyer/[id]/page.tsx"), /redirect\(/);
});

test("/lawyers/browse: the closed screen (noindex) instead of the redirect; /lawyers/[slug] and the /lawyers layout untouched", () => {
  const layout = read("src/app/lawyers/browse/layout.tsx");
  assert.match(layout, /import \{[^}]*PUBLIC_LAWYER_DIRECTORY_OPEN[^}]*\} from "@\/lib\/lawyers\/directoryStatus";/);
  const closedAt = layout.indexOf("if (!PUBLIC_LAWYER_DIRECTORY_OPEN) {");
  const betaAt = layout.indexOf("if (BETA_MONOPOLY_MODE) redirect(");
  assert.ok(closedAt > -1 && (betaAt === -1 || closedAt < betaAt), "the message comes before any redirect");
  assert.match(layout, /<DashboardComingSoon[\s\S]*?title=\{LAWYER_DIRECTORY_CLOSED_TITLE_AR\}/);
  assert.match(layout, /backHref="\/"/);
  assert.match(layout, /action=\{\{ href: "\/services", label: "اطلب خدمة قانونية" \}\}/, "a target a visitor can open");
  assert.match(layout, /<Navbar \/>/);
  assert.match(layout, /robots: \{ index: false, follow: true \}/);

  const lawyersLayout = read("src/app/lawyers/layout.tsx");
  assert.doesNotMatch(lawyersLayout, /redirect\(|PUBLIC_LAWYER_DIRECTORY_OPEN|DashboardComingSoon/);
  const slug = read("src/app/lawyers/[slug]/page.tsx");
  assert.doesNotMatch(slug, /PUBLIC_LAWYER_DIRECTORY_OPEN|قيد التجهيز/);
});

test("the sitemap drops /lawyers/browse while the directory is closed, beta or not", () => {
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /import \{ PUBLIC_LAWYER_DIRECTORY_OPEN \} from "@\/lib\/lawyers\/directoryStatus";/);
  assert.match(sitemap, /\.filter\(\(r\) => PUBLIC_LAWYER_DIRECTORY_OPEN \|\| r\.url !== "\/lawyers\/browse"\)/);
});

test("no in-app link leads into the closed directory any more", () => {
  for (const rel of [
    "src/app/ai/smart-inspector/page.tsx",
    "src/app/dashboard/client/cases/_components/NewCaseModal/ConsultTrack.tsx",
    "src/app/marketplace/page.tsx",
    "src/components/contracts/steps/draft/StepApproval.tsx",
    "src/app/dashboard/micro/page.tsx",
  ]) {
    assert.doesNotMatch(read(rel), /href=["{`]*\/dashboard\/client\/find-lawyer/, rel);
  }
  const consult = read("src/app/dashboard/client/cases/_components/NewCaseModal/ConsultTrack.tsx");
  assert.match(consult, /href="\/dashboard\/client\/consultation\/new"/);
  assert.match(consult, /اطلب استشارة الآن/);
  assert.doesNotMatch(consult, /تصفح المحامين الآن/);
  assert.match(read("src/app/ai/smart-inspector/page.tsx"), /<Link href="\/dashboard\/client\/consultation\/new"/);
  assert.match(read("src/components/contracts/steps/draft/StepApproval.tsx"), /href="\/dashboard\/client\/requests\/new\?type=contract-review"/);
  // the escalation card (individual accounts only): the case option opens the litigation services, not /lawyers
  const esc = read("src/components/EscalationFlow.tsx");
  assert.doesNotMatch(esc, /href: "\/lawyers"/);
  assert.match(esc, /href: "\/dashboard\/client\/services\?cat=legal-filing"/);
  // the QA list keeps the address, says it is closed
  assert.match(read("src/app/demo-login/page.tsx"), /href: "\/dashboard\/client\/find-lawyer",\s+icon: Gavel,\s+note: "مغلق مؤقتاً — دليل المحامين قيد التجهيز"/);
});
