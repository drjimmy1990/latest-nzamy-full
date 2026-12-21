/**
 * quoteCheck.ts — whether a quote the model gives is in the contract the user pasted
 * (C1). Letters and digits only: tashkeel, punctuation, line breaks and the form of
 * the digits do not count. A quote cut with «...» or «[....]» is looked up part by
 * part. Pure: node --test reads it.
 */
import { normalizeTitle } from "../../utils/normalizeArabic.ts";

const CUT = /\.{2,}|…|\[[^\]]*\]/;

/** One contract, many quotes: its text is read once. */
export function quoteFinder(contract: string): (quote: string) => boolean {
  const text = ` ${normalizeTitle(contract)} `;
  return (quote) => {
    const parts = quote.split(CUT).map(normalizeTitle).filter(Boolean);
    return parts.length > 0 && parts.every((part) => text.includes(` ${part} `));
  };
}
