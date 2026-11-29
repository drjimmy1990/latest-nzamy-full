/**
 * Batch l20 — owner ٢٦٢ (merge of near-duplicate blog articles, approved
 * 2026-11-29): the 76 old addresses, their wiring, and the shape of the two
 * SQL files that carry the merged text.
 *
 * Negative controls (each run by hand against the branch base ba7869f6 or a
 * broken copy, and seen to fail):
 *   - base: src/app/blog/_mergedArticles.ts does not exist → the file does not load;
 *   - page.tsx with the old `const moved = await findMovedSlug(slug);` line →
 *     "the page asks the map only after its own reads miss" fails;
 *   - a map entry whose target is another source (a chain) → "no chains" fails;
 *   - next.config.ts without the encoded Arabic alias → the config test fails;
 *   - a kept update that also sets author_name → the SQL-shape test fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/blog/mergedArticles.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  MERGED_ARTICLE_CONFIG_REDIRECTS,
  MERGED_ARTICLE_REDIRECTS,
  mergedArticleTarget,
} from "./_mergedArticles.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SQL80 = read("../../../supabase/migrations/20261215_80_l20_article_merge.sql");
const SQL81 = read("../../../supabase/migrations/20261215_81_l20_execution_imprisonment_fix.sql");

const sources = MERGED_ARTICLE_REDIRECTS.map(([from]) => from);
const targets = new Set(MERGED_ARTICLE_REDIRECTS.map(([, to]) => to));

test("76 old addresses: 74 under /blog/<slug> plus 2 in next.config, 58 kept articles, no duplicates", () => {
  assert.equal(MERGED_ARTICLE_REDIRECTS.length, 74);
  assert.equal(MERGED_ARTICLE_CONFIG_REDIRECTS.length, 2);
  assert.equal(new Set(sources).size, sources.length, "a source listed twice");
  const allTargets = new Set([...targets, ...MERGED_ARTICLE_CONFIG_REDIRECTS.map(([, to]) => to)]);
  assert.equal(allTargets.size, 58);
  for (const [from, to, group] of MERGED_ARTICLE_REDIRECTS) {
    assert.ok(from && !from.includes("/"), `one segment: ${from}`);
    assert.match(to, /^[a-z0-9-]+$/, `a kept slug is ASCII: ${to}`);
    assert.ok(Number.isInteger(group) && group >= 1 && group <= 59);
  }
});

test("no chains, no loops: no source is a kept article", () => {
  const allTargets = new Set([...targets, ...MERGED_ARTICLE_CONFIG_REDIRECTS.map(([, to]) => to)]);
  for (const s of sources) assert.ok(!allTargets.has(s), `${s} is both a source and a target`);
  for (const [path] of MERGED_ARTICLE_CONFIG_REDIRECTS) {
    assert.ok(!allTargets.has(path.replace(/^\/blog\//, "")), path);
  }
});

test("the lookup decodes, ignores a closing slash, and answers null for anything else", () => {
  assert.equal(mergedArticleTarget("anti-begging-law-saudi"), "combating-begging-penalties-deportation-saudi");
  assert.equal(mergedArticleTarget("anti-begging-law-saudi/"), "combating-begging-penalties-deportation-saudi");
  const ar = "حيازة-المخدرات-السعودية-2026-تعاطي-وترويج";
  assert.equal(mergedArticleTarget(ar), "drug-crimes-and-penalties-saudi-arabia");
  assert.equal(mergedArticleTarget(encodeURIComponent(ar)), "drug-crimes-and-penalties-saudi-arabia");
  assert.equal(mergedArticleTarget("takhbeeb-saudi"), "domestic-takhbeeb-spouses-saudi");
  // a kept article, an unrelated slug, a broken escape: no redirect
  assert.equal(mergedArticleTarget("drug-crimes-and-penalties-saudi-arabia"), null);
  assert.equal(mergedArticleTarget("some-other-article"), null);
  assert.equal(mergedArticleTarget("%E0%A4%A"), null);
  // ruling 5: the execution-imprisonment pair was never merged
  assert.equal(mergedArticleTarget("cancellation-execution-imprisonment-saudi-2026"), null);
  assert.equal(mergedArticleTarget("execution-imprisonment-conditions-saudi-2026"), null);
});

test("the page asks the map only after its own reads miss (a merged-away article stays live until the SQL archives it)", () => {
  const page = read("./[slug]/page.tsx");
  assert.match(page, /import \{ mergedArticleTarget \} from "\.\.\/_mergedArticles";/);
  const branch = /if \(!data\) \{\n(?:\s*\/\/[^\n]*\n)*\s*const moved = \(await findMovedSlug\(slug\)\) \?\? mergedArticleTarget\(slug\);\n\s*return moved \? \{ status: "moved", slug: moved \} : \{ status: "not_found" \};/;
  assert.match(page, branch);
  assert.equal(page.match(/mergedArticleTarget\(/g)?.length, 1, "consulted in one place only");
  // the published read comes first
  assert.ok(page.indexOf('.eq("status", "published")') < page.indexOf("mergedArticleTarget(slug)"));
  // "moved" is a permanent redirect
  assert.match(page, /if \(load\.status === "moved"\) permanentRedirect\(`\/blog\/\$\{load\.slug\}`\);/);
});

test("next.config carries the two aliases /blog/[slug] never receives, permanent, the Arabic one also percent-encoded", () => {
  const cfg = read("../../../next.config.ts");
  for (const [path, to] of MERGED_ARTICLE_CONFIG_REDIRECTS) {
    const forms = new Set([path, path.split("/").map((seg) => encodeURIComponent(seg)).join("/")]);
    for (const form of forms) {
      const line = cfg.split("\n").find((l) => l.includes(`source: "${form}"`));
      assert.ok(line, `next.config has ${form}`);
      assert.ok(line.includes(`destination: "/blog/${to}"`) && line.includes("permanent: true"), line);
    }
  }
  // the /blog/<slug> ones are NOT config redirects: they must wait for the SQL
  for (const s of sources) assert.ok(!cfg.includes(`source: "/blog/${s}"`), s);
});

test("20261215_80: one guarded update per kept article, the 62 merged-away ones archived, no author / date / delete writes", () => {
  const kept = [...SQL80.matchAll(/^insert into l20_kept values \('([a-z0-9-]+)', '([0-9a-f]{32})',$/gm)].map((m) => m[1]);
  assert.equal(kept.length, 58);
  assert.deepEqual(new Set(kept), new Set([...targets, ...MERGED_ARTICLE_CONFIG_REDIRECTS.map(([, to]) => to)]));
  const away = [...SQL80.matchAll(/^ {2}\('([^']+)', '([a-z0-9-]+)'\)[,;]$/gm)].map((m) => [m[1], m[2]] as const);
  assert.equal(away.length, 62);
  for (const [slug, keptSlug] of away) assert.equal(mergedArticleTarget(slug), keptSlug, slug);
  // the 12 remaining map entries are older aliases (stored canonical_url), not rows to archive
  assert.equal(sources.filter((s) => !away.some(([a]) => a === s)).length, 12);
  const code = SQL80.replace(/^--.*$/gm, "");
  assert.doesNotMatch(code, /\bdelete\s+from\b/i);
  assert.doesNotMatch(code, /\btruncate\b/i);
  for (const col of ["author_name", "author_credentials", "author_url", "date_modified", "updated_at", "category", "published_at"]) {
    assert.doesNotMatch(code, new RegExp(`set[^;]*\\b${col}\\s*=`, "i"), `${col} is written`);
  }
  assert.match(code, /set title = r\.new_title, excerpt = r\.new_excerpt, body = r\.new_body\n\s*where x\.id = a\.id;/);
  assert.match(code, /elsif md5\(coalesce\(a\.body, ''\)\) = r\.old_md5 then/);
  assert.match(code, /set status = 'archived'/);
  assert.match(code, /w\.status = 'published' and ka\.status = 'published' and md5\(coalesce\(ka\.body, ''\)\) = md5\(k\.new_body\)/);
  assert.match(code, /^set lock_timeout = '5s';$/m);
  assert.match(code, /alter table public\.article_merge_backup_l20 enable row level security;/);
  assert.match(code, /raise notice 'l20_article_merge verify: OK/);
  assert.match(code, /^select '20261215_80 [^']*' as migration, true;$/m);
  // every body is dollar-quoted with its own tag and stripped of CR (a CRLF checkout keeps the md5 guards)
  const tags = [...SQL80.matchAll(/pg_catalog\.replace\((\$l20[a-z]\d+\$)/g)].map((m) => m[1]);
  assert.equal(new Set(tags).size, tags.length);
  assert.ok(tags.length >= 58 * 3);
});

test("20261215_81 (ruling 5): one guarded correction of the live article, no redirect, no merge", () => {
  const code = SQL81.replace(/^--.*$/gm, "");
  assert.match(code, /from public\.articles x where x\.slug = 'cancellation-execution-imprisonment-saudi-2026' for update;/);
  assert.match(code, /elsif md5\(coalesce\(a\.body, ''\)\) = '[0-9a-f]{32}' then/);
  assert.doesNotMatch(code, /\bdelete\s+from\b|status\s*=\s*'archived'/i);
  for (const col of ["author_name", "author_credentials", "author_url", "date_modified", "updated_at", "category"]) {
    assert.doesNotMatch(code, new RegExp(`set[^;]*\\b${col}\\s*=`, "i"), `${col} is written`);
  }
  // the new text states the owner's ruling and no longer claims abolition
  assert.ok(SQL81.includes("ما زال نافذاً بشروطه النظامية في نظام التنفيذ القائم"));
  const newBody = /v_body {4}text := pg_catalog\.replace\((\$l20b\d+\$)([\s\S]*?)\1/.exec(SQL81);
  assert.ok(newBody);
  assert.doesNotMatch(newBody[2], /نعم، اعتمد النظام الجديد/);
  assert.equal(newBody[2].replace("حقيقة إلغاء الحبس التنفيذي", "").includes("إلغاء الحبس"), false);
  assert.match(code, /raise notice 'l20_execution_imprisonment_fix verify: OK/);
});

test("_verify.sql carries both blocks at the end", () => {
  const v = read("../../../supabase/migrations/_verify.sql");
  for (const id of ["l20_article_merge", "l20_execution_imprisonment_fix"]) {
    assert.ok(v.includes(`-- >>> verify:${id}`) && v.includes(`-- <<< verify:${id}`), id);
  }
});
