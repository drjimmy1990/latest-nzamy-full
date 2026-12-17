import { normalizeSearch } from "../../utils/normalizeArabic.ts";
import { stripCitationMarkers } from "./citationMarkers.ts";

// Old runs have source links only. Keep standalone names and numbers.
const legalQuote = /(?:^|[\n.؛])\s*(?:(?:تنص|نصت|نص|ورد في|جاء في|بحسب)\s*)?(?:الماد[ةه]|المبدأ(?: القضائي)?|النص النظامي)[^.؛\n«"“:]{0,110}(?:[：:]\s*|(?:على أن|ما يلي)\s*|(?=[«"“]))(?:«[^»]*»|“[^”]*”|"[^"]*"|[^\n]+)/gu;
const words = (s: string) => normalizeSearch(stripCitationMarkers(s).replace(/[\u064b-\u065fـ]/gu, ""))
  .match(/[\p{L}\p{N}]+/gu) ?? [];

export function legacyPracticalAnswer(text: string): string {
  const safe = text.replace(legalQuote, "\n").trim();
  return safe || (text.trim() ? "اطلب شرحاً مبسّطاً لحالتك مع ذكر الوقائع والخطوة التي تريد اتخاذها." : "");
}

// The quick-answer rule above would take a contract's own clause («المادة الخامسة: …») for an article. Here
// only a passage in quotation marks, right after an article OF A NAMED LAW, is the law's text.
const articleQuote =
  /(?:(?<![\p{L}])(و?)(?:تنص|نصت)\s+)?((?:ال|لل)ماد[ةه]\s[^.؛\n«"“:،]{1,40}?\s(?:من|في)\s(?:ال)?(?:نظام|لائح[ةه])[^.؛\n«"“:،]{0,80}?)(?:\s+على\s+(?:أنه?|ما\s+(?:يلي|يأتي)|الآتي))?\s*:?\s*(?:«([^»]*)»|“([^”]*)”|"([^"]*)")/gu;
const ARTICLE_TEXT_WORDS = 6;

/** A contract's text without an article's quoted words: the article keeps its name and number. */
export function practicalContractText(text: string): string {
  return text.replace(articleQuote, (all, and: string | undefined, article: string, ...quotes: unknown[]) => {
    const quoted = quotes.slice(0, 3).find((q): q is string => typeof q === "string") ?? "";
    if (words(quoted).length < ARTICLE_TEXT_WORDS) return all;
    return and === undefined ? article : `${and}تسري ${article}`;
  });
}

export function needsPracticalRewrite(answer: string, sources: readonly {text: string}[]): boolean {
  if (legacyPracticalAnswer(answer) !== answer.trim()) return true;
  const tokens = words(answer);
  const spans = new Set<string>();
  for (let i = 0; i + 8 <= tokens.length; i++) spans.add(tokens.slice(i, i + 8).join(" "));
  const plain = " " + tokens.join(" ") + " ";
  return sources.some(source => {
    const w = words(source.text);
    if (w.length < 8) return w.length >= 4 && plain.includes(" " + w.join(" ") + " ");
    for (let i = 0; i + 8 <= w.length; i++) if (spans.has(w.slice(i, i + 8).join(" "))) return true;
    return false;
  });
}
