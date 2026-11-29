/**
 * Owner decision ٢٦٠ (batch seo2): one profile for the blog's writer — the
 * name «أ.د. أشرف ويح», the owner's exact description, his page — whatever
 * spelling an article row stores; and a «راجعه» line only for a reviewer's
 * own name.
 *
 * Negative controls (run on the code before this batch, 5b26f220):
 *  - src/constants/authors.ts did not exist → every test here fails on import;
 *  - rowToListItem printed the row's author_name as is → the card test fails
 *    («أ.د/ أشرف عبدالرازق إبراهيم ويدح» on the card);
 *  - buildBlogPostingJsonLd had no profile → the Person had no @id/url/sameAs;
 *  - the SQL pattern was checked against the same list with
 *    supabase/tests/rls/seo2_author_unify.test.sql (its negative control:
 *    the chain without 20261211_10 → "A1 FAIL").
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/constants/authors.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  ASHRAF_WEEH,
  ASHRAF_WEEH_NAME_PATTERN,
  ASHRAF_WEEH_STORED_NAMES,
  authorProfileFor,
  isAshrafWeehName,
  resolveBlogAuthor,
  reviewerDisplayName,
} from "./authors.ts";
import { rowToListItem } from "../app/blog/_listItems.ts";
import { buildBlogPostingJsonLd } from "../lib/publicSeo/structuredData.ts";
import { buildRssXml } from "../app/blog/_rss.ts";

const HIS = [
  "أ.د/ أشرف عبدالرازق إبراهيم ويح",
  "أ.د/ أشرف عبدالرازق إبراهيم ويدح",
  "  أ.د/   أشرف  عبدالرازق إبراهيم   ويح ",
  "أ.د. أشرف ويح",
  "أشرف ويح",
  "اشرف ويح",
  "الأستاذ الدكتور / أشرف ويح",
  "د. أشرف عبد الرازق ويح",
  "أ.د/ أشرف عبدالرازق إبراهيم ويـح",
  "Ashraf Wih",
  "Dr. Ashraf Weeh",
];
const NOT_HIS = [
  "د. سارة القحطاني",
  "فريق نظامي القانوني",
  "",
  "   ",
  "أشرف محمود",
  "محمد ويحيى",
  "أشرف ويحيى",
  "أ.د/ أشرف عبدالرازق إبراهيم ويح وآخرون",
  "Ashraf Hakimi",
];

test("the profile: the owner's exact name, description, page and site", () => {
  assert.equal(ASHRAF_WEEH.nameAr, "أ.د. أشرف ويح");
  assert.equal(ASHRAF_WEEH.nameEn, "Dr. Ashraf Weeh");
  assert.equal(ASHRAF_WEEH.descriptionAr, "محامٍ مصري بدرجة نقض وأستاذ جامعي");
  assert.equal(ASHRAF_WEEH.descriptionEn, "Egyptian lawyer admitted before the Court of Cassation and university professor");
  assert.equal(ASHRAF_WEEH.slug, "ashraf-weeh");
  assert.equal(ASHRAF_WEEH.path, "/team/ashraf-weeh");
  assert.equal(ASHRAF_WEEH.url, "https://nezamy.sa/team/ashraf-weeh");
  assert.deepEqual([...ASHRAF_WEEH.sameAs], ["https://drashrafweeh.com"]);
  assert.ok(ASHRAF_WEEH_STORED_NAMES.includes(ASHRAF_WEEH.nameAr));
  for (const n of ASHRAF_WEEH_STORED_NAMES) assert.ok(isAshrafWeehName(n), n);
});

test("his stored spellings match; other writers and look-alikes do not", () => {
  for (const n of HIS) assert.ok(isAshrafWeehName(n), `his: ${n}`);
  for (const n of NOT_HIS) assert.equal(isAshrafWeehName(n), false, `not his: ${n}`);
  assert.equal(isAshrafWeehName(null), false);
  assert.equal(isAshrafWeehName(undefined), false);
  assert.equal(authorProfileFor("د. سارة"), null);
});

test("the SQL migration and the _verify block carry the same name pattern as the code", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261211_10_seo2_author_unify.sql", import.meta.url), "utf8");
  const verify = readFileSync(new URL("../../supabase/migrations/_verify.sql", import.meta.url), "utf8");
  // The JS pattern with (?: groups as plain groups and \/ as / is the SQL one.
  const asSql = ASHRAF_WEEH_NAME_PATTERN.source.replace(/\(\?:/g, "(").split("\\/").join("/");
  assert.ok(sql.includes(asSql), "20261211_10 carries the code's pattern");
  assert.ok(verify.includes(asSql), "_verify.sql carries the code's pattern");
  for (const text of [sql]) {
    assert.match(text, /set author_name\s+= 'أ\.د\. أشرف ويح'/);
    assert.match(text, /author_credentials = 'محامٍ مصري بدرجة نقض وأستاذ جامعي'/);
    assert.match(text, /author_url\s+= 'https:\/\/nezamy\.sa\/team\/ashraf-weeh'/);
    assert.match(text, /get diagnostics n = row_count;/);
    assert.match(text, /is distinct from/);
    assert.doesNotMatch(text, /set[\s\S]{0,400}(date_modified|updated_at|body|reviewer)\s*=/);
  }
});

test("resolveBlogAuthor: his rows → the profile, never the row's title or stored address", () => {
  for (const credentials of ["محامٍ مرخص ومستشار قانوني", "أستاذ دكتور بكلية الحقوق، محامي بدرجة نقض لما يفوق 20 سنة", null]) {
    const a = resolveBlogAuthor({ author_name: "أ.د/ أشرف عبدالرازق إبراهيم ويح", author_credentials: credentials }, "فريق نظامي القانوني");
    assert.equal(a.name, "أ.د. أشرف ويح");
    assert.equal(a.nameEn, "Dr. Ashraf Weeh");
    assert.equal(a.credentials, "محامٍ مصري بدرجة نقض وأستاذ جامعي");
    assert.equal(a.profile, ASHRAF_WEEH);
  }
  const other = resolveBlogAuthor({ author_name: " د. سارة ", author_credentials: "محامية" }, "فريق نظامي القانوني");
  assert.deepEqual(other, { name: "د. سارة", nameEn: "د. سارة", credentials: "محامية", credentialsEn: "محامية", profile: null });
  const none = resolveBlogAuthor({ author_name: "", author_credentials: "x" }, "فريق نظامي القانوني");
  assert.deepEqual(none, { name: "فريق نظامي القانوني", nameEn: "فريق نظامي القانوني", credentials: null, credentialsEn: null, profile: null });
});

test("a list card (and the client search, which maps through it) prints the profile name", () => {
  const item = rowToListItem({ slug: "s", title: "t", author_name: "أ.د/ أشرف عبدالرازق إبراهيم ويدح" }, 0, "فريق نظامي القانوني");
  assert.equal(item.author, "أ.د. أشرف ويح");
  assert.equal(item.authorEn, "Dr. Ashraf Weeh");
  assert.equal(item.authorSlug, "ashraf-weeh");
  const other = rowToListItem({ slug: "s", title: "t", author_name: "د. سارة" }, 0, "فريق نظامي القانوني");
  assert.equal(other.author, "د. سارة");
  assert.equal(other.authorSlug, "");
});

test("the feed's dc:creator is the profile name (the route resolves it)", () => {
  const route = readFileSync(new URL("../app/blog/rss.xml/route.ts", import.meta.url), "utf8");
  assert.match(route, /author: resolveBlogAuthor\(row, BLOG_FALLBACK_AUTHOR\)\.name,/);
  const xml = buildRssXml(
    { baseUrl: "https://nezamy.sa", title: "t", description: "d", path: "/blog", selfPath: "/blog/rss.xml", language: "ar" },
    [{ slug: "s", title: "t", excerpt: null, category: null, author: resolveBlogAuthor({ author_name: "أ.د/ أشرف عبدالرازق إبراهيم ويح" }, "x").name, published_at: null }],
  );
  assert.match(xml, /<dc:creator>أ\.د\. أشرف ويح<\/dc:creator>/);
});

test("BlogPosting author: his Person carries the @id, page and sameAs; another writer gets no address", () => {
  const base = { url: "https://nezamy.sa/blog/x", title: "عنوان" };
  const his = buildBlogPostingJsonLd({
    ...base,
    authorName: ASHRAF_WEEH.nameAr,
    authorCredentials: ASHRAF_WEEH.descriptionAr,
    authorProfile: { id: ASHRAF_WEEH.personId, url: ASHRAF_WEEH.url, alternateName: ASHRAF_WEEH.nameEn, sameAs: ASHRAF_WEEH.sameAs },
  })[0] as Record<string, unknown>;
  assert.deepEqual(his.author, {
    "@type": "Person",
    "@id": "https://nezamy.sa/team/ashraf-weeh#person",
    name: "أ.د. أشرف ويح",
    alternateName: "Dr. Ashraf Weeh",
    description: "محامٍ مصري بدرجة نقض وأستاذ جامعي",
    url: "https://nezamy.sa/team/ashraf-weeh",
    sameAs: ["https://drashrafweeh.com"],
  });
  const other = buildBlogPostingJsonLd({ ...base, authorName: "د. سارة" })[0] as Record<string, unknown>;
  assert.deepEqual(other.author, { "@type": "Person", name: "د. سارة" });
  // A profile without a byline never turns the Organization into a Person.
  const none = buildBlogPostingJsonLd({ ...base, authorName: null, authorProfile: { id: "x", url: "y" } })[0] as Record<string, unknown>;
  assert.equal((none.author as Record<string, unknown>)["@type"], "Organization");
});

test("the article page feeds the JSON-LD the resolved byline and his profile — never the row's title or address", () => {
  const page = readFileSync(new URL("../app/blog/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /const author = resolveBlogAuthor\(row, BLOG_FALLBACK_AUTHOR\);/);
  assert.match(page, /author_name: ldAuthorName,/);
  assert.match(page, /author_credentials: ldAuthorName \? author\.credentials : null,/);
  assert.match(page, /author_profile: author\.profile/);
  assert.match(page, /reviewer_name: article\.reviewer,/);
  assert.match(page, /reviewer: reviewerDisplayName\(row\.reviewer, author\.name\),/);
  assert.match(page, /authors: \[resolveBlogAuthor\(row, BLOG_FALLBACK_AUTHOR\)\.name\],/);
  assert.doesNotMatch(page, /row\.author_url/);
  assert.doesNotMatch(page, /author_credentials: row\.author_credentials/);
});

/* ── «راجعه» ──────────────────────────────────────────────────────────── */

test("reviewer: the team's label (plain or as a markdown link) is no «راجعه» line", () => {
  for (const v of [
    "فريق نظامي القانوني",
    "فريق [نظامي (nezamy.sa)](https://nezamy.sa) القانوني",
    "[فريق نظامي القانوني](https://nezamy.sa/about)",
    "Nezamy Legal Team",
    "هيئة التحرير",
    "",
    "   ",
    null,
    undefined,
  ]) {
    assert.equal(reviewerDisplayName(v as string | null | undefined), null, String(v));
  }
});

test("reviewer: markup, an address, digits, one word, a long text or the writer himself are no «راجعه» line", () => {
  for (const v of [
    "[أ. محمد العتيبي](https://example.invalid)",
    "https://example.invalid/reviewer",
    "**أ. محمد العتيبي**",
    "أ. محمد العتيبي 2026",
    "محمد",
    "أ. محمد بن عبدالله بن سعد بن فهد بن ناصر بن خالد العتيبي القحطاني",
    "أ.د/ أشرف عبدالرازق إبراهيم ويح",
    ASHRAF_WEEH.nameAr,
  ]) {
    assert.equal(reviewerDisplayName(v), null, v);
  }
  assert.equal(reviewerDisplayName("د. سارة القحطاني", "د. سارة القحطاني"), null, "not the writer");
});

test("reviewer: a person's name as typed is shown as is (trimmed)", () => {
  assert.equal(reviewerDisplayName("  أ. محمد   العتيبي "), "أ. محمد العتيبي");
  assert.equal(reviewerDisplayName("د. سارة القحطاني", "أ.د. أشرف ويح"), "د. سارة القحطاني");
  assert.equal(reviewerDisplayName("Mohammed Al-Otaibi"), "Mohammed Al-Otaibi");
});

test("reviewedBy: only a named reviewer, on the WebPage (a WebPage property in schema.org)", () => {
  const base = { url: "https://nezamy.sa/blog/x", title: "عنوان", authorName: "د. سارة" };
  const none = buildBlogPostingJsonLd(base)[0] as Record<string, unknown>;
  assert.deepEqual(none.mainEntityOfPage, { "@type": "WebPage", "@id": base.url });
  assert.equal("reviewedBy" in none, false);
  const named = buildBlogPostingJsonLd({ ...base, reviewerName: "أ. محمد العتيبي" })[0] as Record<string, unknown>;
  assert.deepEqual(named.mainEntityOfPage, {
    "@type": "WebPage",
    "@id": base.url,
    reviewedBy: { "@type": "Person", name: "أ. محمد العتيبي" },
  });
  assert.equal("reviewedBy" in named, false);
});

/* ── No licence wording ───────────────────────────────────────────────── */

test("no wording presents him as licensed in the Kingdom or as a legal consultant", () => {
  const files = [
    "./authors.ts",
    "../app/team/ashraf-weeh/_profile.ts",
    "../app/team/ashraf-weeh/AuthorProfileView.tsx",
    "../app/team/ashraf-weeh/page.tsx",
  ];
  for (const f of files) {
    const text = readFileSync(new URL(f, import.meta.url), "utf8")
      // Comments may name what is left out; the rule is for what is printed.
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");
    assert.doesNotMatch(text, /مرخص|مرخّص|مستشار|licensed|consultant|المملكة|سعودي/u, f);
  }
});

/**
 * seo2 review S4: the public blog API and the repo's article seeder carry the
 * unified byline for his rows, whatever a row or a file stores.
 * Negative control: on efe3d704 withUnifiedAuthor and
 * blog-toolkit/authorProfile.mjs did not exist (import fails), and both API
 * routes returned the row's author fields as stored.
 */
test("S4: withUnifiedAuthor gives his rows the profile and leaves every other row alone", async () => {
  const { withUnifiedAuthor } = await import("./authors.ts");
  const his = {
    slug: "x",
    author_name: "أ.د/ أشرف عبدالرازق إبراهيم ويح",
    author_credentials: "أستاذ دكتور بكلية الحقوق، محامٍ مرخص ومستشار قانوني لما يفوق 20 سنة",
    author_url: "https://nezamy.sa/team/ashraf-abdelrazek",
    reviewer: "فريق نظامي",
  };
  const out = withUnifiedAuthor(his);
  assert.equal(out.author_name, ASHRAF_WEEH.nameAr);
  assert.equal(out.author_credentials, "محامٍ مصري بدرجة نقض وأستاذ جامعي");
  assert.equal(out.author_url, "https://nezamy.sa/team/ashraf-weeh");
  assert.equal(out.slug, "x");
  assert.equal(out.reviewer, "فريق نظامي");
  assert.equal(withUnifiedAuthor(out).author_name, ASHRAF_WEEH.nameAr, "idempotent");
  const other = { author_name: "د. سارة", author_credentials: "محامية", author_url: "https://nezamy.sa/team/sara" };
  assert.deepEqual(withUnifiedAuthor(other), other);
  assert.equal(withUnifiedAuthor(null), null);
  const list = readFileSync(new URL("../app/api/v1/blog/route.ts", import.meta.url), "utf8");
  const one = readFileSync(new URL("../app/api/v1/blog/[slug]/route.ts", import.meta.url), "utf8");
  assert.match(list, /data: rows\.map\(withUnifiedAuthor\)/);
  assert.match(one, /NextResponse\.json\(\{ data: withUnifiedAuthor\(data\) \}\)/);
});

test("S4: blog-toolkit/authorProfile.mjs is the same profile and pattern as authors.ts, and seed-blog.mjs writes through it", async () => {
  const mod = await import("../../blog-toolkit/authorProfile.mjs");
  assert.deepEqual({ ...mod.UNIFIED_AUTHOR }, {
    author_name: ASHRAF_WEEH.nameAr,
    author_credentials: ASHRAF_WEEH.descriptionAr,
    author_url: ASHRAF_WEEH.url,
  });
  assert.equal(mod.AUTHOR_NAME_PATTERN.source, ASHRAF_WEEH_NAME_PATTERN.source);
  assert.equal(mod.AUTHOR_NAME_PATTERN.flags, ASHRAF_WEEH_NAME_PATTERN.flags);
  const names = [...ASHRAF_WEEH_STORED_NAMES, "Dr. Ashraf Weeh", "Ashraf Wih", "د. سارة", "أشرف محمود", "محمد ويحيى", "", null];
  for (const n of names) assert.equal(mod.isUnifiedAuthorName(n), isAshrafWeehName(n), String(n));
  assert.deepEqual(
    mod.authorFields("أ.د/ أشرف عبدالرازق إبراهيم ويدح", "محامٍ مرخص ومستشار قانوني", "https://nezamy.sa/team/ashraf-abdelrazek"),
    { ...mod.UNIFIED_AUTHOR },
  );
  assert.deepEqual(mod.authorFields("د. سارة", "محامية", ""), { author_name: "د. سارة", author_credentials: "محامية", author_url: null });
  const seeder = readFileSync(new URL("../../blog-toolkit/seed-blog.mjs", import.meta.url), "utf8");
  assert.match(seeder, /import \{ authorFields \} from "\.\/authorProfile\.mjs";/);
  assert.match(seeder, /\.\.\.authorFields\(fm\.author, fm\.author_credentials, fm\.author_url\),/);
  assert.doesNotMatch(seeder, /author_credentials: fm\.author_credentials/);
});
