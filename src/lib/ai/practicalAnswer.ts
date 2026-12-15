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
