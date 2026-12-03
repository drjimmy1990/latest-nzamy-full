"use client";

import { useEffect, useState, use } from "react";
import Link from "next/link";
import { ArrowRight, DownloadSimple, WhatsappLogo } from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import {
  getServiceOrder, ORDER_STATUS_AR, type ServiceOrder,
} from "@/lib/services/serviceOrders";
// Reuse the codebase's one real support WhatsApp number (also used by
// src/app/contact/page.tsx and the floating WhatsApp widget) rather than
// inventing a second one for this page. NOT src/lib/betaConfig.ts's
// BETA_WHATSAPP_NUMBER / BetaReviewGate's inline "966XXXXXXXXX" — those are
// explicitly still placeholders ("Update with real number").
import { buildWhatsAppHref } from "@/components/floating/whatsappWorkflow";
// Task B1, item 166: the shared wa.me body builder, so this message carries
// only the reference/service label/account type/path rows buildWhatsAppMessage
// itself decides — never order.title, which is client free text an order can
// set to anything.
import { buildWhatsAppMessage } from "@/lib/services/whatsappRequestMessage";
import { CATEGORY_LABELS } from "@/components/floating/roleContext";
import { SERVICE_TITLE_AR } from "@/lib/services/orderIntake";
import { isBriefReviewOrder, BRIEF_REVIEW_TITLE_AR } from "@/lib/services/briefReviewOrder";
import { OrderTimeline } from "./_components/OrderTimeline";
import { OrderSummary } from "./_components/OrderSummary";
import { OrderActions } from "./_components/OrderActions";
import { FreeMemoSelfCancel } from "./_components/FreeMemoSelfCancel";
import {
  FREE_MEMO_HREF, FREE_MEMO_SELF_CANCEL_AGAIN_AR, FREE_MEMO_SELF_CANCEL_DONE_AR, isFreeMemoRequest,
} from "@/lib/membership/freeMemo";
import { OrderEditPanel } from "./_components/OrderEditPanel";
import { useUser } from "@/hooks/useUser";
import { RevisionPanel } from "./_components/RevisionPanel";
import { OPEN_ORDER_STATUSES } from "./_components/openOrderStatuses";
import { orderReference } from "@/lib/services/orderReference";
import ZipDownloadButton from "@/components/attachments/ZipDownloadButton";
import MarketPriorityStatus from "@/components/marketplace/MarketPriorityStatus";

type LoadState = "loading" | "error" | "not_found" | "loaded";

// Statuses for which the three-stage progress strip (OrderTimeline) makes
// sense to show at all — the shared OPEN_ORDER_STATUSES set plus
// "completed" (every status ServiceOrder["status"] models except
// "cancelled" — a cancelled order never finishes this journey; it gets its
// own panel below, unchanged). The page's fifth, catch-all branch handles
// status values outside this union entirely and never gets a timeline.
const TIMELINE_STATUSES = new Set([...OPEN_ORDER_STATUSES, "completed"]);

export default function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { isDark } = useTheme();
  const user = useUser();
  const [order, setOrder] = useState<ServiceOrder | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [downloadErr, setDownloadErr] = useState("");
  const [idCopied, setIdCopied] = useState(false);
  const [copyErr, setCopyErr] = useState("");

  const load = () => {
    setState("loading");
    getServiceOrder(id)
      .then((o) => { setOrder(o); setState("loaded"); })
      .catch((e) => {
        // Match on .name rather than `instanceof ServiceOrderNotFoundError`:
        // instanceof against a subclassed built-in (Error) is only reliable
        // once you're certain nothing in the bundling pipeline downlevels
        // classes to ES5 prototypes (which breaks the prototype chain for
        // built-in extends). Matching the name string sidesteps that
        // question entirely, at no cost, so there's nothing to verify later.
        setState(e instanceof Error && e.name === "ServiceOrderNotFoundError" ? "not_found" : "error");
      });
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function download() {
    setDownloadErr("");
    try {
      const res = await fetch(`/api/v1/service-requests/${id}/deliverable`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setDownloadErr(body.error ?? "تعذّر التحميل");
        return;
      }
      const { url } = await res.json();
      window.open(url, "_blank");
    } catch {
      // Transport-level failure (offline, dropped connection, malformed
      // response body) — never leave the button looking dead with no
      // feedback. This is a distinct message from the endpoint's own
      // (deliberately non-distinguishing) 404 body above.
      setDownloadErr("تعذّر التحميل. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.");
    }
  }

  async function copyId() {
    setCopyErr("");
    try {
      // navigator.clipboard throws on insecure origins (plain HTTP,
      // non-localhost) — never let the button look dead with no feedback.
      // Copies exactly what the header renders — the short reference derived
      // from order.id, not the route param `id` and not the raw UUID. A copy
      // button that puts a different string on the clipboard than the one on
      // screen is a trap: the client pastes 36 characters into WhatsApp having
      // read «ORD-8F14E4» and cannot tell which one support wanted. The admin
      // queue's search resolves both forms (matchesOrderReference), so the
      // short one is not a lossy copy.
      await navigator.clipboard.writeText(orderReference(order?.id ?? id));
      setIdCopied(true);
      setTimeout(() => setIdCopied(false), 2000);
    } catch {
      setCopyErr("تعذّر النسخ تلقائياً — انسخ الرقم يدوياً.");
    }
  }

  const card = isDark
    ? "bg-zinc-900 border border-white/[0.06] rounded-2xl"
    : "bg-white border border-zinc-200/70 rounded-2xl";
  const mutedText = isDark ? "text-zinc-400" : "text-zinc-600";

  if (state === "loading") {
    return <div className={`p-7 text-[12px] ${mutedText}`} dir="rtl">جارٍ التحميل...</div>;
  }

  if (state === "error") {
    return (
      <div className="p-7 space-y-3" dir="rtl">
        <p className="text-[12px] text-red-500">تعذّر تحميل الطلب. حاول مرة أخرى.</p>
        <button onClick={load} className="rounded-xl bg-[#0B3D2E] px-5 py-2 text-[12px] font-bold text-white">
          إعادة المحاولة
        </button>
      </div>
    );
  }

  if (state === "not_found" || !order) {
    // The server's own GET route conflates "row genuinely doesn't exist"
    // with "any other query error" into the same 404 (it does
    // `if (error || !serviceRequest) return 404`) — so this branch cannot
    // promise the order truly doesn't exist, only that it couldn't be
    // loaded under that id. Never assert non-existence outright; offer a
    // retry, since a transient failure on the server side is indistinguishable
    // from here.
    return (
      <div className="p-7 space-y-3" dir="rtl">
        <p className={`text-[12px] ${mutedText}`}>الطلب غير موجود أو تعذّر الوصول إليه. حاول مرة أخرى.</p>
        <button onClick={load} className="rounded-xl bg-[#0B3D2E] px-5 py-2 text-[12px] font-bold text-white">
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const s = ORDER_STATUS_AR[order.status] ?? ORDER_STATUS_AR.pending_assignment;
  const deliverable = order.metadata?.deliverable;
  // An order the client has sent back for a revision: the server moves it from
  // `completed` to `in_review` and records the request at
  // `metadata.revisions` (see RevisionPanel.tsx and the PATCH route's
  // `request_revision` branch). Read only to decide which panel to show — the
  // policy itself is enforced server-side and re-derived there on every call.
  //
  // The cast is because `ServiceOrder["metadata"]` does not model `revisions`
  // yet and src/lib/services/serviceOrders.ts belongs to another agent this
  // wave; the field addition is in this round's hand-off.
  const revisionCount = (() => {
    const raw = (order.metadata as unknown as Record<string, unknown> | null)?.revisions;
    return Array.isArray(raw) ? raw.length : 0;
  })();
  const underRevision = order.status === "in_review" && revisionCount > 0;
  // Task B1, item 166: was hand-composing this from `order.title`, which the
  // client supplies as free text at submit and can set to anything — a wa.me
  // body built from it is a message the office cannot trust. serviceTitleAr
  // fell back to that same free text when absent; the fallback here is
  // SERVICE_TITLE_AR (orderIntake.ts), which is keyed off metadata.service
  // and never client-authored.
  // «مراجعة وتدقيق مذكرة» (/ai/brief-check) is not one of the four ServiceKeys
  // SERVICE_TITLE_AR knows, so it is resolved before that lookup; the final
  // fallback keeps a service outside both from printing «undefined».
  const serviceTitle =
    order.metadata?.serviceTitleAr
    ?? (isBriefReviewOrder(order.metadata) ? BRIEF_REVIEW_TITLE_AR : undefined)
    ?? (order.metadata?.service ? SERVICE_TITLE_AR[order.metadata.service] : undefined)
    ?? "طلب خدمة";
  const supportHref = buildWhatsAppHref(
    buildWhatsAppMessage({
      intro: "مرحباً فريق نظامي، أحتاج مساعدة بخصوص طلبي.",
      serviceTitle,
      actor: { name: user.name, categoryLabel: CATEGORY_LABELS[user.userType ?? "guest"] ?? "زائر" },
      sourcePath: `/ai/orders/${order.id}`,
      outcome: { kind: "recorded", reference: orderReference(order.id) },
    }),
  );

  return (
    <div className="p-5 md:p-7 max-w-3xl mx-auto space-y-4" dir="rtl">
      <div className="space-y-1.5">
        {/* Task 6, Step 1 — a reference the client can quote. The order id
            is already the primary key (service_requests.id); this doesn't
            invent a second, parallel numbering scheme.
            Owner item ٤: what is SHOWN is the short derived reference, because
            a 36-character UUID is not something anyone reads over the phone.
            The copy button copies exactly what is displayed — copying a
            different string from the one on screen is a surprise — and the
            admin queue's search resolves both forms. */}
        <div className="flex items-center gap-2">
          <span className={`text-[12px] font-mono font-bold ${isDark ? "text-zinc-300" : "text-zinc-600"}`}>{orderReference(order.id)}</span>
          <button onClick={copyId} className="text-[11px] font-semibold text-[#0B3D2E] dark:text-emerald-400">
            {idCopied ? "تم النسخ ✓" : "نسخ رقم الطلب"}
          </button>
        </div>
        {copyErr && <p className="text-[10px] text-red-500">{copyErr}</p>}

        <h1 className={`text-xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>{order.title}</h1>
        <p className={`text-[12px] ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
          {serviceTitle} · الحالة: {s.label}
        </p>
      </div>

      {/* Task 6, Step 2 — progress strip + (on open orders only) the
          owner-ruled delivery-time card. Not shown for "cancelled" (its own
          panel below covers that) or for any status outside the five this
          page knows about (the catch-all branch at the bottom). */}
      {TIMELINE_STATUSES.has(order.status) && (
        <div className={`${card} p-5`}>
          <OrderTimeline status={order.status} isDark={isDark} />
        </div>
      )}

      {/* `underRevision` joins "completed" here on purpose. A revision sends
          the order back to `in_review`, but `metadata.deliverable` survives
          that write and the deliverable endpoint does not gate on status
          (deliverable/route.ts checks participation, then
          metadata.deliverable) — so the previously delivered version is still
          downloadable, and taking it away while the team reworks it would
          leave the client with nothing in hand mid-revision. Without this the
          order would also fall into the generic «طلبك قيد التنفيذ» panel
          below and lose every trace of the delivery. */}
      {(order.status === "completed" || underRevision) && deliverable ? (
        <div className={`${card} p-5 space-y-3`}>
          <p className={`text-[13px] font-semibold ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>
            {underRevision ? "النسخة المسلَّمة (قيد التعديل)" : "المستند جاهز"}
          </p>
          {deliverable.notes && (
            <p className={`text-[12px] leading-[1.9] ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>{deliverable.notes}</p>
          )}
          <button onClick={download} className="flex items-center gap-2 rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-[12px] font-bold text-white">
            <DownloadSimple size={14} /> تحميل {deliverable.fileName}
          </button>
          {downloadErr && <p className="text-[11px] text-red-500">{downloadErr}</p>}
        </div>
      ) : order.status === "completed" ? (
        // Reachable: the status flip to "completed" and the metadata.deliverable
        // write aren't guaranteed atomic upstream, so a completed order can
        // momentarily (or permanently, if that write failed) have no
        // deliverable attached yet. Never render a blank panel here.
        <div className={`${card} p-5`}>
          <p className={`text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>
            طلبك جاهز لكن تعذّر تحميل بيانات المستند. حاول تحديث الصفحة أو تواصل مع الدعم.
          </p>
        </div>
      ) : order.status === "cancelled" ? (
        <div className={`${card} p-5 space-y-2`}>
          <p className="text-[12px] text-red-500">تم إلغاء الطلب.</p>
          {/* l23 (owner س٨): a free memo cancelled before delivery gave its credit back (SQL trg_90) */}
          {isFreeMemoRequest(order.metadata) && !deliverable?.deliveredAt && (
            <p className={`text-[12px] leading-[1.9] ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>
              {FREE_MEMO_SELF_CANCEL_DONE_AR}{" "}
              <Link href={FREE_MEMO_HREF} className="font-semibold text-[#0B3D2E] dark:text-emerald-400 underline">
                {FREE_MEMO_SELF_CANCEL_AGAIN_AR}
              </Link>
            </p>
          )}
        </div>
      ) : order.status === "pending_manual_fulfillment" ? (
        // l21 (owner v4.5 file 03 §2 / §6): the LAWYER30 free memo, in the customer's words
        <div className={`${card} p-5`}>
          <p className={`text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>
            مذكرتك المجانية قيد الإعداد: صياغة ومراجعة محكّمة وفق منهجية الصائغ القانوني وباعتماد المحامي. سيصلك إشعار فور جهوزيتها.
          </p>
        </div>
      ) : order.status === "pending_assignment" || order.status === "assigned" || order.status === "in_review" ? (
        <div className={`${card} p-5`}>
          <p className={`text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>
            طلبك قيد التنفيذ لدى فريق نظامي. سيصلك إشعار فور جهوزية المستند.
          </p>
        </div>
      ) : (
        // Catch-all: any status value outside the five this page knows about
        // (e.g. "draft"/"pending_payment", which CREATE_STATUS_ALLOWLIST on
        // the service-requests route admits but ServiceOrder["status"] does
        // not model) falls here instead of rendering a blank panel below the
        // header. Type-level exhaustiveness on ORDER_STATUS_AR does not
        // reach this render, so this branch is the runtime backstop.
        <div className={`${card} p-5`}>
          <p className={`text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>
            حالة الطلب غير معروفة حالياً. حاول تحديث الصفحة أو تواصل مع الدعم.
          </p>
        </div>
      )}

      {/* «سياسة التعديلات: ٤٨ ساعة / تعديلان» plus the support-ticket
          escalation once that window closes. Self-guarding: it renders
          nothing at all until the team has actually delivered (no
          `metadata.deliverable.deliveredAt`, no policy to describe). The
          countdown and the counter it shows are display only — the server
          re-derives both from the persisted row on every request. */}
      <RevisionPanel order={order} isDark={isDark} supportHref={supportHref} onChanged={load} />

      {/* Owner س٢٣ (batch l16): still with the Nezamy team? until when, and «افتحه للجميع فوراً» (renders nothing otherwise). */}
      <MarketPriorityStatus requestId={order.id} />

      {/* Task 6, Step 3 — what the client actually sent: intake answers
          rendered generically (differs per service) plus their own
          attachments with working download links. Shown regardless of
          status — it's a record of what was submitted, not a status
          indicator, so it stays visible on delivered/cancelled orders too. */}
      <OrderSummary order={order} isDark={isDark} />

      {/* «تحميل الكل (ZIP)» (owner ٢٥٦): every live file on the order — the
          client's uploads and the delivered document — counted from the
          detail route's own list, the one the ZIP route reuses. */}
      <div className="flex justify-end empty:hidden">
        <ZipDownloadButton
          scope="request"
          id={order.id}
          sizes={(order.attachments ?? []).map((a) => a.file_size)}
          isDark={isDark}
        />
      </div>

      {/* Task 6, Step 4 — always-available actions, plus Task 7's cancel
          control (self-guarded: renders nothing once the order is no
          longer cancellable). */}
      <div className={`${card} p-5 flex flex-wrap items-center gap-3`}>
        <Link
          href="/ai/orders"
          className={`flex items-center gap-1.5 text-[12px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-600"}`}
        >
          <ArrowRight size={14} /> رجوع إلى طلباتي
        </Link>
        <a
          href={supportHref}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 text-[12px] font-semibold text-emerald-600"
        >
          <WhatsappLogo size={14} weight="fill" /> تواصل مع الدعم
        </a>
        {/* Owner item ٥ — «تعديل الطلب قبل بدء التنفيذ». Beside cancel, not
            instead of it: the two are different answers to "I got this wrong",
            and the window for editing is narrower than the window for
            cancelling. Renders nothing once the window has closed. */}
        <OrderEditPanel order={order} userId={user.userId ?? null} isDark={isDark} onSaved={load} />
        <OrderActions order={order} isDark={isDark} onCancelled={load} />
        {/* l23 (owner س٨): the lawyer's own cancel of his free memo — once,
            before the team takes it; renders nothing unless the server allows it. */}
        <FreeMemoSelfCancel order={order} isDark={isDark} onChanged={load} />
      </div>
    </div>
  );
}
