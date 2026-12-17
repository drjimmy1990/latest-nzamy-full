import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import QRCode from "qrcode";
import sharp from "sharp";
import {
  articleShareUrl, clampLines, shareCardFileName, shareCardFooter, shareCardText, shareQrSymbol, wrapText,
  SHARE_CARD_HEIGHT, SHARE_CARD_WIDTH, SHARE_QR_QUIET,
} from "./_share-card.ts";

/** A fake measure: one unit per character (the real one is the canvas's, shaping included). */
const len = (s: string) => Array.from(s).length;

test("B-12: the direct link is the page with the article's anchor (no query, no old hash)", () => {
  assert.equal(articleShareUrl("https://nezamy.sa", "/laws/judiciary-law", "art-1"), "https://nezamy.sa/laws/judiciary-law#art-1");
  assert.equal(articleShareUrl("https://nezamy.sa/", "/laws/x?q=العمل#old", "مادة 5"), "https://nezamy.sa/laws/x#%D9%85%D8%A7%D8%AF%D8%A9%205");
  assert.equal(articleShareUrl("https://nezamy.sa", "/laws/x", ""), "https://nezamy.sa/laws/x");
});

test("B-12: the card's text is plain — no history block, tags, marks or quote prefixes", () => {
  const raw = "> **للعامل** الحق في __إجازة__\n<details><summary>قبل التعديل</summary>نص قديم</details>\n\n\n\n<!-- note -->ثانياً: `شيء`";
  assert.equal(shareCardText(raw), "للعامل الحق في إجازة\n\nثانياً: شيء");
  assert.equal(shareCardText(null), "");
  // The caller's mark stripper runs too.
  assert.equal(shareCardText("## عنوان", (s) => s.replace(/^#+ /gm, "")), "عنوان");
});

test("B-12: lines are measured whole and never exceed the width; paragraphs keep a blank line", () => {
  const lines = wrapText("أ ب ج د هـ و\n\nز ح", 5, len);
  assert.deepEqual(wrapText("أ\nب", 5, len), ["أ", "ب"], "a single line break is a new line, not a blank one");
  assert.deepEqual(lines, ["أ ب ج", "د هـ", "و", "", "ز ح"]);
  for (const l of lines) assert.ok(len(l) <= 5);
  // A word longer than the line gets its own line, never cut inside.
  assert.deepEqual(wrapText("قصير الاستئنافيةالطويلة جداً", 8, len), ["قصير", "الاستئنافيةالطويلة", "جداً"]);
  assert.deepEqual(wrapText("", 10, len), []);
});

test("B-12: a long text is cut to the room left, ending with «…» that still fits", () => {
  const lines = wrapText("واحد اثنان ثلاثة أربعة خمسة ستة سبعة ثمانية تسعة عشرة", 12, len);
  const { lines: kept, truncated } = clampLines(lines, 2, 12, len);
  assert.equal(truncated, true);
  assert.equal(kept.length, 2);
  assert.match(kept[1], / …$/);
  assert.ok(len(kept[1]) <= 12);
  assert.deepEqual(clampLines(["أ", "ب"], 3, 10, len), { lines: ["أ", "ب"], truncated: false });
  assert.deepEqual(clampLines(["أ", "", "ب"], 2, 10, len).lines, ["أ …"], "never ends on an empty line");
});

test("B-12: the download's name is safe on every system", () => {
  assert.equal(shareCardFileName("نظام العمل", "المادة الأولى"), "نظامي-نظام-العمل-المادة-الأولى.png");
  assert.equal(shareCardFileName('a/b:c*?"<>|', ""), "نظامي-a-b-c.png");
});

test("B-12: the share button sits in the article's header; the image only for text this reader may read", () => {
  const reader = readFileSync(join(import.meta.dirname, "_article-components.tsx"), "utf8").replace(/\r\n/g, "\n");
  const header = reader.slice(reader.indexOf("{!isReadingMode && ("), reader.indexOf("{/* Body */}"));
  assert.match(header, /<ArticleShareButton/);
  assert.match(header, /canImage=\{!isLocked && !isRepealed && /);
  const share = readFileSync(join(import.meta.dirname, "_article-share.tsx"), "utf8");
  assert.match(share, /"مشاركة كصورة \(قصاصة نظامي\)"/);
  assert.match(share, /"نسخ رابط المادة المباشر"/);
  assert.match(share, /\{canImage && \(/, "no image option without canImage");
  // The card is drawn on a canvas with the page's fonts — not html2canvas (it breaks Arabic joining).
  assert.doesNotMatch(share, /html2canvas/);
  assert.match(share, /getPropertyValue\(name\)/);
  assert.match(share, /document\.fonts\?\.load\(/);
  assert.match(share, /ctx\.direction = "rtl";/);
  // Owner v9 (OWN15-08): the transparent gold logo, not the one on a white ground.
  assert.doesNotMatch(share, /"\/brand\/nezamy-wordmark\.png"/);
  // l16 review: the object URL is released on unmount and on a rebuild, not only on close
  assert.match(share, /useEffect\(\(\) => \(\) => \{\r?\n\s*if \(cardUrlRef\.current\) URL\.revokeObjectURL\(cardUrlRef\.current\);/);
  assert.match(share, /if \(prev\) URL\.revokeObjectURL\(prev\.url\);/);
});

// ── Owner v9 (16 Dec 2026, OWN15-08): the QR code and the transparent logo ──

/** A QR symbol's side in modules for a link of `bytes` characters, as the card asks for it. */
function symbol(link: string) {
  return shareQrSymbol(link, (text, level) => QRCode.create(text, { errorCorrectionLevel: level }).modules);
}

test("OWN15-08: the code opens the exact text on nezamy.sa, whatever host the reader is on", () => {
  const share = readFileSync(join(import.meta.dirname, "_article-share.tsx"), "utf8").replace(/\r\n/g, "\n");
  assert.match(share, /import \{ BASE_URL \} from "@\/lib\/seo";/);
  assert.match(share, /link: articleShareUrl\(BASE_URL, window\.location\.pathname, articleId\)/);
  assert.match(share, /import\("qrcode"\)/, "loaded only when a card is built");
  // Dark modules on a white tile that holds the quiet zone.
  assert.match(share, /ctx\.fillStyle = "#FFFFFF";\n\s*roundedRect\(ctx, qr\.x, qr\.y, qr\.size, qr\.size, 12\);/);
  assert.match(share, /ctx\.fillRect\(qr\.x \+ \(col \+ SHARE_QR_QUIET\) \* qr\.cell, qr\.y \+ \(row \+ SHARE_QR_QUIET\) \* qr\.cell, qr\.cell, qr\.cell\);/);
});

test("OWN15-08: a phone can scan it — whole-pixel modules, a 4-module quiet zone, over 160px, on every link the library has", () => {
  // 35 → 300 characters: the shortest and (percent-encoded slug) the longest links; the corpus ends at 269.
  for (const length of [35, 80, 120, 180, 230, 269, 300]) {
    const link = "https://nezamy.sa/laws/x#".padEnd(length, "a");
    const code = symbol(link);
    const f = shareCardFooter(code.size);
    assert.ok(f.qr, "a tile");
    const { x, y, size, cell } = f.qr;
    assert.ok(Number.isInteger(cell) && cell >= 4, `${length}: ${cell}px a module`);
    assert.equal(size, (code.size + 2 * SHARE_QR_QUIET) * cell);
    assert.ok(SHARE_QR_QUIET >= 4 && size >= 240 && size <= 330, `${length}: ${size}px`);
    // Inside the card's gold frame, and the text stops above it.
    assert.ok(Number.isInteger(x) && Number.isInteger(y) && x >= 60 && y + size <= SHARE_CARD_HEIGHT - 60);
    assert.ok(f.textBottom < f.divider && f.divider < y, "text, line, code — in that order");
    assert.ok(f.textBottom - 480 >= 6 * 62, "seven lines of text at least under a one-line title");
    assert.ok(SHARE_CARD_WIDTH - 84 - (x + size) >= 480, "room for the footer's words beside it");
  }
});

test("OWN15-08: a very long link drops to level L before the tile eats the text; no code → the old footer", () => {
  assert.equal(symbol("https://nezamy.sa/laws/x#".padEnd(200, "a")).level, "M");
  assert.equal(symbol("https://nezamy.sa/laws/x#".padEnd(420, "a")).level, "L");
  assert.equal(shareCardFooter(null).qr, null);
  assert.equal(shareCardFooter(null).divider, SHARE_CARD_HEIGHT - 150);
});

test("OWN15-08: the gold logo has no white square", async () => {
  const share = readFileSync(join(import.meta.dirname, "_article-share.tsx"), "utf8");
  assert.match(share, /loadImage\("\/brand\/nezamy-wordmark-gold\.png"\)/);
  const file = join(import.meta.dirname, "../../../../public/brand/nezamy-wordmark-gold.png");
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const png = { data, width: info.width, height: info.height };
  const alpha = (x: number, y: number) => png.data[(y * png.width + x) * 4 + 3];
  let clear = 0;
  let white = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    if (png.data[i + 3] === 0) clear++;
    else if (png.data[i + 3] > 200 && png.data[i] > 245 && png.data[i + 1] > 245 && png.data[i + 2] > 245) white++;
  }
  assert.equal(alpha(0, 0) + alpha(png.width - 1, 0), 0, "the top corners are clear");
  assert.ok(clear > (png.width * png.height) / 3, "the ground is transparent");
  assert.equal(white, 0, "no white left behind the letters");
  assert.ok(png.height >= 220, "sharp at the 110px it is drawn");
});
