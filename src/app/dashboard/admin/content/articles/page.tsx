"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Article,
  Archive,
  CheckCircle,
  Eye,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import { motion } from "framer-motion";
import { useTheme } from "@/components/ThemeProvider";
import { apiErrorText } from "@/lib/services/apiErrorText";
import {
  canSaveArticle,
  changedContentPatch,
  EMPTY_ARTICLE_CONTENT,
  type ArticleContent,
  type ArticleContentLoad,
} from "./_articlePatch";
import {
  articleListView,
  DEFAULT_ARTICLE_AUTHOR,
  restoreArticle,
  rowToListItem,
  statusOf,
  withoutArticle,
  withStatus,
  type ArticleListItem,
  type ArticleListLoad,
  type ArticleListRow,
  type ArticleStatus,
} from "./_articleList";

const STATUS_LABEL: Record<ArticleStatus, string> = {
  published: "منشور",
  draft: "مسودة",
  review: "للمراجعة",
  archived: "مؤرشف",
};

// Audit 2026-12-10 (Wave 3): public.articles stores draft / published /
// archived only. The editor, the filter and the counters offer those three;
// a «review» choice used to be saved as a draft without a word.
const EDITABLE_STATUSES: readonly ArticleStatus[] = ["draft", "published", "archived"];

// F-05 (audit 2026-12-10): the list shows only what public.articles stores —
// no SEO score or version number (the table has neither), and a failed read
// is said on screen instead of being filled from the static blog catalogue.
const EMPTY_ARTICLE: ArticleListItem = {
  id: "draft-article",
  title: "",
  status: "draft",
  author: DEFAULT_ARTICLE_AUTHOR,
};

// Rich content fields the CMS editor manages alongside the list item
// (cover image, excerpt, category, slug, markdown body) — see ./_articlePatch.
const EMPTY_CONTENT: ArticleContent = EMPTY_ARTICLE_CONTENT;

// ─── DB row (the list maps it with rowToListItem, ./_articleList) ────────────
interface ArticleRow extends ArticleListRow {
  views?: number | null;
  cover?: string | null;
  excerpt?: string | null;
  category?: string | null;
  body?: string | null;
}

// Map the admin UI status onto the DB's allowed statuses (no 'review' column).
function toDbStatus(status: ArticleStatus): string {
  return status === "review" ? "draft" : status;
}

function slugify(title: string): string {
  const base = title
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/(^-+|-+$)/g, "");
  return `${base || "article"}-${Date.now().toString(36)}`;
}

export default function AdminArticlesPage() {
  const { isDark } = useTheme();
  const [articles, setArticles] = useState<ArticleListItem[]>([]);
  const [listLoad, setListLoad] = useState<ArticleListLoad>("loading");
  const [search, setSearch] = useState("");
  const [selectedStatus, setSelectedStatus] = useState<ArticleStatus | "all">("all");
  const [draft, setDraft] = useState<ArticleListItem | null>(null);
  const [content, setContent] = useState<ArticleContent>(EMPTY_CONTENT);
  // F-01: what the server holds for the article being edited (the diff base),
  // and whether it has arrived. An existing article is never saved before.
  const [loadedContent, setLoadedContent] = useState<ArticleContent>(EMPTY_CONTENT);
  const [contentLoad, setContentLoad] = useState<ArticleContentLoad>("ready");
  const editingIdRef = useRef<string | null>(null);
  // Wave 3: a save in flight (no second click), and a refused save's reason,
  // shown inside the editor that stays open.
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toast, setToast] = useState("إدارة المقالات: القائمة تُقرأ من قاعدة البيانات.");

  // ── Load the articles from the database (no fallback list) ──
  const fetchArticles = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/admin/articles", { cache: "no-store" });
      if (!res.ok) throw new Error(`articles read ${res.status}`);
      const json = (await res.json()) as { data?: ArticleRow[] };
      if (!Array.isArray(json.data)) throw new Error("articles read: no data");
      setArticles(json.data.map(rowToListItem));
      setListLoad("ready");
    } catch {
      setListLoad("failed");
    }
  }, []);

  function retryArticles() {
    setListLoad("loading");
    void fetchArticles();
  }

  useEffect(() => {
    void fetchArticles();
  }, [fetchArticles]);

  const filteredArticles = articles.filter((article) => {
    const matchesSearch = article.title.includes(search) || article.author.includes(search);
    const matchesStatus = selectedStatus === "all" || article.status === selectedStatus;
    return matchesSearch && matchesStatus;
  });

  const listView = articleListView(listLoad, articles.length, filteredArticles.length);

  // Counted from the rows read; «—» while loading or after a failed read.
  const stats = useMemo(() => {
    return {
      total: articles.length,
      published: articles.filter((article) => article.status === "published").length,
      drafts: articles.filter((article) => article.status === "draft").length,
    };
  }, [articles]);
  const statValue = (n: number) => (listLoad === "ready" ? n : "—");

  const card = `rounded-2xl border ${isDark ? "bg-[#0d1117] border-white/10" : "bg-white border-gray-200 shadow-sm"}`;
  const muted = isDark ? "text-gray-400" : "text-gray-500";

  function openNewArticle() {
    const id = `draft-${articles.length + 1}`;
    editingIdRef.current = id;
    setContent(EMPTY_CONTENT);
    setLoadedContent(EMPTY_CONTENT);
    setContentLoad("ready");
    setSaveError(null);
    setDraft({ ...EMPTY_ARTICLE, id });
  }

  function closeEditor() {
    editingIdRef.current = null;
    setSaveError(null);
    setDraft(null);
    setContent(EMPTY_CONTENT);
    setLoadedContent(EMPTY_CONTENT);
    setContentLoad("ready");
  }

  // A draft coming from "new" has a synthetic id (draft-*); existing DB rows
  // have a uuid id and go through PATCH.
  const isNewDraft = (id: string) => id.startsWith("draft");

  // Open the editor for an existing article — fetch its full row (cover/excerpt/
  // category/body) so those fields pre-fill (the list GET omits heavy body text).
  //
  // F-01 (audit 2026-12-10): until that row arrives the editor shows «جارٍ
  // التحميل» and Save stays disabled; a failed read is said on screen with a
  // retry. It used to keep EMPTY fields on failure and save them as nulls,
  // erasing the stored article.
  async function openEdit(article: ArticleListItem) {
    editingIdRef.current = article.id;
    setSaveError(null);
    setDraft(article);
    setContent(EMPTY_CONTENT);
    setLoadedContent(EMPTY_CONTENT);
    if (isNewDraft(article.id)) {
      setContentLoad("ready");
      return;
    }
    setContentLoad("loading");
    try {
      const res = await fetch(`/api/v1/admin/articles/${article.id}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`article read ${res.status}`);
      const json = (await res.json()) as { data?: ArticleRow };
      const row = json.data;
      if (!row) throw new Error("article read: no row");
      // The admin may have closed this editor or opened another article meanwhile.
      if (editingIdRef.current !== article.id) return;
      const loaded: ArticleContent = {
        slug: row.slug ?? "",
        cover: row.cover ?? "",
        excerpt: row.excerpt ?? "",
        category: row.category ?? "",
        body: row.body ?? "",
      };
      setContent(loaded);
      setLoadedContent(loaded);
      setContentLoad("ready");
    } catch {
      if (editingIdRef.current === article.id) setContentLoad("failed");
    }
  }

  // Wave 3 (audit 2026-12-10): the editor closes only when the server took
  // the article. A refused or failed save keeps it open with the reason, and
  // the list changes only by re-reading it after a success. The byline is not
  // sent: neither admin article route writes author_name (it is shown
  // read-only below).
  async function saveDraft() {
    if (saving) return;
    if (!draft?.title.trim()) {
      setSaveError("المقال يحتاج عنواناً قبل حفظه.");
      return;
    }
    if (!canSaveArticle({ isNew: isNewDraft(draft.id), load: contentLoad })) {
      setSaveError("لا يُحفظ المقال قبل تحميل نصه كاملاً.");
      return;
    }
    const current = draft;
    const currentContent = content;
    const baseline = loadedContent;
    setSaving(true);
    setSaveError(null);
    try {
      let res: Response;
      if (isNewDraft(current.id)) {
        res = await fetch("/api/v1/admin/articles", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: current.title.trim(),
            slug: currentContent.slug.trim() || slugify(current.title),
            status: toDbStatus(current.status),
            cover: currentContent.cover || null,
            excerpt: currentContent.excerpt || null,
            category: currentContent.category || null,
            body: currentContent.body || null,
          }),
        });
      } else {
        res = await fetch(`/api/v1/admin/articles/${current.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: current.title.trim(),
            status: toDbStatus(current.status),
            // F-01: only the content fields the admin changed, diffed against
            // what was loaded — never the whole form.
            ...changedContentPatch(baseline, currentContent),
          }),
        });
      }
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setSaveError(apiErrorText(res.status, body, "تعذّر حفظ المقال في قاعدة البيانات. لم يُحفظ شيء؛ أعد المحاولة."));
        return;
      }
      closeEditor();
      setToast(isNewDraft(current.id) ? `تم إنشاء "${current.title}" في قاعدة البيانات.` : `تم حفظ التعديلات على "${current.title}".`);
      await fetchArticles();
    } catch {
      setSaveError("تعذّر الاتصال بالخادم. لم يُحفظ المقال؛ أعد المحاولة.");
    } finally {
      setSaving(false);
    }
  }

  // F-20 (audit 2026-12-10): the change shows at once, the success message
  // waits for the server, and a refused change is undone on screen.
  async function setArticleStatus(id: string, status: ArticleStatus) {
    const previous = statusOf(articles, id);
    setArticles((list) => withStatus(list, id, status));
    if (isNewDraft(id)) return;
    try {
      const res = await fetch(`/api/v1/admin/articles/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: toDbStatus(status) }),
      });
      if (!res.ok) throw new Error("status update failed");
      setToast(`تم تغيير حالة المقال إلى "${STATUS_LABEL[status]}".`);
      await fetchArticles();
    } catch {
      if (previous) setArticles((list) => withStatus(list, id, previous));
      setToast("تعذّر تحديث الحالة في قاعدة البيانات — لم يتغيّر شيء، وأُعيدت الحالة السابقة.");
    }
  }

  async function removeArticle(id: string) {
    const article = articles.find(item => item.id === id);
    if (!article) return;
    const label = article.title.trim() || "بلا عنوان";
    const message = isNewDraft(id)
      ? "هل تريد تجاهل مسودة «" + label + "»؟"
      : "هل تريد حذف مقال «" + label + "» نهائيًا؟ لا يمكن التراجع عن الحذف.";
    if (!window.confirm(message)) return;
    const { list: without, removed } = withoutArticle(articles, id);
    setArticles(without);
    if (isNewDraft(id)) return;
    try {
      const res = await fetch(`/api/v1/admin/articles/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("delete failed");
      setToast("تم حذف المقال.");
      await fetchArticles();
    } catch {
      setArticles((list) => restoreArticle(list, removed));
      setToast("تعذّر حذف المقال من قاعدة البيانات — لم يُحذف، وأُعيد إلى القائمة.");
    }
  }

  return (
    <div className="p-6 md:p-10 space-y-8 max-w-[1600px] mx-auto pb-32" dir="rtl">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className={`p-2 rounded-xl ${isDark ? "bg-[#C8A762]/20 text-[#C8A762]" : "bg-amber-100 text-amber-700"}`}>
              <Article size={24} weight="duotone" />
            </div>
            <h1 className={`text-3xl font-black ${isDark ? "text-white" : "text-gray-900"}`}>إدارة المقالات</h1>
          </div>
          <p className={`text-sm ${muted}`}>تحرير مقالات المدونة ونشرها من قاعدة البيانات.</p>
        </div>
        <div className="flex gap-3">
          {/* Wave 3: no AI-generate button — it only showed a notice; no
              article is generated from this page. */}
          <button onClick={openNewArticle} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-[#0B3D2E] text-white hover:bg-[#0a3328]">
            <Plus size={16} weight="bold" />
            كتابة مقال
          </button>
        </div>
      </div>

      <div className={`flex items-start gap-2 text-sm p-4 rounded-2xl border ${isDark ? "border-blue-500/20 bg-blue-500/10 text-blue-100" : "border-blue-100 bg-blue-50 text-blue-800"}`}>
        <WarningCircle size={18} weight="fill" className="mt-0.5 flex-shrink-0" />
        <span>{toast}</span>
      </div>

      {/* Wave 3: no review counter — the articles table has no review status. */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { label: "إجمالي المقالات", value: statValue(stats.total), icon: Article },
          { label: "منشورة", value: statValue(stats.published), icon: CheckCircle },
          { label: "مسودات", value: statValue(stats.drafts), icon: PencilSimple },
        ].map((stat) => (
          <div key={stat.label} className={`${card} p-5 flex items-center justify-between`}>
            <div>
              <p className={`text-xs mb-2 ${muted}`}>{stat.label}</p>
              <p className={`text-2xl font-black font-mono ${isDark ? "text-white" : "text-gray-900"}`}>{stat.value}</p>
            </div>
            <div className={`p-3 rounded-xl ${isDark ? "bg-white/5 text-[#C8A762]" : "bg-gray-100 text-[#0B3D2E]"}`}>
              <stat.icon size={22} weight="duotone" />
            </div>
          </div>
        ))}
      </div>

      {draft && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`${card} p-5 space-y-4`}>
          {/* Wave 3: no "coming soon" badge — this editor saves to the database. */}
          <div className="flex items-center justify-between">
            <h2 className={`font-black ${isDark ? "text-white" : "text-gray-900"}`}>تجهيز مقال</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="العنوان"><input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} className={inputClass(isDark)} /></Field>
            {/* The byline is shown, not edited: the admin article routes do not
                write it, so a typed name was dropped on save. */}
            <Field label="الكاتب"><input value={draft.author} readOnly title="اسم الكاتب لا يُعدَّل من هذه الصفحة." className={`${inputClass(isDark)} cursor-not-allowed opacity-70`} /></Field>
            <Field label="الحالة">
              <select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as ArticleStatus })} className={inputClass(isDark)}>
                {EDITABLE_STATUSES.map((value) => <option key={value} value={value}>{STATUS_LABEL[value]}</option>)}
              </select>
            </Field>
          </div>
          {contentLoad === "loading" && (
            <p className={`text-sm ${muted}`}>جارٍ تحميل نص المقال… لا يُحفظ قبل اكتمال التحميل.</p>
          )}
          {contentLoad === "failed" && draft && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-600 dark:text-red-300">
              <span>تعذّر تحميل نص المقال؛ لا يمكن الحفظ حتى يُحمَّل كاملاً.</span>
              <button type="button" onClick={() => void openEdit(draft)} className="rounded-lg border border-red-500/40 px-3 py-1 text-xs">
                إعادة المحاولة
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="التصنيف"><input value={content.category} onChange={(event) => setContent({ ...content, category: event.target.value })} disabled={contentLoad !== "ready"} className={inputClass(isDark)} placeholder="مثال: قانون العمل" /></Field>
            <Field label="الرابط (slug)"><input value={content.slug} onChange={(event) => setContent({ ...content, slug: event.target.value })} disabled={contentLoad !== "ready"} readOnly={!isNewDraft(draft.id)} title={isNewDraft(draft.id) ? undefined : "رابط المقال المنشور لا يُغيَّر من هنا حتى لا تنكسر الروابط المشاركة."} className={inputClass(isDark)} placeholder="يُولّد تلقائياً إن تُرك فارغاً" dir="ltr" /></Field>
            <Field label="رابط صورة الغلاف"><input value={content.cover} onChange={(event) => setContent({ ...content, cover: event.target.value })} disabled={contentLoad !== "ready"} className={inputClass(isDark)} placeholder="/blog/images/name.webp أو https://..." dir="ltr" /></Field>
          </div>
          {content.cover && (
            <div className="h-36 w-full max-w-md rounded-xl border border-white/10 bg-cover bg-center" style={{ backgroundImage: `url(${content.cover})` }} aria-label="معاينة صورة الغلاف" />
          )}
          <Field label="المقتطف (excerpt)">
            <textarea value={content.excerpt} onChange={(event) => setContent({ ...content, excerpt: event.target.value })} rows={2} disabled={contentLoad !== "ready"} className={inputClass(isDark)} />
          </Field>
          <Field label="المحتوى">
            <textarea value={content.body} onChange={(event) => setContent({ ...content, body: event.target.value })} rows={12} disabled={contentLoad !== "ready"} className={`${inputClass(isDark)} font-mono leading-6`} dir="auto" />
          </Field>
          {saveError && (
            <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-600 dark:text-red-300">
              {saveError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button onClick={closeEditor} disabled={saving} className={`px-4 py-2 rounded-xl text-sm font-bold border disabled:opacity-50 ${isDark ? "border-white/10 text-gray-300 hover:bg-white/5" : "border-gray-200 text-gray-700 hover:bg-gray-50"}`}>إلغاء</button>
            <button
              onClick={saveDraft}
              disabled={!canSaveArticle({ isNew: isNewDraft(draft.id), load: contentLoad }) || saving}
              className="px-4 py-2 rounded-xl text-sm font-bold bg-[#0B3D2E] text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? "جارٍ الحفظ…" : "حفظ"}
            </button>
          </div>
        </motion.div>
      )}

      <div className={`${card} p-2 flex flex-col md:flex-row items-center gap-2`}>
        <div className="relative flex-1 w-full">
          <MagnifyingGlass size={16} className={`absolute right-4 top-1/2 -translate-y-1/2 ${muted}`} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ابحث عن مقال أو كاتب..." className={`w-full bg-transparent outline-none pr-11 pl-4 py-2.5 text-sm ${isDark ? "text-white placeholder:text-gray-600" : "text-gray-900 placeholder:text-gray-400"}`} />
        </div>
        <div className="flex gap-1 overflow-x-auto w-full md:w-auto">
          {(["all", ...EDITABLE_STATUSES] as const).map((status) => (
            <button key={status} onClick={() => setSelectedStatus(status)} className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap ${selectedStatus === status ? (isDark ? "bg-white/10 text-white" : "bg-gray-100 text-gray-900") : muted}`}>
              {status === "all" ? "الكل" : STATUS_LABEL[status]}
            </button>
          ))}
        </div>
      </div>

      <div className={`${card} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className={`text-xs font-bold ${isDark ? "bg-[#161b22] text-gray-400 border-b border-white/10" : "bg-gray-50 text-gray-500 border-b border-gray-200"}`}>
                <th className="px-6 py-4">عنوان المقال</th>
                <th className="px-6 py-4">الكاتب</th>
                <th className="px-6 py-4">الحالة</th>
                <th className="px-6 py-4">إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {listView === "loading" ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`skel-${i}`} className={`border-b last:border-0 animate-pulse ${isDark ? "border-white/5" : "border-gray-100"}`}>
                    <td className="px-6 py-5"><div className={`h-4 rounded w-48 mb-2 ${isDark ? "bg-white/[0.06]" : "bg-gray-200"}`} /><div className={`h-3 rounded w-32 ${isDark ? "bg-white/[0.04]" : "bg-gray-100"}`} /></td>
                    <td className="px-6 py-5"><div className={`h-3 rounded w-24 ${isDark ? "bg-white/[0.06]" : "bg-gray-200"}`} /></td>
                    <td className="px-6 py-5"><div className={`h-5 rounded-full w-14 ${isDark ? "bg-white/[0.06]" : "bg-gray-200"}`} /></td>
                    <td className="px-6 py-5"><div className="flex gap-1">{Array.from({ length: 4 }).map((_, j) => <div key={j} className={`w-8 h-8 rounded-lg ${isDark ? "bg-white/[0.04]" : "bg-gray-100"}`} />)}</div></td>
                  </tr>
                ))
              ) : listView !== "rows" ? null : (
                filteredArticles.map((article) => (
                  <tr key={article.id} className={`border-b last:border-0 ${isDark ? "border-white/5 hover:bg-white/[0.02]" : "border-gray-100 hover:bg-gray-50"}`}>
                    <td className="px-6 py-5">
                      <p className={`text-sm font-bold max-w-[360px] ${isDark ? "text-gray-200" : "text-gray-900"}`}>{article.title}</p>
                      <p className={`text-xs font-mono ${muted}`}>{article.slug || article.id}</p>
                    </td>
                    <td className={`px-6 py-5 text-sm ${isDark ? "text-gray-300" : "text-gray-700"}`}>{article.author}</td>
                    <td className="px-6 py-5"><StatusBadge status={article.status} /></td>
                    <td className="px-6 py-5">
                      <div className="flex gap-1">
                        <Link href={`/blog/${article.slug || article.id}`} title="معاينة" className={actionClass(isDark)}><Eye size={14} /></Link>
                        <button title="تعديل" onClick={() => openEdit(article)} className={actionClass(isDark)}><PencilSimple size={14} /></button>
                        <button title="أرشفة" onClick={() => setArticleStatus(article.id, "archived")} className={actionClass(isDark)}><Archive size={14} /></button>
                        <button title="حذف" onClick={() => removeArticle(article.id)} className={actionClass(isDark)}><Trash size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {listView === "failed" && (
            <div role="alert" className="p-12 flex flex-col items-center gap-3 text-center">
              <p className={`text-sm font-bold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>تعذّر تحميل المقالات</p>
              <p className={`text-xs ${muted}`}>هذه ليست قائمة فارغة — لم نتمكن من القراءة من قاعدة البيانات.</p>
              <button type="button" onClick={retryArticles} className="rounded-xl bg-[#0B3D2E] px-4 py-2 text-xs font-bold text-white hover:bg-[#0a3328]">
                إعادة المحاولة
              </button>
            </div>
          )}
          {listView === "empty" && <div className={`p-12 text-center ${muted}`}>لا توجد مقالات في قاعدة البيانات بعد.</div>}
          {listView === "no-match" && <div className={`p-12 text-center ${muted}`}>لا توجد نتائج مطابقة للبحث</div>}
        </div>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: ArticleStatus }) {
  const className =
    status === "published" ? "bg-emerald-500/10 text-emerald-500" :
    status === "review" ? "bg-blue-500/10 text-blue-500" :
    status === "draft" ? "bg-amber-500/10 text-amber-500" :
    "bg-rose-500/10 text-rose-500";
  return <span className={`inline-flex text-[11px] px-2 py-1 rounded-full font-bold ${className}`}>{STATUS_LABEL[status]}</span>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="space-y-1 block"><span className="text-xs font-bold text-gray-500">{label}</span>{children}</label>;
}

function inputClass(isDark: boolean) {
  return `w-full rounded-xl border px-3 py-2 text-sm outline-none ${isDark ? "bg-[#0d1117] border-white/10 text-white" : "bg-white border-gray-200 text-gray-900"}`;
}

function actionClass(isDark: boolean) {
  return `p-2 rounded-lg border ${isDark ? "border-white/10 text-gray-300 hover:bg-white/5" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`;
}
