/**
 * featureFlags.ts — server-side feature switches (O22 / file 15 #53, batch
 * l11-misc).
 *
 * BEFORE: /dashboard/admin/features kept five invented switches in browser
 * state (INITIAL_FLAGS) — toggling them changed nothing, and nothing in the
 * platform read them.
 *
 * NOW: one platform_settings row, `feature_flags` = {"<flag>": true|false},
 * edited by the admin page through PATCH /api/v1/admin/settings (staff
 * settings.write, validated by featureFlagsIssue, audited by logAdminAction)
 * and read on the server by featureFlagsServer.ts (60-second cache, cleared on
 * every write in the same process).
 *
 * THE LIST IS CLOSED: a flag is added here only together with the server code
 * that reads it, so the page never shows a switch that does nothing. A key the
 * list does not know is refused on write and ignored on read; a missing or
 * malformed value reads as the flag's default.
 *
 * The two beta gates (BETA_REVIEW_MODE, BETA_MONOPOLY_MODE in betaConfig.ts)
 * are compile-time constants read by client components in 14 files. They stay
 * code constants and the page shows them read-only (FIXED_FLAGS); moving them
 * here is a separate change.
 *
 * Pure (no imports: betaConfig.ts re-exports a component constant, so the
 * page reads the two gates' values itself), so node --test loads it and the
 * client page can import it.
 */

export const FEATURE_FLAGS_SETTING = "feature_flags";

export interface FeatureFlagDef {
  /** Arabic name shown on the admin page. */
  readonly nameAr: string;
  /** What switching it off does, in plain Arabic. */
  readonly descriptionAr: string;
  /** The value when the row or the key is missing or malformed. */
  readonly defaultOn: boolean;
}

export const FEATURE_FLAGS = Object.freeze({
  // Read by GET/POST /api/v1/chatbot and the site widget (O20 / A21).
  site_assistant: Object.freeze({
    nameAr: "«مساعد نظامي» في الموقع",
    descriptionAr:
      "نافذة أسئلة الزوار عن المنصة والباقات والأسعار والعروض وطريقة التسجيل. تجيب من بيانات المنصة نفسها، ولا تقدّم استشارة قانونية. إيقافه يخفي النافذة من كل الصفحات خلال دقيقة.",
    defaultOn: true,
  }),
  // Batch l12 (owner Q133, register 14 item 17): read by GET /api/library/laws/[slug]/citations.
  // (Batch l12's library_auto_link_tag switch is gone: owner Q171, 22 Nov — no such label at all.
  // A stored value for it is ignored on read; the admin page writes known flags only.)
  library_similar_links: Object.freeze({
    nameAr: "قسم «مواد متقاربة في المعنى» للقارئ",
    descriptionAr:
      "يعرض تحت كل مادة قسماً مستقلاً بالمواد المتقاربة معها في المعنى من أنظمة أخرى. يقترحها النظام حسب المعنى، وليست علاقة نظامية بين المادتين. إيقافه يخفي القسم من القارئ خلال دقيقة، ويبقى في مستكشف الجراف للفريق.",
    defaultOn: true,
  }),
  // Batch l13 (owner Q190–Q195): read by /journal, its issue page and PDF, and
  // the journal cron. Default OFF — the journal opens after 17 Dec; the admin
  // page /dashboard/admin/journal works while it is off, to prepare entries.
  legislative_journal_enabled: Object.freeze({
    nameAr: "«المجلة التشريعية»",
    descriptionAr:
      "صفحة المجلة التشريعية للزوار والمشتركين، والعدد الشهري وإرساله بالبريد لمن فعّل «النشرة الإخبارية». وهي مطفأة حتى تُفتح المجلة. إيقافها يخفي الصفحة ويوقف الإرسال خلال دقيقة، ويبقى إدخال الأخبار واعتمادها متاحاً للإدارة.",
    defaultOn: false,
  }),
  // Batch l22 (owner 2026-12-01): read by /api/v1/integrations/journal/* — the owner's
  // agent uploads the month's news and pictures as drafts. Default ON: nothing is
  // accepted until the server key JOURNAL_AGENT_KEY is set; off → every upload refused.
  journal_agent_ingest: Object.freeze({
    nameAr: "رفع أخبار «المجلة التشريعية» من وكيل المالك",
    descriptionAr:
      "يسمح لوكيل المالك الآلي برفع أخبار الشهر وصورها إلى المجلة مسوداتٍ لا تظهر لأحد حتى تُعتمد من صفحة المجلة. إيقافه يرفض كل رفع جديد خلال دقيقة، ولا يمسّ الأخبار الموجودة.",
    defaultOn: true,
  }),
  // Batch l23 (owner س٢٦م, 1 Dec 2026): read by POST /api/v1/platform-reviews
  // (reviewAutoModerationServer.ts) and again inside
  // public.platform_review_auto_approve (20261223_40). Default ON.
  reviews_auto_moderation: Object.freeze({
    nameAr: "النشر الآلي للتقييمات الموثّقة",
    descriptionAr:
      "يفحص رأي المحامي الموثّق عند وصوله: الرأي السليم الواضح يُنشر فوراً ويصل المشرفين تنبيه بزر إخفاء، وما فيه إساءة أو أرقام أو روابط أو شبهة إعلان يبقى للمراجعة. إيقافه يجعل كل رأي جديد ينتظر قرار المشرف كما كان، خلال دقيقة.",
    defaultOn: true,
  }),
  // Batch l23 (owner 1-Dec §٢ ENH-17): read by /api/v1/cron/journal-issue —
  // the monthly build + preview on the 28th and the publication on the 1st
  // (journalAutoServer.ts). Default ON; the journal switch above must be on too.
  // Since l26 the 28th approves only drafts the journal gate passed (journal_ai_gate).
  journal_auto_publish: Object.freeze({
    nameAr: "النشر التلقائي لـ«المجلة التشريعية»",
    descriptionAr:
      "يبني عدد الشهر يوم ٢٨ (ويوم ٢٧ في فبراير ذي الثمانية والعشرين يوماً) الساعة ٩ صباحاً بتوقيت الرياض من أخباره المعتمدة — وأخبار وكيل المجلة يعتمدها الفحص الآلي كل ساعة متى اجتازته، فلا يُعتمد يومها إلا ما اجتاز الفحص الآلي ولم يُعِده مشرف إلى مسودة، وما سواه ينتظر اعتماد المشرف — ويرسل معاينته بالبريد للمشرفين الرئيسيين، ثم يعتمده ويرسله لمشتركي النشرة يوم ١ الساعة ٩ صباحاً، بعد ٤٨ ساعة على الأقل من المعاينة، ما لم يُضغط «إيقاف النشر التلقائي لهذا العدد» في صفحة المجلة. لا يُرسل شيء والمجلة مطفأة. إيقافه يوقف البناء والنشر التلقائيين خلال دقيقة ويبقى اعتماد العدد وإرساله من صفحة المجلة متاحاً؛ وعند إعادة تشغيله يُنشر العدد الذي حلّ موعده ولم يُوقَف في أول تشغيل.",
    defaultOn: true,
  }),
  // Batch l26 (owner replies of 4 Dec 2026, «AI Multi-Filter Gate»): read by
  // /api/v1/cron/journal-issue — the journal gate's sweep (journalGateServer.ts),
  // shaped like reviews_auto_moderation above. Default ON. Off → no item is
  // approved by the gate (nor by the 28th's build, which needs the gate's pass).
  journal_ai_gate: Object.freeze({
    nameAr: "الاعتماد الآلي لأخبار «المجلة التشريعية» بعد فحصها",
    descriptionAr:
      "يفحص كل خبر يرفعه وكيل المالك: قواعد ثابتة (البنية، وروابط المكتبة، والصورة، والجهة المصدرة ورابط المصدر، والألفاظ الداخلية، والتكرار، والتواريخ)، ثم فحصان مستقلان بالذكاء الاصطناعي. الخبر الذي يجتاز الفحوص كلها يُعتمد ويُنشر تلقائياً، وما سواه يبقى مسودة للمراجعة ويصل المشرفين الرئيسيين تنبيه وبريد. والخبر الذي يعيده مشرف إلى مسودة لا يُعتمد تلقائياً أبداً. إيقافه يُبقي كل خبر جديد مسودة تنتظر اعتماد الإدارة خلال دقيقة.",
    defaultOn: true,
  }),
} satisfies Record<string, FeatureFlagDef>);

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;
export type FeatureFlagValues = Readonly<Record<FeatureFlagKey, boolean>>;

export const FEATURE_FLAG_KEYS = Object.freeze(Object.keys(FEATURE_FLAGS) as FeatureFlagKey[]);

export function isFeatureFlagKey(key: unknown): key is FeatureFlagKey {
  return typeof key === "string" && Object.hasOwn(FEATURE_FLAGS, key);
}

export function defaultFeatureFlags(): FeatureFlagValues {
  const out = {} as Record<FeatureFlagKey, boolean>;
  for (const k of FEATURE_FLAG_KEYS) out[k] = FEATURE_FLAGS[k].defaultOn;
  return Object.freeze(out);
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The stored value → every known flag's state (default where missing or not a boolean; unknown keys ignored). */
export function parseFeatureFlags(value: unknown): FeatureFlagValues {
  const out = { ...defaultFeatureFlags() } as Record<FeatureFlagKey, boolean>;
  if (isPlainObject(value)) {
    for (const k of FEATURE_FLAG_KEYS) {
      const v = Object.hasOwn(value, k) ? value[k] : undefined;
      if (typeof v === "boolean") out[k] = v;
    }
  }
  return Object.freeze(out);
}

/** The admin write validator: an object of known flags → booleans, nothing else. */
export function featureFlagsIssue(value: unknown): string | null {
  if (!isPlainObject(value)) return 'قيمة feature_flags يجب أن تكون كائناً بالشكل {"site_assistant": true}';
  for (const [k, v] of Object.entries(value)) {
    if (!isFeatureFlagKey(k)) return `مفتاح ميزة غير معروف: ${k}`;
    if (typeof v !== "boolean") return `قيمة ${k} يجب أن تكون true أو false`;
  }
  return null;
}

/**
 * The beta gate that is a code constant (betaConfig.ts BETA_REVIEW_MODE),
 * shown read-only on the admin page, which pairs the id with its constant.
 *
 * l16 (C36, owner package §٧.٢ P0-2.2): the «نظامي مقدّم الخدمة الوحيد —
 * السوق مغلق» card is gone. It read the constant BETA_MONOPOLY_MODE (always
 * true) while the lawyers' market is a database switch
 * (platform_settings.marketplace_market, 20261202_70) that was already open,
 * so the page said «مغلق» about an open market. The page now shows the real
 * switch (MARKET_STATE_TEXT_AR below).
 */
export interface FixedFlag {
  readonly id: "review";
  readonly nameAr: string;
  readonly descriptionAr: string;
}

export const FIXED_FLAGS: readonly FixedFlag[] = Object.freeze([
  Object.freeze({
    id: "review",
    nameAr: "مراجعة مخرجات الذكاء الاصطناعي للمحامين",
    descriptionAr: "تُعرض مخرجات أدوات الصياغة للمحامي والمكتب بعد مراجعتها خلال المرحلة التجريبية.",
  }),
]);

/**
 * l16 (C36): the market card's text, from what GET
 * /api/v1/admin/marketplace/settings returns: `null` = it could not be read.
 */
export function marketStateTextAr(read: { open: boolean; installed: boolean } | null): { label: string; detail: string } {
  if (!read) {
    return { label: "تعذّرت القراءة", detail: "تعذّر قراءة حالة سوق المحامين الآن — افتح صفحة «طلبات السوق» أو حاول بعد قليل." };
  }
  if (!read.installed) {
    return { label: "مغلق", detail: "إعداد السوق غير مثبَّت بعد، فالسوق مغلق: تُنشر الطلبات من فريق نظامي فقط." };
  }
  return read.open
    ? { label: "مفتوح", detail: "سوق المحامين مفتوح: يرى المحامون الموثّقون الطلبات المفتوحة ويتقدّمون لها. يُفتح ويُغلق من صفحة «طلبات السوق»." }
    : { label: "مغلق", detail: "سوق المحامين مغلق: لا تُعرض على المحامين إلا الطلبات التي ينشرها فريق نظامي. يُفتح من صفحة «طلبات السوق»." };
}

// ── the server cache (pure; featureFlagsServer.ts gives it the database read) ──

export const FEATURE_FLAGS_TTL_MS = 60_000;

export interface FeatureFlagCache {
  get(): Promise<FeatureFlagValues>;
  clear(): void;
}

/**
 * A TTL cache over `load` (one read per ttl, concurrent callers share it). A
 * failed load answers the defaults and is cached for a short 5 s, so a
 * database blip neither hammers the table nor sticks for a minute.
 */
export function createFeatureFlagCache(
  load: () => Promise<unknown>,
  opts: { ttlMs?: number; now?: () => number } = {},
): FeatureFlagCache {
  const ttl = opts.ttlMs ?? FEATURE_FLAGS_TTL_MS;
  const now = opts.now ?? Date.now;
  let cached: { value: FeatureFlagValues; expiresAt: number } | null = null;
  let inflight: Promise<FeatureFlagValues> | null = null;
  let generation = 0;
  return {
    async get() {
      if (cached && cached.expiresAt > now()) return cached.value;
      if (inflight) return inflight;
      const gen = generation;
      inflight = load()
        .then((raw) => ({ value: parseFeatureFlags(raw), life: ttl }))
        .catch(() => ({ value: defaultFeatureFlags(), life: Math.min(ttl, 5_000) }))
        .then(({ value, life }) => {
          if (gen === generation) cached = { value, expiresAt: now() + life };
          return value;
        })
        .finally(() => {
          if (gen === generation) inflight = null;
        });
      return inflight;
    },
    clear() {
      generation += 1;
      cached = null;
      inflight = null;
    },
  };
}
