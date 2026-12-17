/**
 * normalizeArabic — Shared Arabic text normalization for search
 * 
 * Normalizes Arabic characters for consistent search matching:
 * - أإآا → ا (normalize alef variants)
 * - ةه → ه (normalize taa marbuta to haa)
 * - يى → ي (normalize alef maqsoura to yaa)
 * - Lowercase + trim
 * 
 * Previously duplicated inline in 3 files:
 * - src/app/laws/page.tsx
 * - src/app/laws/[slug]/page.tsx
 * - src/app/precedents/[slug]/page.tsx
 */
export function normalizeArabic(text: string): string {
  return text
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .trim();
}

/**
 * normalizeDigits — Converts Arabic-Indic digits to Western
 * Re-exported from existing utility for composition.
 */
export { normalizeDigits } from './normalizeDigits.ts';

/**
 * normalizeSearch — Full normalization for search queries
 * Composes Arabic character normalization with digit normalization.
 * 
 * Example:
 *   normalizeSearch('الإثبات ١٤٤٤') → 'الاثبات 1444'
 */
const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const EXTENDED_ARABIC_INDIC_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function toWesternDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(EXTENDED_ARABIC_INDIC_DIGITS.indexOf(d)));
}

export function toArabicIndicDigits(text: string): string {
  return toWesternDigits(text).replace(/[0-9]/g, (d) => ARABIC_INDIC_DIGITS[Number(d)]);
}

export function normalizeSearch(text: string): string {
  return toWesternDigits(normalizeArabic(text));
}

/**
 * normalizeTitle — normalizeSearch for comparing TITLES: tashkeel and tatweel
 * dropped, every run of punctuation one space. «قواعد العمل، (المعدَّلة)» and
 * «قواعد العمل المعدلة» are one title; both are what people type.
 */
export function normalizeTitle(text: string): string {
  return normalizeSearch(stripTashkeel(text)).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * highlightText — Highlight search matches in text
 * Returns an array of React-compatible segments with match flags.
 * 
 * Use with React: segments.map(s => s.match ? <mark>{s.text}</mark> : s.text)
 */
export interface TextSegment {
  text: string;
  match: boolean;
}

export function highlightText(text: string, query: string): TextSegment[] {
  if (!query || !text) return [{ text: text || '', match: false }];
  
  const normalizedQuery = normalizeSearch(query);
  if (!normalizedQuery) return [{ text, match: false }];
  
  // Escape regex special characters in the query
  const escaped = normalizedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  
  const normalizedText = normalizeSearch(text);
  const regex = new RegExp(escaped, 'gi');
  
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  
  while ((match = regex.exec(normalizedText)) !== null) {
    // Add text before match (using original text positions)
    if (match.index > lastIndex) {
      segments.push({ text: text.slice(lastIndex, match.index), match: false });
    }
    // Add matched text (using original text to preserve diacritics)
    segments.push({ text: text.slice(match.index, match.index + match[0].length), match: true });
    lastIndex = match.index + match[0].length;
  }
  
  // Add remaining text
  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), match: false });
  }
  
  return segments.length > 0 ? segments : [{ text, match: false }];
}

/**
 * debounce — Debounce function calls
 * Useful for search input to avoid firing on every keystroke.
 * 
 * Example:
 *   const debouncedSearch = debounce((q: string) => searchAPI(q), 300);
 */
export function debounce<T extends (...args: Parameters<T>) => void>(
  fn: T,
  delay: number
): (...args: Parameters<T>) => void {
  let timeoutId: ReturnType<typeof setTimeout>;
  return (...args: Parameters<T>) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}

/**
 * parseSearchQuery — Parse search query with operators
 * Supports the search syntax from the smart search engine spec:
 * - `+` → AND (both terms required)
 * - `/` → OR (either term)  
 * - `-` → NOT (exclude term)
 * - `""` → Exact phrase match
 * - `*` → Prefix/wildcard
 * 
 * Returns a structured query object for PostgreSQL FTS translation.
 */
export interface ParsedSearchQuery {
  /** The raw input query */
  raw: string;
  /** PostgreSQL tsquery-compatible string */
  tsquery: string;
  /** Plain text version for highlighting */
  plainTerms: string[];
}

export class SearchQuerySyntaxError extends SyntaxError {
  readonly code = 'invalid_search_syntax';
  readonly index: number;

  constructor(message: string, index: number) {
    super(`${message} (at index ${index})`);
    this.name = 'SearchQuerySyntaxError';
    this.index = index;
  }
}

type SearchQueryToken =
  | { kind: 'operand'; tsquery: string; plain: string }
  | { kind: 'and' | 'or' };

const SEARCH_DIGIT = /[0-9٠-٩۰-۹]/;

/** Quote one lexeme for PostgreSQL's tsquery input grammar. */
function quoteTsqueryLexeme(lexeme: string): string {
  // Backslash is the tsquery escape character. Escape it before apostrophes so
  // user text can never close the quoted lexeme and inject tsquery operators.
  return `'${lexeme.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

const ALEF_FORMS = ['ا', 'أ', 'إ', 'آ'] as const;
const FINAL_SWAP: Record<string, string> = { 'ة': 'ه', 'ه': 'ة', 'ى': 'ي', 'ي': 'ى' };

/**
 * Most spellings one query word expands to. The two slots below are at most
 * 4 alef forms × 2 final forms, so 8 is the whole product: no spelling is
 * ever dropped by the cap.
 */
export const MAX_SPELLING_VARIANTS = 8;

/**
 * Most EXTRA lexemes one whole query may gain from spelling expansion. Every
 * lexeme travels in the PostgREST URL (four sections plus title hits), and a
 * URL past ~15 KB is rejected; a query that would exceed the budget keeps its
 * remaining words as typed. 48 covers six fully-expanded words.
 */
export const MAX_QUERY_SPELLING_VARIANTS = 48;

/**
 * The spellings of one query word that the stored text may use (T28-11: «نظام
 * الاثبات» found nothing because the corpus writes «الإثبات»). The FTS index
 * is built with `library.arabic` = `simple`, which does no Arabic or numeral
 * folding, so the query names each plausible stored spelling instead:
 *   - the alef that opens the word, or follows its «ال»: ا / أ / إ / آ
 *     («اثبات» → «إثبات», «الاثبات» → «الإثبات», «الغاء» → «إلغاء», «الا» → «إلا»);
 *   - a final ة ↔ ه and a final ى ↔ ي (words of 3+ letters);
 *   - bidirectional numeral forms: Arabic-Indic (٠-٩) ↔ Western (0-9) (plus
 *     Extended Arabic-Indic ۰-۹ → both), so «١٤٤٥» matches stored «1445» and
 *     «1445» matches stored «١٤٤٥».
 * Hamza on waw/yaa (ؤ/ئ) is left alone. The word as typed is always first;
 * a word with no variant letter or digit comes back alone, unchanged.
 */
export function arabicSpellingVariants(word: string): string[] {
  const chars = Array.from(word);
  const isAlef = (c: string | undefined) => c !== undefined && (ALEF_FORMS as readonly string[]).includes(c);
  const alefOptions = (c: string) => [c, ...ALEF_FORMS.filter((f) => f !== c)];
  const slots: Array<{ at: number; options: string[] }> = [];
  // At most this many letters change in one spelling.
  let maxChanges = 2;

  if (chars.length >= 4 && chars[0] === 'ا' && chars[1] === 'ل' && isAlef(chars[2])) {
    slots.push({ at: 2, options: alefOptions(chars[2]) });
  } else if (chars.length >= 2 && isAlef(chars[0])) {
    // Also for «ال…» words: «الغاء» may be «إلغاء», «الكتروني» «إلكتروني».
    // Usually that «ال» is the article («العمل») and those spellings match
    // nothing, so such a word changes one letter at most — no «آلعمله».
    if (chars[1] === 'ل') maxChanges = 1;
    slots.push({ at: 0, options: alefOptions(chars[0]) });
  }
  const last = chars.length - 1;
  if (chars.length >= 3 && FINAL_SWAP[chars[last]]) {
    slots.push({ at: last, options: [chars[last], FINAL_SWAP[chars[last]]] });
  }

  let letterVariants: string[];
  if (slots.length === 0) {
    letterVariants = [word];
  } else {
    // Every combination, fewest changed letters first (then generation order).
    let combos: Array<{ chars: string[]; changes: number }> = [{ chars, changes: 0 }];
    for (const slot of slots) {
      const next: typeof combos = [];
      for (const combo of combos) {
        slot.options.forEach((option, i) => {
          const copy = [...combo.chars];
          copy[slot.at] = option;
          next.push({ chars: copy, changes: combo.changes + (i > 0 ? 1 : 0) });
        });
      }
      combos = next;
    }
    const ordered = combos
      .map((combo, i) => ({ ...combo, i }))
      .filter((combo) => combo.changes <= maxChanges)
      .sort((a, b) => a.changes - b.changes || a.i - b.i);
    letterVariants = [];
    for (const combo of ordered) {
      const spelled = combo.chars.join('');
      if (!letterVariants.includes(spelled)) letterVariants.push(spelled);
      if (letterVariants.length >= MAX_SPELLING_VARIANTS) break;
    }
  }

  if (!SEARCH_DIGIT.test(word)) return letterVariants;

  const withDigits: string[] = [];
  for (const v of letterVariants) {
    for (const form of [v, toWesternDigits(v), toArabicIndicDigits(v)]) {
      if (!withDigits.includes(form)) withDigits.push(form);
      if (withDigits.length >= MAX_SPELLING_VARIANTS) return withDigits;
    }
  }
  return withDigits;
}

/**
 * The negation particles a reader types fused or apart (owner, BUG-LIB-02):
 * «لايكون» and «لا يكون» are the same words. Longest first, so «مما» wins over
 * «ما». Bare «الا» (no hamza) is NOT a particle: it would split «الاداري»,
 * «الاثبات» and «الالكتروني», which are ال + alef words.
 */
export const NEGATION_PARTICLES = ['فيما', 'مما', 'ألا', 'لا', 'ما'] as const;

/** The article prefixes a stored word may carry (BUG-LIB-03): «قرار» finds «القرار», «بالقرار»… */
export const ARTICLE_PREFIXES = ['وال', 'بال', 'لل', 'ال'] as const;

/**
 * Most lexemes one query word becomes: as typed, without tashkeel, its article
 * forms, its spellings and a fused-particle split. Later forms are cut first.
 */
export const MAX_WORD_LEXEMES = 12;

const TASHKEEL = /[ً-ٰٟـ]/g;
/** One Arabic-script letter, nothing else (no digit, mark or punctuation). */
const ARABIC_WORD = /^(?:(?=\p{Script=Arabic})\p{L})+$/u;

/** Remove harakat (U+064B–U+065F), the dagger alef (U+0670) and tatweel (U+0640). */
export function stripTashkeel(text: string): string {
  return text.replace(TASHKEEL, '');
}

function isParticle(word: string): boolean {
  return (NEGATION_PARTICLES as readonly string[]).includes(stripTashkeel(word));
}

/**
 * «لايكون» → {لا, يكون}. Non-null only when the word (tashkeel ignored) opens
 * with a negation particle and 3 or more letters follow: «مادة» and «لازم» stay
 * whole. A false split («لائحة» → لا + ئحة) is harmless: the query only ever
 * ADDS the split as an OR alternative.
 */
export function splitFusedParticle(word: string): { particle: string; rest: string } | null {
  const stripped = stripTashkeel(word);
  if (!ARABIC_WORD.test(stripped)) return null;
  for (const particle of NEGATION_PARTICLES) {
    if (!stripped.startsWith(particle)) continue;
    const rest = stripped.slice(particle.length);
    return Array.from(rest).length >= 3 ? { particle, rest } : null;
  }
  return null;
}

/**
 * «القرار» → {ال, قرار}: the article prefix a word opens with and its base, or
 * null — for a word under 3 letters, a non-Arabic word, a particle, a word with
 * no prefix, or a base under 2 letters («الا», «والي», «بالغ»). The highlight
 * (multiColorSearch) reads it to colour what the server's prefixForms find.
 */
export function splitArticlePrefix(word: string): { prefix: string; base: string } | null {
  if (!ARABIC_WORD.test(word) || Array.from(word).length < 3 || isParticle(word)) return null;
  const prefix = ARTICLE_PREFIXES.find((p) => word.startsWith(p));
  if (!prefix) return null;
  const base = word.slice(prefix.length);
  return Array.from(base).length >= 2 ? { prefix, base } : null;
}

/**
 * The article forms of one word, the word as given first. «قرار» →
 * [قرار, القرار, والقرار, بالقرار, للقرار]; «القرار» (base «قرار») → [القرار,
 * والقرار, بالقرار, للقرار] — never the bare base, which would widen a typed
 * article. Before a lam the لل form drops one lam («اللائحة» → «للائحة»).
 * A word of fewer than 3 letters, a word with a digit or any non-Arabic
 * character, a particle, and a prefixed word whose base is under 2 letters
 * («الا», «والي», «بالغ») get no extra form.
 */
export function prefixForms(word: string): string[] {
  if (!ARABIC_WORD.test(word) || Array.from(word).length < 3 || isParticle(word)) return [word];
  const opening = ARTICLE_PREFIXES.find((prefix) => word.startsWith(prefix));
  const split = splitArticlePrefix(word);
  if (opening && !split) return [word];
  const base = split ? split.base : word;
  const forms = [word];
  for (const form of [`ال${base}`, `وال${base}`, `بال${base}`, base.startsWith('ل') ? `ل${base}` : `لل${base}`]) {
    if (!forms.includes(form)) forms.push(form);
  }
  return forms;
}

function isLiteralSlash(input: string, index: number, termStart: number): boolean {
  const previous = input[index - 1] ?? '';
  const next = input[index + 1] ?? '';

  // Dates such as 1444/10/20 are one search term, not three OR branches.
  if (SEARCH_DIGIT.test(previous) && SEARCH_DIGIT.test(next)) return true;

  // A royal-decree reference such as م/14 (including Arabic/Persian digits)
  // is likewise data. Limit the exception to the exact compact prefix so a
  // normal expression such as نظام/لائحة remains an OR expression.
  return input.slice(termStart, index) === 'م' && SEARCH_DIGIT.test(next);
}

/**
 * `(` and `)` outside a quoted phrase read as a space, one character for one,
 * so error indexes still point into the query as typed: «عدم نفاذ (+) قرار» is
 * «عدم نفاذ + قرار». Inside quotes (escapes respected) they stay literal.
 */
function blankParentheses(text: string): string {
  let out = '';
  let inPhrase = false;
  for (let i = 0; i < text.length; i += 1) {
    const character = text[i];
    if (inPhrase) {
      if (character === '\\' && i + 1 < text.length) {
        out += character + text[i + 1];
        i += 1;
        continue;
      }
      if (character === '"') inPhrase = false;
      out += character;
      continue;
    }
    if (character === '"') inPhrase = true;
    out += character === '(' || character === ')' ? ' ' : character;
  }
  return out;
}

export function parseSearchQuery(query: string): ParsedSearchQuery {
  const typed = query.trim();

  if (!typed) {
    return { raw: typed, tsquery: '', plainTerms: [] };
  }

  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(typed)) {
    throw new SearchQuerySyntaxError('Control characters are not allowed', 0);
  }

  // Parsed text: the query with its grouping parentheses read as spaces.
  const raw = blankParentheses(typed);
  const tokens: SearchQueryToken[] = [];
  let index = 0;

  const fail = (message: string, at = index): never => {
    throw new SearchQuerySyntaxError(message, at);
  };

  // One word → its lexeme, or an OR-group of the forms the stored text may use,
  // in this order (later forms are cut first):
  //   1. the word as typed;
  //   2. without tashkeel — the index keeps harakat until 20261103_14 folds
  //      them, so both forms are sent and either index state matches;
  //   3. its article forms (prefixForms: «قرار» → «القرار», «بالقرار»…);
  //   4. its alef / final-letter / numeral spellings (arabicSpellingVariants);
  //   5. a fused particle split («لايكون» → 'لا' <-> 'يكون'), last.
  // A word keeps at most MAX_WORD_LEXEMES; the query's extras share one
  // MAX_QUERY_SPELLING_VARIANTS budget (the PostgREST URL stays bounded).
  // A prefix search keeps `:*` on every form.
  let variantBudget = MAX_QUERY_SPELLING_VARIANTS;
  const takeBudget = <T>(forms: T[]): T[] => {
    const kept = forms.slice(0, Math.min(MAX_WORD_LEXEMES, 1 + variantBudget));
    variantBudget -= kept.length - 1;
    return kept;
  };
  const group = (alternatives: string[]): string =>
    alternatives.length === 1 ? alternatives[0] : `(${alternatives.join(' | ')})`;
  const wordTsquery = (word: string, prefix: boolean): string => {
    const suffix = prefix ? ':*' : '';
    const stripped = stripTashkeel(word);
    const lexemes: string[] = [];
    const add = (form: string) => {
      if (form && !lexemes.includes(form)) lexemes.push(form);
    };
    add(word);
    add(stripped);
    for (const form of prefixForms(stripped)) add(form);
    for (const form of arabicSpellingVariants(stripped)) add(form);
    const alternatives = lexemes.map((lexeme) => `${quoteTsqueryLexeme(lexeme)}${suffix}`);
    const fused = splitFusedParticle(stripped);
    if (fused) alternatives.push(`(${quoteTsqueryLexeme(fused.particle)} <-> ${quoteTsqueryLexeme(fused.rest)}${suffix})`);
    return group(takeBudget(alternatives));
  };
  // A particle and the word after it, typed apart: one operand that matches
  // them adjacent or fused — «لا يكون» → (('لا' <-> 'يكون') | 'لايكون').
  // The word keeps its Rule 2 spellings — typed, stripped, then the alef /
  // final-letter / numeral variants («لا اثر» finds «لا أثر», «ما اذا» finds
  // «ما إذا»; T28-11) — but no article forms: after لا / ما / مما / فيما the
  // word is not «ال…» («لا أثر», never «لا الأثر»), and a typed «ال…» word is
  // kept as typed and in its own spellings. The fused forms follow the same
  // spellings, last (cut first).
  const particlePairTsquery = (particle: string, word: string, prefix: boolean): string => {
    const suffix = prefix ? ':*' : '';
    const unique = (list: string[]) => [...new Set(list)].filter(Boolean);
    const strippedParticle = stripTashkeel(particle);
    const strippedWord = stripTashkeel(word);
    const particleForms = unique([particle, strippedParticle]).map(quoteTsqueryLexeme);
    const wordSpellings = unique([word, strippedWord, ...arabicSpellingVariants(strippedWord)]);
    const wordForms = wordSpellings.map((w) => `${quoteTsqueryLexeme(w)}${suffix}`);
    const fusedForms = unique([particle + word, ...wordSpellings.map((w) => strippedParticle + w)])
      .map((w) => `${quoteTsqueryLexeme(w)}${suffix}`);
    // The pair is two words; everything past one lexeme each is an extra.
    // Order: the particle's stripped form, the word's spellings, the plain
    // fused form, then the fused spellings.
    const [fusedFirst, ...fusedRest] = fusedForms;
    const extras = takeBudget(['', ...particleForms.slice(1), ...wordForms.slice(1), fusedFirst, ...fusedRest]).slice(1);
    const adjacent = `${group([particleForms[0], ...extras.filter((e) => particleForms.includes(e))])} <-> ${group([wordForms[0], ...extras.filter((e) => wordForms.includes(e))])}`;
    const fusedKept = extras.filter((e) => fusedForms.includes(e));
    return fusedKept.length ? `((${adjacent}) | ${fusedKept.join(' | ')})` : `(${adjacent})`;
  };

  const pushOperand = (operand: Extract<SearchQueryToken, { kind: 'operand' }>) => {
    if (tokens.at(-1)?.kind === 'operand') tokens.push({ kind: 'and' });
    tokens.push(operand);
  };

  const pushBinaryOperator = (kind: 'and' | 'or', at: number) => {
    if (tokens.length === 0 || tokens.at(-1)?.kind !== 'operand') {
      fail(`Operator ${kind === 'and' ? '+' : '/'} is missing a left operand`, at);
    }
    tokens.push({ kind });
  };

  const parsePhrase = (): Extract<SearchQueryToken, { kind: 'operand' }> => {
    const phraseStart = index;
    index += 1; // opening quote
    let phrase = '';
    let closed = false;

    while (index < raw.length) {
      const character = raw[index];
      if (character === '"') {
        index += 1;
        closed = true;
        break;
      }
      if (character === '\\') {
        const escaped = raw[index + 1];
        if (escaped !== '"' && escaped !== '\\') {
          fail('Only quote and backslash may be escaped inside a phrase', index);
        }
        phrase += escaped;
        index += 2;
        continue;
      }
      phrase += character;
      index += 1;
    }

    if (!closed) fail('Unterminated quoted phrase', phraseStart);
    if (index < raw.length && !/\s/.test(raw[index]) && raw[index] !== '+' && raw[index] !== '/') {
      fail('A quoted phrase must be followed by whitespace or an operator', index);
    }

    // The stored FTS vectors use `library.arabic (copy = simple)` on the
    // original source text, with no folding. Never FOLD the query alone
    // (normalizeSearch): «الاثبات» folded is still a lexeme the index lacks
    // when the source writes «الإثبات». Instead each word EXPANDS to an
    // OR-group of the forms the source may use (wordTsquery), always
    // including the word as typed. Only tashkeel is ever folded in the index
    // (20261103_14), and the as-typed form is sent too.
    const words = phrase.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) fail('Quoted phrase cannot be empty', phraseStart);

    // (forms of w1) <-> (forms of w2): adjacency is kept per word. A particle
    // and its next word are one slot that also matches them fused.
    const slots: string[] = [];
    for (let w = 0; w < words.length; w += 1) {
      if (isParticle(words[w]) && w + 1 < words.length && !isParticle(words[w + 1])) {
        slots.push(particlePairTsquery(words[w], words[w + 1], false));
        w += 1;
        continue;
      }
      slots.push(wordTsquery(words[w], false));
    }

    return {
      kind: 'operand',
      tsquery: slots.join(' <-> '),
      plain: phrase,
    };
  };

  const readTerm = (): { plain: string; wildcard: boolean } => {
    const termStart = index;

    while (index < raw.length) {
      const character = raw[index];
      if (/\s/.test(character) || character === '+') break;
      if (character === '/' && !isLiteralSlash(raw, index, termStart)) break;
      if (character === '"') fail('A quote may only start a quoted phrase', index);
      if (character === '\\') fail('Backslash escapes are only valid inside quoted phrases', index);
      index += 1;
    }

    const sourceTerm = raw.slice(termStart, index);
    if (!sourceTerm) fail('Expected a search term', termStart);

    const starIndex = sourceTerm.indexOf('*');
    const wildcard = sourceTerm.endsWith('*');
    if (starIndex !== -1 && (!wildcard || starIndex !== sourceTerm.length - 1)) {
      fail('Wildcard * is allowed only once at the end of a term', termStart + starIndex);
    }

    const plain = wildcard ? sourceTerm.slice(0, -1) : sourceTerm;
    if (!plain.trim()) fail('Wildcard * must follow a search term', termStart);

    return { plain, wildcard };
  };

  const parseTerm = (negated: boolean): Extract<SearchQueryToken, { kind: 'operand' }> => {
    const term = readTerm();
    // «لا يكون» typed apart, unquoted: a particle joined to the next plain
    // word by whitespace alone (no operator, phrase, negation or wildcard
    // between) is one operand, never 'لا' & 'يكون'.
    if (!negated && !term.wildcard && isParticle(term.plain)) {
      let next = index;
      while (next < raw.length && /\s/.test(raw[next])) next += 1;
      if (next > index && next < raw.length && !['+', '/', '-', '"'].includes(raw[next])) {
        const resume = index;
        index = next;
        const word = readTerm();
        if (!isParticle(word.plain)) {
          return {
            kind: 'operand',
            tsquery: particlePairTsquery(term.plain, word.plain, word.wildcard),
            plain: `${term.plain} ${word.plain}`,
          };
        }
        index = resume;
      }
    }
    return {
      kind: 'operand',
      tsquery: wordTsquery(term.plain, term.wildcard),
      plain: term.plain,
    };
  };

  let positiveOperands = 0;
  const parseOperand = (negated: boolean) => {
    const operand = raw[index] === '"' ? parsePhrase() : parseTerm(negated);
    if (!negated) positiveOperands += 1;
    pushOperand({
      ...operand,
      tsquery: negated ? `!(${operand.tsquery})` : operand.tsquery,
    });
  };

  while (index < raw.length) {
    while (index < raw.length && /\s/.test(raw[index])) index += 1;
    if (index >= raw.length) break;

    const character = raw[index];
    if (character === '+') {
      pushBinaryOperator('and', index);
      index += 1;
      continue;
    }
    if (character === '/') {
      pushBinaryOperator('or', index);
      index += 1;
      continue;
    }
    if (character === '-') {
      const negationIndex = index;
      index += 1;
      if (index >= raw.length || /\s/.test(raw[index]) || ['+', '/', '-'].includes(raw[index])) {
        fail('Negation - must be attached to a term or quoted phrase', negationIndex);
      }
      parseOperand(true);
      continue;
    }

    parseOperand(false);
  }

  if (tokens.at(-1)?.kind !== 'operand') {
    fail('Search query cannot end with an operator', raw.length - 1);
  }
  if (positiveOperands === 0) {
    fail('Search query must contain at least one positive term', 0);
  }

  // Build an explicit expression tree: AND binds more tightly than OR.
  // Parenthesizing the emitted tsquery keeps that contract independent of
  // PostgreSQL operator-precedence changes or future token transformations.
  let tokenIndex = 0;
  const parseAtom = (): string => {
    const token = tokens[tokenIndex];
    if (!token || token.kind !== 'operand') {
      return fail('Expected a search term', raw.length);
    }
    tokenIndex += 1;
    return token.tsquery;
  };
  const parseAndExpression = (): string => {
    let expression = parseAtom();
    while (tokens[tokenIndex]?.kind === 'and') {
      tokenIndex += 1;
      expression = `(${expression} & ${parseAtom()})`;
    }
    return expression;
  };
  const parseOrExpression = (): string => {
    let expression = parseAndExpression();
    while (tokens[tokenIndex]?.kind === 'or') {
      tokenIndex += 1;
      expression = `(${expression} | ${parseAndExpression()})`;
    }
    return expression;
  };
  const tsquery = parseOrExpression();
  if (tokenIndex !== tokens.length) fail('Invalid search expression', raw.length);

  return {
    raw: typed,
    tsquery,
    plainTerms: tokens
      .filter((token): token is Extract<SearchQueryToken, { kind: 'operand' }> => token.kind === 'operand')
      .map((token) => token.plain),
  };
}

/** Characters of input the autocomplete builder reads; the rest is ignored. */
export const AUTOCOMPLETE_MAX_INPUT = 200;
/** Most words one autocomplete tsquery carries. */
export const AUTOCOMPLETE_MAX_TERMS = 6;
/** Longest word kept, in characters; a longer run is not a word anyone types. */
export const AUTOCOMPLETE_MAX_TERM_LENGTH = 50;
/**
 * Fewest letters / digits a prefix stem needs before its `:*` is kept, a
 * leading «ال» not counted: «ا*», «ال*» or «الع*» would match most of the
 * vocabulary, so such a stem is searched as the word itself.
 */
export const AUTOCOMPLETE_MIN_PREFIX = 3;

const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function prefixStemLength(stem: string): number {
  const letters = Array.from(stem.replace(/[^\p{L}\p{N}]/gu, ''));
  const counted = letters.length > 2 && letters[0] === 'ا' && letters[1] === 'ل' ? letters.slice(2) : letters;
  return counted.length;
}

/**
 * Autocomplete's tsquery: the POSITIVE words of a live-typed query, AND-ed,
 * each one an OR-group of its own stored spellings and numeral forms
 * (arabicSpellingVariants — the owner's «digits both ways» feature).
 *
 * The facet counts and the top principles run as the service role, which has
 * no statement_timeout (20261004_01, 20261018_02, 20261025_41): a query the
 * GIN index cannot serve keeps running in Postgres after the route stopped
 * waiting. So, unlike parseSearchQuery, this never emits an operator a user
 * typed:
 *   - `-word` and `-"…"` are dropped — never flipped to positive (`a | !b`
 *     cannot use the index);
 *   - `/` (OR) and `+` (AND) are separators; the words are always AND-ed;
 *     a date `1444/10/20` and a reference `م/14` stay one word (isLiteralSlash);
 *   - quotes delimit words only (no `<->`), an unclosed quote is fine;
 *   - `*` keeps a prefix only at the end of a stem of AUTOCOMPLETE_MIN_PREFIX
 *     letters or more; any other `*` is removed;
 *   - every other punctuation, tsquery syntax included (`' \ : & | ! ( ) < >`),
 *     separates words; a piece with no letter or digit is dropped;
 *   - at most AUTOCOMPLETE_MAX_TERMS words from the first
 *     AUTOCOMPLETE_MAX_INPUT characters, each word at most
 *     AUTOCOMPLETE_MAX_TERM_LENGTH long, within MAX_QUERY_SPELLING_VARIANTS.
 * Every lexeme is quoted (quoteTsqueryLexeme). `plainTerms` lists the kept
 * words only, so a negated word reaches no title lookup either.
 * Each word is sent as typed, without tashkeel, and in its alef / final-letter
 * spellings — but not in its article forms (ال/وال/بال/لل), its fused-particle
 * split or a «لا X» pair. So its counts can differ from the full search's: for
 * a query with `/`, `-` or a phrase (the full search applies the operators),
 * and for a word the full search also finds with an article or a particle
 * («قرار» → «بالقرار»), where these counts are lower.
 */
export function parseAutocompleteQuery(query: string): ParsedSearchQuery {
  const raw = query.trim();
  const input = Array.from(raw.replace(CONTROL_CHARACTERS, ' ')).slice(0, AUTOCOMPLETE_MAX_INPUT).join('');
  const words: Array<{ word: string; prefix: boolean }> = [];
  const keep = (term: string) => {
    const wildcard = term.endsWith('*');
    const pieces = term.replace(/\*/g, '').split(/[^\p{L}\p{M}\p{N}/]+/u);
    pieces.forEach((piece, i) => {
      if (!/[\p{L}\p{N}]/u.test(piece) || Array.from(piece).length > AUTOCOMPLETE_MAX_TERM_LENGTH) return;
      const prefix = wildcard && i === pieces.length - 1 && prefixStemLength(piece) >= AUTOCOMPLETE_MIN_PREFIX;
      if (!words.some((w) => w.word === piece && w.prefix === prefix)) words.push({ word: piece, prefix });
    });
  };

  let index = 0;
  let inPhrase = false;
  let phraseNegated = false;
  while (index < input.length && words.length < AUTOCOMPLETE_MAX_TERMS) {
    const character = input[index];
    if (/\s/.test(character) || character === '+' || character === '/') {
      index += 1;
      continue;
    }
    if (character === '"') {
      inPhrase = !inPhrase;
      phraseNegated = false;
      index += 1;
      continue;
    }
    let negated = inPhrase && phraseNegated;
    if (character === '-') {
      while (input[index] === '-') index += 1;
      if (input[index] === '"' && !inPhrase) {
        inPhrase = true;
        phraseNegated = true;
        index += 1;
        continue;
      }
      negated = true;
    }
    const termStart = index;
    while (index < input.length) {
      const c = input[index];
      if (/\s/.test(c) || c === '+' || c === '"') break;
      if (c === '/' && !isLiteralSlash(input, index, termStart)) break;
      index += 1;
    }
    if (!negated && index > termStart) keep(input.slice(termStart, index));
  }

  let variantBudget = MAX_QUERY_SPELLING_VARIANTS;
  const groups = words.slice(0, AUTOCOMPLETE_MAX_TERMS).map(({ word, prefix }) => {
    const suffix = prefix ? ':*' : '';
    // As typed, then without tashkeel and its spellings: the index folds
    // tashkeel once 20261103_14 runs, so a voweled word must still count.
    // The ال/وال/بال/لل forms are not sent here (the counts stay a cheap,
    // bounded estimate); the full search sends them.
    const stripped = stripTashkeel(word);
    let spellings = [...new Set([word, ...arabicSpellingVariants(stripped)])];
    if (spellings.length - 1 > variantBudget) spellings = variantBudget > 0 ? [...new Set([word, stripped])] : [word];
    variantBudget -= spellings.length - 1;
    if (spellings.length === 1) return `${quoteTsqueryLexeme(word)}${suffix}`;
    return `(${spellings.map((s) => `${quoteTsqueryLexeme(s)}${suffix}`).join(' | ')})`;
  });
  return {
    raw,
    tsquery: groups.length > 1 ? `(${groups.join(' & ')})` : (groups[0] ?? ''),
    plainTerms: words.slice(0, AUTOCOMPLETE_MAX_TERMS).map((w) => w.word),
  };
}

/**
 * Text-search configuration name to pass to PostgREST / supabase-js
 * `.textSearch(..., { config })`.
 *
 * ⚠️ It must NOT be the schema-qualified `library.arabic`, even though that is
 * the config the stored `fts` columns are generated with. PostgREST's filter
 * grammar treats the dot in `plfts(library.arabic).<query>` as the operator
 * separator and rejects the whole request:
 *
 *     PGRST100  failed to parse filter (plfts(library.arabic).العمل)
 *               (line 1, column 14)
 *
 * Both library search routes swallowed that error and reported zero results, so
 * the entire legal-library search returned nothing while looking healthy — the
 * "library search dead" production blocker. Measured against production:
 *
 *     config 'library.arabic'  →  PGRST100, 0 rows
 *     config 'simple'          →  1,448 rows
 *     config 'arabic'          →    892 rows   ← WRONG, see below
 *
 * `simple` is the correct substitute, not `arabic`. The migration creates
 * `library.arabic` as `(copy = simple)`, so `simple` yields byte-identical
 * lexemes to the ones stored in the index. Bare `arabic` resolves instead to
 * Postgres's built-in Arabic snowball config, which stems the query terms while
 * the indexed lexemes are unstemmed — it returns rows, but the wrong ones.
 */
export const LIBRARY_FTS_CONFIG = 'simple';
