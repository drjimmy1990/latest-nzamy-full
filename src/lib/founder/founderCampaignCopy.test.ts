/**
 * The founder campaign's materials must not carry the phrases the owner
 * removed on 17 Nov 2026 (TEST-PLAN أ.4–5, README «محذوف»): the Najiz
 * illustrated index, the library's old «251», the academy, «مستشار» as a
 * product word, the absolute «لن يتكرر أبداً», and the prototype's
 * «عيّنة توضيحية» / preview bar. Comments are stripped first — only what
 * can reach the page counts.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(tsx?|css)$/.test(name) && !/\.test\.ts$/.test(name) ? [p] : [];
  });
}

const CAMPAIGN_FILES = [
  ...files(join(SRC, "app", "founder")),
  ...files(join(SRC, "app", "founder-terms")),
  ...files(join(SRC, "lib", "founder")),
  join(SRC, "app", "dashboard", "lawyer", "_components", "FounderCampaignNotice.tsx"),
];

// Owner v9 (16 Dec 2026, file 10 §3): the company founder page names «مستشار مرخّص», a person at the
// company, never a product — that one rule does not apply to the client / company founder pages.
const PLAN_PAGES = /[\\/]founder[\\/](client|business)[\\/]|FounderPlan(Landing|Join)\.tsx$/;
const appliesTo = (path: string, what: string) => !(what === "«مستشار» as a product word" && PLAN_PAGES.test(path));

function code(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'\\])\/\/.*$/gm, "$1")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
}

const BANNED: Array<[RegExp, string]> = [
  [/الفهرس المصو[ّ]?ر لناجز/, "the Najiz illustrated index"],
  [/(?<![0-9])251(?![0-9])|٢٥١/, "the library's old 251"],
  [/الأكاديمية|أكاديمية/, "the academy"],
  [/مستشار/, "«مستشار» as a product word"],
  [/لن يتكرر أبد/, "an absolute «never again»"],
  [/توضيحي|توضيحية/, "a prototype «illustrative» label"],
  [/className="dev"|class="dev"/, "the prototype's preview bar"],
  [/25\s*يناير|٢٥\s*يناير|2027-01/, "the superseded end date"],
  // l20 (LAWYER30 spec v3.4 §7.2 item ٢): only «شارة المحامي المؤسس وأولوية التحديثات»
  [/غرفة خاصة|غرفة نقاش/, "a «private room»"],
  // l20 (§7.2 item ١): the «independent output» / «tool of your choice» is gone from the offer
  [/مخرج مستقل|المخرج المستقل|أداة متخصصة باختيارك|الأداة المتخصصة/, "the independent output"],
];

test("campaign files exist", () => {
  assert.ok(CAMPAIGN_FILES.length >= 10, CAMPAIGN_FILES.join("\n"));
});

test("no removed phrase reaches the founder campaign pages", () => {
  for (const path of CAMPAIGN_FILES) {
    const text = code(path);
    for (const [re, what] of BANNED) {
      if (appliesTo(path, what)) assert.doesNotMatch(text, re, `${path}: ${what}`);
    }
  }
});

test("the landing page keeps the owner's required lines", () => {
  const page = code(join(SRC, "app", "founder", "page.tsx"));
  for (const s of ["ستة أعمال قضائية كاملة بالصائغ القانوني", "FOUNDER_ADVOCATE_ONLY_LINE", "FOUNDER_ONCE_LINE", "<s ", "LibraryGifs", "SampleMemos"]) {
    assert.ok(page.includes(s), s);
  }
  assert.doesNotMatch(page, /<Navbar|<Footer/, "the site-wide navbar/footer name removed products");
});

test("owner 17 Nov (١٢، ١٥، ١٧، ١٨) + l9 (register 14 items 16 / 48 / 62 / 63) + l20 (L20-02 / ٢٤٥, spec v3.4 §7): the library year with no points condition, the 100 founding points, the 14-day refund, «ساعات لا أيام»", () => {
  const page = code(join(SRC, "app", "founder", "page.tsx"));
  for (const s of [
    // R63's h2, with L20-02's rule (no points condition on reading)
    "مكتبة قانونية ضخمة مفتوحة لسنة كاملة دون شرط رصيد نقاط، تغذّي الصائغ بالنص ولائحته",
    "<li>١٠٠ نقطة تأسيسية لمساعد المكتبة الذكي.</li>",
    "والشحن لا يجدّد السنة",
    "مفتوحة لك طوال سنة العضوية دون أي شرط على رصيد النقاط",
    "والسؤال الواحد عليه يخصم ٥ نقاط، ويقف المساعد إذا قلّ رصيدك عن كلفة السؤال",
    // spec v3.4 §7.2 item ٣: the owner's line, and the stand-alone prices from the book
    "خصم ١٥٪ مدى الحياة ما دامت باقتك سارية (أو الخصم الأكبر)",
    "founderSavings()",
    "founderStandaloneGroups()",
    // spec v3.4 §7.1 (kept video, new caption)
    "باقة المحامي المؤسس في ٣ دقائق — اضغط للتشغيل",
    "نعم، خلال ١٤ يوماً من الشراء إن لم تستخدم أي ميزة ذكاء اصطناعي في الباقة ولم تقرأ أكثر من ٥ ملفات نصاً كاملاً في المكتبة، ولا يمنع الاسترداد تصفح المكتبة في هذه الحدود، ويُردّ المبلغ كاملاً شاملاً الضريبة، وفق",
    "خصم المؤسس ١٥٪ على شحنات النقاط وعلى أي باقة",
    // owner v10 (19 Dec 2026, A 4.7): the card says the terms' rule for the packs
    "ولشحنات النقاط: خصم ١٠٪ مع نقاطها الإضافية، أو خصم ١٥٪ دونها إذا لم تزد قيمتها عليه",
    "في ساعات لا في أيام",
  ]) {
    assert.ok(page.includes(s), s);
  }
  // l20 (L20-02): the 50-point gate on reading is gone from every line of the page.
  // Negative control: the base page fails here (h2, FAQ and join card all said it).
  assert.doesNotMatch(page, /ألا ينزل رصيدك عن|بلوغ رصيدك ٥٠|50 نقطة/);
  assert.doesNotMatch(page, /أو نقاط إضافية/, "the bonus points do come with the 10 %");
  // the saving is computed, never typed: no hand-written 75 / 85 percent
  assert.doesNotMatch(page, /٧٥٪|٨٥٪/);
  // l9: the old «always open» and «top-ups only» lines are gone; R62: no «other tool» output on the page
  assert.doesNotMatch(page, /وتبقى المكتبة مفتوحة طوال السنة|شحنات النقاط وحدها|مخرج مستقل|ToolsShowcase/);
  assert.doesNotMatch(page, /٣٦٥ يوماً/, "the library is a year from activation, not a fixed 365 days");
  // the refund answer links item ٧ of the terms page; so does the footer's «سياسة الاسترداد» (file 09 أ-11)
  assert.match(page, /وفق\{" "\}\s*<Link href=\{FOUNDER_TERMS_REFUND_PATH\}/);
  assert.match(page, /<Link href=\{FOUNDER_TERMS_REFUND_PATH\} className="hover:text-\[#E6CD8E\]">\s*سياسة الاسترداد/);
  assert.doesNotMatch(page, /خدمات الباقة/, "the old refund wording the owner fixed on 18 Nov");
  assert.doesNotMatch(page, /المرخّص للترافع/, "file 09 أ-9: «للمحامي المرخص فقط»");
});

test("V16: the promo sits right after the hero, with a poster, controls, no autoplay, loaded only on play", () => {
  const page = code(join(SRC, "app", "founder", "page.tsx"));
  const video = page.slice(page.indexOf("<video"), page.indexOf("</video>"));
  assert.ok(video.length > 0, "a <video> element");
  assert.ok(page.indexOf("<video") > page.indexOf('id="founder-h1"') && page.indexOf("<video") < page.indexOf('id="samples"'), "after the hero, before the samples");
  for (const s of ["controls", 'preload="none"', "playsInline", "poster={PROMO_POSTER_SRC}"]) assert.ok(video.includes(s), s);
  assert.doesNotMatch(video, /autoPlay|autoplay/);
  // l21 (user decision 1 Dec 2026): the owner's 16:9 file and its poster replace the l20 9:16 cut
  // (which stays in public/, unused, for links already sent). l23: the clean v6 under new names.
  assert.match(page, /const PROMO_VIDEO_SRC = "\/media\/founder\/founder-promo-v6-16x9-720p\.mp4";/);
  assert.match(page, /const PROMO_POSTER_SRC = "\/media\/founder\/founder-video-poster-v6-16x9\.jpg";/);
  assert.ok(video.includes("aspect-video") && video.includes("width={1280}") && video.includes("height={720}"), "a 16:9 frame");
  assert.match(page, /<figcaption/);
  for (const f of ["founder-promo-v6-16x9-720p.mp4", "founder-video-poster-v6-16x9.jpg", "founder-promo-9x16-720p.mp4", "founder-video-poster-9x16.jpg"]) {
    const size = statSync(join(SRC, "..", "public", "media", "founder", f)).size;
    // A web copy, never the 139 MB master: a 3.5-minute 720p file fits under 15 MB.
    assert.ok(size > 10_000 && size < 15_000_000, `${f}: ${size} bytes`);
  }
});
