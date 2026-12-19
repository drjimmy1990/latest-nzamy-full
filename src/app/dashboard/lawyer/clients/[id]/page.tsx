"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { latinAmountInput } from "@/lib/forms/latinDigits";
import { motion } from "framer-motion";
import { useParams, usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import {
  User, Buildings, ArrowLeft, Gavel, ChatDots,
  CurrencyCircleDollar, Star, Phone, EnvelopeSimple, MapPin,
  Warning, ArrowClockwise, CalendarBlank, Scales, Notepad,
  CaretLeft, IdentificationCard, PencilSimple, FloppyDisk, X,
  LockKey, CheckCircle, Clock, LinkSimple, Archive, ArrowCounterClockwise,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { useWorkSpace } from "@/hooks/useWorkSpace";
import { firmScopeUnavailableReason, isPrivateParent } from "@/components/dashboard/caseNotes/noteScopeRules";
import { apiGet, isSupabaseMode } from "@/lib/services/api";
import { itemsOf, listFailed, listOk, listViewState, type ListRead } from "@/lib/services/listRead";
import {
  getLawyerClient, updateLawyerClient, createLawyerClient, getLawyerClients,
  type LawyerClient, type UpdateLawyerClientInput, type LinkedCounts,
  type ClientFlag, type ClientStatus,
} from "@/lib/services/lawyerClientsService";
import {
  getClientNotes, addClientNote, archiveClientNote, restoreClientNote, getArchivedClientNotes,
  type LawyerClientNote, type NoteVisibility,
} from "@/lib/services/lawyerClientNotesService";
import { CLIENT_FLAGS, feePairIssue, isMoneyFigure } from "@/lib/services/clientIdentityRules";
import { checkSaudiPhone, checkOptionalEmail } from "@/lib/services/contactFieldRules";
import { countPhraseAr, type ArabicCountForms } from "@/lib/services/arabicCount";
import { isLawyerCaseRow } from "../../cases/_caseListRules";
import LinkedContractsList from "../../_components/contracts/LinkedContractsList";

// ─── Local types ──────────────────────────────────────────────────────────────

type ClientPageState = "loading" | "ready" | "notfound" | "unreadable";

interface RelatedRow {
  id: string;
  title: string;
  status: "active" | "pending" | "closed";
  date: string;
  /** ISO createdAt — used only to derive «أول تعامل» when the card has none. Never rendered. */
  rawDate: string | null;
}

interface ConsultationRow {
  id: string; title: string; date: string; status: "done" | "pending";
}

const FLAG_CONFIG: Record<ClientFlag, { label: string; color: string; bg: string; emoji: string }> = {
  vip:       { label: "مميز",        color: "text-amber-600",   bg: "bg-amber-500/10",   emoji: "👑" },
  new:       { label: "جديد",        color: "text-blue-500",    bg: "bg-blue-500/10",    emoji: "🆕" },
  loyal:     { label: "دائم",        color: "text-emerald-500", bg: "bg-emerald-500/10", emoji: "🤝" },
  urgent:    { label: "قضية حرجة",   color: "text-red-600",     bg: "bg-red-600/10",     emoji: "🔴" },
  corporate: { label: "شركة",        color: "text-indigo-500",  bg: "bg-indigo-500/10",  emoji: "🏢" },
  inactive:  { label: "غير نشط",     color: "text-slate-400",   bg: "bg-slate-100",      emoji: "💤" },
};

const STATUS_LABEL: Record<ClientStatus, string> = {
  active: "نشط", inactive: "غير نشط", archived: "مؤرشف",
};

// ── Linking a card to a platform account ────────────────────────────────────
// The five shapes of each counted noun the linked-message and the modal's
// per-account request count need. `*_LINKED_FORMS` drop a zero clause
// entirely (see arabicCount.ts) so «تم الربط» never lists a category nothing
// moved into; `REQUEST_COUNT_FORMS` is the modal's own «N طلبات» line, where
// zero is a real, displayed state («لا طلبات»), not an omission.
const CONTRACT_NOUN = { one: "عقد واحد", two: "عقدان", few: "عقود", many: "عقد" };
const REQUEST_NOUN = { one: "طلب واحد", two: "طلبان", few: "طلبات", many: "طلب" };
const CONSULT_NOUN = { one: "استشارة واحدة", two: "استشارتان", few: "استشارات", many: "استشارة" };
const CONTRACTS_LINKED_FORMS: ArabicCountForms = { zero: null, ...CONTRACT_NOUN };
const REQUESTS_LINKED_FORMS: ArabicCountForms = { zero: null, ...REQUEST_NOUN };
const CONSULTS_LINKED_FORMS: ArabicCountForms = { zero: null, ...CONSULT_NOUN };
const REQUEST_COUNT_FORMS: ArabicCountForms = { zero: "لا طلبات", ...REQUEST_NOUN };

/** «تم الربط: ٣ عقود، طلب واحد رُبطت بالبطاقة.» — only the categories that
 *  actually moved. `null`/`undefined` (an unlink, which never carries one, or
 *  a route that hasn't shipped `linked` yet) reads as "nothing to report",
 *  not an error — `confirmLink` below falls back to a plain «تم الربط» rather
 *  than showing NO confirmation for a link that actually succeeded. */
function buildLinkedMessage(linked: LinkedCounts | null | undefined): string | null {
  if (!linked) return null;
  const parts = [
    countPhraseAr(linked.contracts, CONTRACTS_LINKED_FORMS),
    countPhraseAr(linked.serviceRequests, REQUESTS_LINKED_FORMS),
    countPhraseAr(linked.consultations, CONSULTS_LINKED_FORMS),
  ].filter((p): p is string => p !== null);
  if (parts.length === 0) return "تم الربط — لم يكن لهذا الحساب سجلات أخرى لنقلها إلى البطاقة.";
  return `تم الربط: ${parts.join("، ")} رُبطت بالبطاقة.`;
}

/**
 * Shared budget for the two service_requests reads below. Each one is a
 * separate query (by lawyer_client_id, and — when the card is linked to a
 * platform account — by requester_user_id), so this is the cap PER query,
 * not a cap on the merged list.
 */
const RELATED_FETCH_LIMIT = 200;

function mapRequestStatus(s: string | undefined): "active" | "pending" | "closed" {
  switch (s) {
    case "assigned":
    case "in_review":
      return "active";
    case "completed":
    case "cancelled":
      return "closed";
    default:
      return "pending";
  }
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString("ar-SA", { year: "numeric", month: "short", day: "numeric" });
  } catch {
    return String(iso);
  }
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ClientDetailPage() {
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const params = useParams();
  const router = useRouter();
  const clientId = params.id as string;
  // File 15 row 30 (l9): the firm's client cards open THIS page at
  // /dashboard/firm/clients/[id] (the API already serves lawyer and firm, RLS
  // scopes the rows), so every link stays inside the dashboard the reader is in.
  const base = usePathname()?.startsWith("/dashboard/firm/") ? "/dashboard/firm" : "/dashboard/lawyer";
  const { spaceScope } = useWorkSpace();

  // ── The client card itself ────────────────────────────────────────────────
  const [client, setClient] = useState<LawyerClient | null>(null);
  const [clientState, setClientState] = useState<ClientPageState>("loading");
  const [clientErrorMsg, setClientErrorMsg] = useState<string | null>(null);

  const loadClient = useCallback(() => {
    setClientState("loading");
    setClientErrorMsg(null);
    getLawyerClient(clientId)
      .then((c) => {
        if (c === null) {
          setClient(null);
          setClientState("notfound");
          return;
        }
        setClient(c);
        setClientState("ready");
      })
      .catch((e) => {
        console.error("[lawyer client detail] client fetch failed:", e);
        setClientErrorMsg(e instanceof Error ? e.message : "تعذّر تحميل بيانات الموكّل.");
        setClientState("unreadable");
      });
  }, [clientId]);

  useEffect(() => { loadClient(); }, [loadClient]);

  // ── Link a CARD to a platform account, or create a CARD for a profile ────
  // A2: A "card" with no `clientUserId` gets «ربط بحساب على المنصّة» (opens
  // the modal below); a linked card gets the chip + «فكّ الربط». A "profile"
  // row (a platform account with requests but no card — see the DTO note at
  // the top of this file) gets «إنشاء بطاقة موكّل لهذا الحساب» instead of the
  // old dead end that only said editing was impossible.
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [accountsRead, setAccountsRead] = useState<ListRead<LawyerClient> | null>(null);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [linkModalError, setLinkModalError] = useState<string | null>(null);
  const [linkedBanner, setLinkedBanner] = useState<string | null>(null);
  const [unlinkConfirmOpen, setUnlinkConfirmOpen] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [unlinkError, setUnlinkError] = useState<string | null>(null);
  const [creatingCard, setCreatingCard] = useState(false);
  const [createCardError, setCreateCardError] = useState<string | null>(null);

  const loadAccounts = useCallback(() => {
    setAccountsLoading(true);
    getLawyerClients().then((res) => {
      setAccountsRead(res);
      setAccountsLoading(false);
    });
  }, []);

  const accountsView = listViewState(accountsLoading, accountsRead);
  // The route only ever emits "profile" rows for an account with no card yet
  // (see lawyerClientsService.ts) — filtered again here defensively, since a
  // "card" row in this same list is not a candidate to link to itself.
  const platformAccounts = useMemo(
    () => itemsOf(accountsRead).filter((a) => a.source === "profile"),
    [accountsRead],
  );

  const openLinkModal = () => {
    setSelectedAccountId(null);
    setLinkModalError(null);
    setShowLinkModal(true);
    loadAccounts();
  };
  const closeLinkModal = () => { if (!linking) setShowLinkModal(false); };

  const confirmLink = async () => {
    if (!client || !selectedAccountId || linking) return;
    setLinking(true);
    setLinkModalError(null);
    try {
      const updated = await updateLawyerClient(client.id, { clientUserId: selectedAccountId });
      // A real link that succeeds must never read as silence — see the note
      // on buildLinkedMessage above.
      setLinkedBanner(buildLinkedMessage(updated.linked) ?? "تم الربط بحساب على المنصّة.");
      setShowLinkModal(false);
      loadClient();
    } catch (e) {
      setLinkModalError(e instanceof Error ? e.message : "تعذّر إتمام الربط.");
    } finally {
      setLinking(false);
    }
  };

  const confirmUnlink = async () => {
    if (!client || unlinking) return;
    setUnlinking(true);
    setUnlinkError(null);
    try {
      await updateLawyerClient(client.id, { clientUserId: null });
      setUnlinkConfirmOpen(false);
      setLinkedBanner(null);
      loadClient();
    } catch (e) {
      setUnlinkError(e instanceof Error ? e.message : "تعذّر فكّ الربط.");
    } finally {
      setUnlinking(false);
    }
  };

  const createCardForProfile = async () => {
    if (!client || client.source !== "profile" || creatingCard) return;
    setCreatingCard(true);
    setCreateCardError(null);
    try {
      const created = await createLawyerClient({
        name: client.name,
        clientType: "individual",
        phone: client.phone ?? undefined,
        email: client.email ?? undefined,
        clientUserId: client.clientUserId ?? client.id,
        ...spaceScope,
      });
      router.push(`${base}/clients/${created.id}`);
    } catch (e) {
      setCreateCardError(e instanceof Error ? e.message : "تعذّر إنشاء بطاقة الموكّل.");
      setCreatingCard(false);
    }
  };

  // ── Related work: this client's cases + consultations ────────────────────
  const [casesRead, setCasesRead] = useState<ListRead<RelatedRow> | null>(null);
  const [consultsRead, setConsultsRead] = useState<ListRead<ConsultationRow> | null>(null);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [relatedError, setRelatedError] = useState<string | null>(null);
  const [relatedTruncated, setRelatedTruncated] = useState(false);

  const clientUserId = client?.clientUserId ?? null;

  const loadRelated = useCallback(() => {
    if (!isSupabaseMode) {
      setCasesRead(listFailed<RelatedRow>());
      setConsultsRead(listFailed<ConsultationRow>());
      setRelatedError("غير متاح في الوضع التجريبي — لا توجد قاعدة بيانات مرتبطة.");
      return;
    }
    setRelatedLoading(true);
    setRelatedError(null);

    type RelatedApiResponse = { data: unknown[]; total?: number | null; degraded?: boolean };
    const queries: Promise<RelatedApiResponse>[] = [
      apiGet<RelatedApiResponse>("/api/v1/service-requests", { lawyer_client_id: clientId, limit: RELATED_FETCH_LIMIT }),
    ];
    // A card linked to a platform account also has requests filed directly by
    // that account (requester_user_id) — read those too, and merge.
    if (clientUserId) {
      queries.push(apiGet<RelatedApiResponse>("/api/v1/service-requests", { requester_user_id: clientUserId, limit: RELATED_FETCH_LIMIT }));
    }

    Promise.all(queries)
      .then((results) => {
        // The route reports a failed query as HTTP 200 with { data: [], degraded: true }
        // — a plain .catch never sees that, so it is checked explicitly here. ANY
        // failed leg makes the merged list untrustworthy, not just the leg that failed.
        for (const res of results) {
          if (!res || res.degraded || !Array.isArray(res.data)) {
            throw new Error("تعذّر تحميل القضايا والاستشارات المرتبطة.");
          }
        }
        const byId = new Map<string, any>();
        let truncatedAny = false;
        for (const res of results as { data: any[]; total?: number | null }[]) {
          for (const r of res.data) byId.set(String(r.id), r);
          if (typeof res.total === "number" && res.total > res.data.length) truncatedAny = true;
        }

        const caseRows: RelatedRow[] = [];
        const consultRows: ConsultationRow[] = [];
        for (const r of byId.values()) {
          const type = String(r.type ?? "").toLowerCase();
          const status = mapRequestStatus(r.status);
          // CODE-F40: a case is said explicitly, by the cases list's own rule
          // (isLawyerCaseRow) — not "everything that is not a consultation".
          // The table also holds client cards, invoices, tasks, hearings and
          // AI/business orders; none of them is one of this client's cases.
          if (type !== "consultation" && !isLawyerCaseRow({ type: r.type, metadata: r.metadata ?? null })) continue;
          if (type === "consultation") {
            consultRows.push({
              id: String(r.id),
              title: String(r.title ?? "بدون عنوان"),
              date: formatDate(r.createdAt),
              status: status === "closed" ? "done" : "pending",
            });
          } else {
            caseRows.push({
              id: String(r.id),
              title: String(r.title ?? "بدون عنوان"),
              status,
              date: formatDate(r.createdAt),
              rawDate: typeof r.createdAt === "string" ? r.createdAt : null,
            });
          }
        }
        setCasesRead(listOk(caseRows));
        setConsultsRead(listOk(consultRows));
        setRelatedTruncated(truncatedAny);
      })
      .catch((e) => {
        console.error("[lawyer client detail] related fetch failed:", e);
        setRelatedError(e instanceof Error ? e.message : "تعذّر تحميل القضايا والاستشارات المرتبطة.");
        setCasesRead(listFailed<RelatedRow>());
        setConsultsRead(listFailed<ConsultationRow>());
      })
      .finally(() => setRelatedLoading(false));
  }, [clientId, clientUserId]);

  useEffect(() => {
    if (clientState === "ready") loadRelated();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientState, clientId, clientUserId]);

  const casesView    = listViewState(relatedLoading, casesRead);
  const consultsView = listViewState(relatedLoading, consultsRead);
  const relatedCases    = itemsOf(casesRead);
  const relatedConsults = itemsOf(consultsRead);

  // «أول تعامل» — the card's own date, or the earliest linked request. Omitted
  // entirely (not "—") when neither source has one.
  const earliestRequestDate = useMemo(() => {
    const dates = relatedCases.map(r => r.rawDate).filter((d): d is string => !!d);
    if (dates.length === 0) return null;
    return dates.reduce((min, d) => (d < min ? d : min));
  }, [relatedCases]);
  const firstEngagement = client?.firstEngagementOn ?? earliestRequestDate;

  // ── Confidential notes ────────────────────────────────────────────────────
  const [notesRead, setNotesRead] = useState<ListRead<LawyerClientNote> | null>(null);
  const [notesLoading, setNotesLoading] = useState(false);
  const [noteBody, setNoteBody] = useState("");
  const [noteVisibility, setNoteVisibility] = useState<NoteVisibility>("private");
  // A-35: «للمكتب» is not offered to a lawyer with no active firm (the server refuses it).
  const sessionUser = useUser();
  const firmNoteReason = firmScopeUnavailableReason({
    userType: sessionUser.userType,
    membershipState: sessionUser.membershipState,
    hasFirmMembership: !!sessionUser.firmMembership,
  });
  // R30 Q17: a card in his personal space has no office to share its notes with.
  const privateCard = isPrivateParent(sessionUser.userType, client?.firmId);
  const [addingNote, setAddingNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [deletingNoteId, setDeletingNoteId] = useState<string | null>(null);
  // CODE-F36: «حذف» archives. The note just archived (for «تراجع»), the
  // «المؤرشفة» list, and whether the database has the archive yet (20261030_30).
  const [undoNote, setUndoNote] = useState<LawyerClientNote | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [archivedRead, setArchivedRead] = useState<ListRead<LawyerClientNote> | null>(null);
  const [archiveAvailable, setArchiveAvailable] = useState(true);
  const [archivedLoading, setArchivedLoading] = useState(false);
  const [restoringNoteId, setRestoringNoteId] = useState<string | null>(null);

  const loadNotes = useCallback(() => {
    setNotesLoading(true);
    getClientNotes(clientId)
      .then(setNotesRead)
      .finally(() => setNotesLoading(false));
  }, [clientId]);

  // A-21: notes live on a card — an account with no card has none to read.
  useEffect(() => { if (clientState === "ready" && client?.source === "card") loadNotes(); }, [clientState, client?.source, loadNotes]);

  const notesView = listViewState(notesLoading, notesRead);
  const notes = itemsOf(notesRead);

  const submitNote = async () => {
    const body = noteBody.trim();
    if (!body || addingNote) return;
    setAddingNote(true);
    setNoteError(null);
    try {
      await addClientNote(clientId, { body, visibility: noteVisibility });
      setNoteBody("");
      loadNotes();
    } catch (e) {
      setNoteError(e instanceof Error ? e.message : "تعذّر حفظ الملاحظة.");
    } finally {
      setAddingNote(false);
    }
  };

  const loadArchivedNotes = useCallback(() => {
    setArchivedLoading(true);
    getArchivedClientNotes(clientId)
      .then(({ read, available }) => { setArchivedRead(read); setArchiveAvailable(available); })
      .finally(() => setArchivedLoading(false));
  }, [clientId]);
  const archivedView = listViewState(archivedLoading, archivedRead);
  const archivedNotes = itemsOf(archivedRead);

  // CODE-F36: was a hard DELETE with no confirm and no way back. Now the row is
  // archived on the server (kept until restored — no automatic purge) and the
  // banner offers «تراجع». The banner names what the SERVER returned; a
  // failure (e.g. 503 before migration 20261030_30) says nothing was deleted.
  const removeNote = async (noteId: string) => {
    setDeletingNoteId(noteId);
    setNoteError(null);
    try {
      const archived = await archiveClientNote(clientId, noteId);
      setUndoNote(archived);
      loadNotes();
      if (showArchived) loadArchivedNotes();
    } catch (e) {
      setNoteError(e instanceof Error ? e.message : "تعذّرت أرشفة الملاحظة — لم يُحذف شيء.");
    } finally {
      setDeletingNoteId(null);
    }
  };

  const restoreNote = async (noteId: string) => {
    setRestoringNoteId(noteId);
    setNoteError(null);
    try {
      await restoreClientNote(clientId, noteId);
      setUndoNote(prev => (prev?.id === noteId ? null : prev));
      loadNotes();
      if (showArchived) loadArchivedNotes();
    } catch (e) {
      setNoteError(e instanceof Error ? e.message : "تعذّرت استعادة الملاحظة.");
    } finally {
      setRestoringNoteId(null);
    }
  };

  // ── Inline edit panel ─────────────────────────────────────────────────────
  const [isEditing, setIsEditing] = useState(false);
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editCity, setEditCity] = useState("");
  const [editFlags, setEditFlags] = useState<Set<ClientFlag>>(new Set());
  const [editRating, setEditRating] = useState<number | null>(null);
  const [editFeeTotal, setEditFeeTotal] = useState("");
  const [editFeePaid, setEditFeePaid] = useState("");
  const [editStatus, setEditStatus] = useState<ClientStatus>("active");
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const openEdit = () => {
    if (!client) return;
    setEditPhone(client.phone ?? "");
    setEditEmail(client.email ?? "");
    setEditCity(client.city ?? "");
    setEditFlags(new Set(client.flags));
    setEditRating(client.rating);
    setEditFeeTotal(client.feeTotalSar !== null ? String(client.feeTotalSar) : "");
    setEditFeePaid(client.feePaidSar !== null ? String(client.feePaidSar) : "");
    setEditStatus(client.status);
    setEditError(null);
    setIsEditing(true);
  };

  const toggleEditFlag = (f: ClientFlag) =>
    setEditFlags(prev => { const s = new Set(prev); s.has(f) ? s.delete(f) : s.add(f); return s; });

  const saveEdit = async () => {
    if (!client || savingEdit) return;
    // LIVE-F22 — same format rules as the add modal and the API route
    // (contactFieldRules.ts). Both stay optional on a card; the typed values
    // stay in the inputs when refused.
    const phoneCheck = checkSaudiPhone(editPhone, { allowUnified: client.clientType === "company" });
    if (!phoneCheck.ok) {
      setEditError(phoneCheck.error);
      return;
    }
    const emailCheck = checkOptionalEmail(editEmail);
    if (!emailCheck.ok) {
      setEditError(emailCheck.error);
      return;
    }
    const totalTrim = editFeeTotal.trim();
    const paidTrim = editFeePaid.trim();
    const totalNum = totalTrim ? Number(totalTrim) : undefined;
    const paidNum = paidTrim ? Number(paidTrim) : undefined;
    if (totalTrim && !isMoneyFigure(totalNum)) {
      setEditError("إجمالي الأتعاب يجب أن يكون رقمًا غير سالب.");
      return;
    }
    if (paidTrim && !isMoneyFigure(paidNum)) {
      setEditError("المبلغ المقدّم يجب أن يكون رقمًا غير سالب.");
      return;
    }
    // Validate against the state the row will actually be in after this save —
    // a field left blank here keeps its CURRENT value on the server, so the
    // pair check must use that value, not "unset".
    const effectiveTotal = totalNum !== undefined ? totalNum : client.feeTotalSar;
    const effectivePaid = paidNum !== undefined ? paidNum : client.feePaidSar;
    const feeIssue = feePairIssue(effectiveTotal, effectivePaid);
    if (feeIssue) {
      setEditError(feeIssue);
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    const patch: UpdateLawyerClientInput = {
      phone: phoneCheck.value ?? "",
      email: emailCheck.value ?? "",
      city: editCity.trim(),
      flags: Array.from(editFlags),
      status: editStatus,
    };
    // The rating field has a dedicated "مسح" (clear) control (see the star
    // row below): when the lawyer uses it, editRating goes to null while the
    // server still holds the old value — that must be sent as an explicit
    // clear, not omitted. The DTO's `rating` has no null variant, so the
    // clear is carried through a widened payload cast rather than patch
    // itself. The fee fields have no such control (an ambiguous blank input
    // can't tell "leave as-is" from "clear"), so they stay as a known,
    // disclosed gap: a blank field there leaves the current server value
    // untouched rather than being sent as a clear.
    const ratingPatch: { rating?: number | null } = {};
    if (editRating !== null) {
      ratingPatch.rating = editRating;
    } else if (client.rating !== null) {
      ratingPatch.rating = null;
    }
    if (totalNum !== undefined) patch.feeTotalSar = totalNum;
    if (paidNum !== undefined) patch.feePaidSar = paidNum;

    try {
      const updated = await updateLawyerClient(client.id, { ...patch, ...ratingPatch } as UpdateLawyerClientInput);
      setClient(updated);
      setIsEditing(false);
    } catch (e) {
      setEditError(e instanceof Error ? e.message : "تعذّر حفظ التعديلات.");
    } finally {
      setSavingEdit(false);
    }
  };

  // ── Shared styling ─────────────────────────────────────────────────────────
  const card = isDark
    ? "rounded-2xl border border-white/[0.06] bg-zinc-900/60"
    : "rounded-2xl border border-slate-100 bg-white shadow-[0_2px_12px_-4px_rgba(0,0,0,0.06)]";
  const inputCls = `w-full px-3 py-2 rounded-lg border text-[12px] outline-none transition-colors ${
    isDark
      ? "border-white/[0.08] bg-white/[0.03] text-zinc-200 placeholder:text-zinc-600 focus:border-royal/50"
      : "border-slate-200 bg-white text-slate-700 placeholder:text-slate-400 focus:border-royal/50"
  }`;
  const labelCls = `text-[10px] font-bold mb-1 block ${isDark ? "text-zinc-500" : "text-slate-400"}`;

  const STATUS_CASE = {
    active:  { label: "نشطة",  dot: "bg-emerald-500", text: "text-emerald-500" },
    pending: { label: "معلقة", dot: "bg-amber-500",    text: "text-amber-500" },
    closed:  { label: "مغلقة", dot: "bg-slate-400",    text: "text-slate-400" },
  };

  // ── Loading / notfound / unreadable ───────────────────────────────────────
  if (clientState === "loading") {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3" dir="rtl">
        <div className="inline-block w-8 h-8 rounded-full border-2 border-[#0B3D2E]/30 border-t-[#0B3D2E] animate-spin" />
        <p className={isDark ? "text-zinc-500" : "text-slate-400"}>جاري تحميل بيانات الموكّل...</p>
      </div>
    );
  }

  if (clientState === "unreadable") {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3" dir="rtl">
        <Warning size={40} weight="duotone" className="text-red-500" />
        <p className={`text-lg font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>{clientErrorMsg}</p>
        <p className={`text-[12px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>لم تنجح القراءة — هذا لا يعني أن الموكّل غير موجود.</p>
        <button onClick={loadClient} className="flex items-center gap-1.5 text-sm font-bold text-royal hover:underline">
          <ArrowClockwise size={14} /> إعادة المحاولة
        </button>
        <Link href={`${base}/clients`} className="text-sm text-royal hover:underline flex items-center gap-1">
          <CaretLeft size={12} /> العودة لدليل الموكّلين
        </Link>
      </div>
    );
  }

  if (clientState === "notfound" || !client) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3" dir="rtl">
        <User size={40} className={isDark ? "text-zinc-700" : "text-slate-300"} />
        <p className={`text-lg font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>الموكّل غير موجود</p>
        <Link href={`${base}/clients`} className="text-sm text-royal hover:underline flex items-center gap-1">
          <CaretLeft size={12} /> العودة لدليل الموكّلين
        </Link>
      </div>
    );
  }

  // ── Ready ──────────────────────────────────────────────────────────────────
  // A-22: the request counts could not be read — said «—», never 0.
  const statsUnreadable = (client as LawyerClient & { statsUnreadable?: boolean }).statsUnreadable === true;
  const hasFees = client.feeTotalSar !== null;
  const outstanding = hasFees ? (client.feeTotalSar as number) - (client.feePaidSar ?? 0) : null;
  const payPct = hasFees && (client.feeTotalSar as number) > 0
    ? Math.round(((client.feePaidSar ?? 0) / (client.feeTotalSar as number)) * 100)
    : null;

  const hasIdentityFacts =
    client.clientType === "individual"
      ? client.hasNationalId || !!client.powerOfAttorneyNo
      : client.clientType === "company"
        ? !!client.commercialRegisterNo || !!client.taxNumber || !!client.unifiedNumber700
        : false;

  return (
    <div className="max-w-[1100px] mx-auto space-y-5 pb-10" dir="rtl">

      {/* Breadcrumb */}
      <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
        className="flex items-center gap-1.5 text-[12px]">
        <Link href={`${base}/clients`} className={`hover:underline ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-400 hover:text-slate-600"}`}>
          الموكّلون
        </Link>
        <CaretLeft size={10} className={isDark ? "text-zinc-700" : "text-slate-300"} />
        <span className={isDark ? "text-zinc-300" : "text-slate-700"}>{client.name}</span>
      </motion.div>

      {/* Linked-account confirmation — the counts the server just moved onto
          this card, echoed straight from updateLawyerClient's response. */}
      {linkedBanner && (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
          className={`rounded-2xl p-4 border flex items-center gap-3 ${isDark ? "border-emerald-500/20 bg-emerald-500/5" : "border-emerald-200 bg-emerald-50"}`}>
          <LinkSimple size={18} className="text-emerald-500 flex-shrink-0" />
          <p className={`text-[12px] font-semibold flex-1 ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>{linkedBanner}</p>
          <button onClick={() => setLinkedBanner(null)}
            className={`flex-shrink-0 ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-400 hover:text-slate-600"}`}>
            <X size={14} />
          </button>
        </motion.div>
      )}

      {/* Related-fetch error banner */}
      {relatedError && (
        <div className={`rounded-2xl p-4 border flex items-center gap-3 ${isDark ? "border-red-500/20 bg-red-500/5" : "border-red-200 bg-red-50"}`}>
          <Warning size={18} className="text-red-500 flex-shrink-0" />
          <p className={`text-[12px] font-semibold flex-1 ${isDark ? "text-red-400" : "text-red-600"}`}>
            {relatedError} — القائمتان أدناه لا تعرضان بيانات لأن القراءة لم تنجح، لا لأن الموكّل بلا سجلات.
          </p>
          {isSupabaseMode && (
            <button onClick={loadRelated} className="flex items-center gap-1.5 text-[11px] font-bold text-red-500 hover:underline flex-shrink-0">
              <ArrowClockwise size={13} /> إعادة المحاولة
            </button>
          )}
        </div>
      )}

      {relatedTruncated && !relatedError && (
        <div className={`rounded-2xl px-4 py-2.5 border flex items-center gap-2 text-[11px] ${
          isDark ? "border-amber-500/20 bg-amber-500/[0.06] text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700"
        }`}>
          <Warning size={14} weight="fill" className="flex-shrink-0" />
          <span>لهذا الموكّل سجلات أكثر مما يعرضه هذا الصفحة — القائمتان أدناه غير مكتملتين.</span>
        </div>
      )}

      {/* ── Hero Card ─────────────────────────────────────────────────────────── */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
        className={`${card} overflow-hidden`}>
        <div className={`h-1.5 w-full ${client.flags.includes("vip") ? "bg-gradient-to-l from-amber-400 to-amber-600" : client.flags.includes("urgent") ? "bg-gradient-to-l from-red-400 to-red-600" : "bg-gradient-to-l from-[#0B3D2E] to-[#1a6b4e]"}`} />

        <div className="p-5 flex flex-col sm:flex-row gap-5">
          <div className="flex items-start gap-4 flex-1">
            <div className={`w-16 h-16 rounded-2xl flex items-center justify-center flex-shrink-0 text-xl font-black shadow-sm ${client.clientType === "company" ? "bg-indigo-500/10 text-indigo-500" : "bg-[#0B3D2E]/10 text-[#0B3D2E] dark:text-emerald-400"}`}>
              {client.clientType === "company" ? <Buildings size={28} weight="duotone" /> : client.name.charAt(0)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <h1 className={`text-xl font-black ${isDark ? "text-white" : "text-slate-800"}`}
                  style={{ fontFamily: "var(--font-brand)" }}>{client.name}</h1>
                <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${isDark ? "bg-white/[0.06] text-zinc-400" : "bg-slate-100 text-slate-500"}`}>
                  {client.source === "card" ? "بطاقة موكّل" : "حساب منصة بلا بطاقة"}
                </span>
                <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                  client.status === "active" ? isDark ? "bg-emerald-500/10 text-emerald-400" : "bg-emerald-50 text-emerald-600"
                  : isDark ? "bg-white/[0.06] text-zinc-500" : "bg-slate-100 text-slate-500"
                }`}>{STATUS_LABEL[client.status]}</span>
                {/* Stars only when the lawyer actually rated this client. */}
                {client.rating !== null && (
                  <div className="flex">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star key={i} size={11} weight={i < (client.rating ?? 0) ? "fill" : "regular"}
                        className={i < (client.rating ?? 0) ? "text-amber-400" : isDark ? "text-zinc-700" : "text-slate-200"} />
                    ))}
                  </div>
                )}
              </div>
              {client.flags.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-2">
                  {client.flags.map(f => {
                    const fc = FLAG_CONFIG[f];
                    if (!fc) return null;
                    return (
                      <span key={f} className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${fc.bg} ${fc.color}`}>
                        {fc.emoji} {fc.label}
                      </span>
                    );
                  })}
                </div>
              )}
              <div className={`flex flex-wrap gap-4 text-[11px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                {client.phone && <span className="flex items-center gap-1"><Phone size={10} /> {client.phone}</span>}
                {client.email && <span className="flex items-center gap-1"><EnvelopeSimple size={10} /> <span dir="ltr">{client.email}</span></span>}
                {client.city && <span className="flex items-center gap-1"><MapPin size={10} /> {client.city}</span>}
                {client.lastActivity && (
                  <span className="flex items-center gap-1"><CalendarBlank size={10} /> آخر نشاط: {formatDate(client.lastActivity)}</span>
                )}
              </div>

              {/* Identity block — never a raw ID, only what the DB actually says was recorded. */}
              {hasIdentityFacts && (
                <div className={`flex flex-wrap gap-4 mt-2 pt-2 border-t text-[11px] ${isDark ? "border-white/[0.05] text-zinc-400" : "border-slate-100 text-slate-500"}`}>
                  {client.clientType === "individual" && client.hasNationalId && (
                    <span className="flex items-center gap-1"><IdentificationCard size={11} className="text-emerald-500" /> الهوية: مسجَّلة ✓</span>
                  )}
                  {client.clientType === "individual" && client.powerOfAttorneyNo && (
                    <span className="flex items-center gap-1"><IdentificationCard size={11} /> الوكالة: {client.powerOfAttorneyNo}</span>
                  )}
                  {client.clientType === "company" && client.commercialRegisterNo && (
                    <span className="flex items-center gap-1"><Buildings size={11} /> السجل التجاري: {client.commercialRegisterNo}</span>
                  )}
                  {client.clientType === "company" && client.taxNumber && (
                    <span className="flex items-center gap-1"><Buildings size={11} /> الرقم الضريبي: {client.taxNumber}</span>
                  )}
                  {client.clientType === "company" && client.unifiedNumber700 && (
                    <span className="flex items-center gap-1"><Buildings size={11} /> الرقم الموحد: {client.unifiedNumber700}</span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Edit affordance + platform-account link controls (A2). A "card"
              gets تعديل plus a link chip/button; a "profile" row (a platform
              account with requests but no card yet — its `id` IS the
              account's user id, see the DTO note at the top of this file)
              gets a button that makes it one instead of the old dead end
              that only said editing was impossible. */}
          <div className="flex-shrink-0 flex flex-col items-end gap-2">
            {client.source === "card" ? (
              <>
                {!isEditing && (
                  <button onClick={openEdit}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-bold transition-colors ${
                      isDark ? "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1]" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}>
                    <PencilSimple size={13} /> تعديل
                  </button>
                )}
                {client.clientUserId ? (
                  <div className="flex items-center gap-1.5">
                    <span className={`flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-full ${isDark ? "bg-emerald-500/10 text-emerald-400" : "bg-emerald-50 text-emerald-600"}`}>
                      <LinkSimple size={11} /> مربوطة بحساب على المنصّة
                    </span>
                    {!unlinkConfirmOpen ? (
                      <button onClick={() => setUnlinkConfirmOpen(true)}
                        className={`text-[10px] font-bold ${isDark ? "text-zinc-500 hover:text-red-400" : "text-slate-400 hover:text-red-500"}`}>
                        فكّ الربط
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 text-[10px]">
                        <span className={isDark ? "text-zinc-500" : "text-slate-400"}>تأكيد الفكّ؟</span>
                        <button onClick={confirmUnlink} disabled={unlinking}
                          className="font-bold text-red-500 hover:underline disabled:opacity-50">
                          {unlinking ? "…" : "نعم"}
                        </button>
                        <button onClick={() => setUnlinkConfirmOpen(false)} disabled={unlinking}
                          className={`font-bold ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-400 hover:text-slate-600"}`}>
                          إلغاء
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <button onClick={openLinkModal}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold transition-colors ${
                      isDark ? "bg-royal/15 text-royal hover:bg-royal/20" : "bg-royal/10 text-royal hover:bg-royal/15"
                    }`}>
                    <LinkSimple size={13} /> ربط بحساب على المنصّة
                  </button>
                )}
                {unlinkError && <p className="text-[10px] font-semibold text-red-500 max-w-[200px] text-left">{unlinkError}</p>}
              </>
            ) : (
              <>
                <button onClick={createCardForProfile} disabled={creatingCard}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-bold bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0a3328] disabled:opacity-50 transition-colors">
                  <IdentificationCard size={13} /> {creatingCard ? "جارٍ الإنشاء…" : "إنشاء بطاقة موكّل لهذا الحساب"}
                </button>
                {createCardError && <p className="text-[10px] font-semibold text-red-500 max-w-[200px] text-left">{createCardError}</p>}
              </>
            )}
          </div>
        </div>

        {/* Inline edit panel */}
        {isEditing && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}
            className={`px-5 pb-5 border-t ${isDark ? "border-white/[0.05]" : "border-slate-100"}`}>
            <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>الهاتف</label>
                <input value={editPhone} onChange={e => setEditPhone(e.target.value)} className={inputCls} placeholder="05xxxxxxxx" dir="ltr" type="tel" />
              </div>
              <div>
                <label className={labelCls}>البريد الإلكتروني</label>
                <input value={editEmail} onChange={e => setEditEmail(e.target.value)} className={inputCls} placeholder="name@example.com" dir="ltr" />
              </div>
              <div>
                <label className={labelCls}>المدينة</label>
                <input value={editCity} onChange={e => setEditCity(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>الحالة</label>
                <select value={editStatus} onChange={e => setEditStatus(e.target.value as ClientStatus)} className={inputCls}>
                  <option value="active">نشط</option>
                  <option value="inactive">غير نشط</option>
                  <option value="archived">مؤرشف</option>
                </select>
              </div>
              <div>
                <label className={labelCls}>إجمالي الأتعاب (ر.س)</label>
                <input value={editFeeTotal} onChange={e => setEditFeeTotal(latinAmountInput(e.target.value))} className={inputCls} placeholder="بلا تغيير" inputMode="decimal" dir="ltr" />
              </div>
              <div>
                <label className={labelCls}>المبلغ المسدّد (ر.س)</label>
                <input value={editFeePaid} onChange={e => setEditFeePaid(latinAmountInput(e.target.value))} className={inputCls} placeholder="بلا تغيير" inputMode="decimal" dir="ltr" />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>التقييم</label>
                <div className="flex items-center gap-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <button key={i} type="button" onClick={() => setEditRating(i + 1)}>
                      <Star size={18} weight={editRating !== null && i < editRating ? "fill" : "regular"}
                        className={editRating !== null && i < editRating ? "text-amber-400" : isDark ? "text-zinc-700" : "text-slate-200"} />
                    </button>
                  ))}
                  {editRating !== null && (
                    <button type="button" onClick={() => setEditRating(null)}
                      className={`text-[10px] font-semibold ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-400 hover:text-slate-600"}`}>
                      مسح
                    </button>
                  )}
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>التصنيفات</label>
                <div className="flex flex-wrap gap-2">
                  {CLIENT_FLAGS.map(f => {
                    const fc = FLAG_CONFIG[f];
                    const active = editFlags.has(f);
                    return (
                      <button key={f} type="button" onClick={() => toggleEditFlag(f)}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-bold transition-all ${
                          active ? `${fc.bg} ${fc.color} border-current/30` : isDark ? "border-white/[0.06] text-zinc-500" : "border-slate-200 text-slate-500"
                        }`}>
                        {fc.emoji} {fc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {editError && (
              <p className="mt-3 text-[11px] font-semibold text-red-500">{editError}</p>
            )}

            <div className="flex items-center gap-2 mt-4">
              <button onClick={saveEdit} disabled={savingEdit}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12px] font-bold bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0a3328] disabled:opacity-50 transition-colors">
                <FloppyDisk size={14} /> {savingEdit ? "جارٍ الحفظ…" : "حفظ التعديلات"}
              </button>
              <button onClick={() => setIsEditing(false)} disabled={savingEdit}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-[12px] font-bold transition-colors ${
                  isDark ? "text-zinc-400 hover:bg-white/[0.05]" : "text-slate-500 hover:bg-slate-100"
                }`}>
                <X size={14} /> إلغاء
              </button>
            </div>
          </motion.div>
        )}
      </motion.div>

      {/* ── KPI Stats ─────────────────────────────────────────────────────────── */}
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 }}
        className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { icon: Gavel,    label: "طلبات نشطة", value: statsUnreadable ? "—" : client.activeCount, color: "text-emerald-500", sub: statsUnreadable ? "تعذّرت القراءة" : `${client.closedCount} مغلقة` },
          {
            icon: ChatDots,
            label: "الاستشارات",
            value: consultsView === "ready" || consultsView === "empty" ? relatedConsults.length : "—",
            color: "text-blue-500",
            sub: consultsView === "loading" ? "جارٍ القراءة"
              : consultsView === "unreadable" ? "تعذّرت القراءة"
              : "مسجّلة",
          },
          ...(hasFees ? [{
            icon: CurrencyCircleDollar,
            label: "إجمالي الأتعاب",
            value: `${(client.feeTotalSar as number).toLocaleString()} ر.س`,
            color: (outstanding ?? 0) > 0 ? "text-red-500" : "text-emerald-500",
            sub: (outstanding ?? 0) > 0 ? `متبقي ${(outstanding as number).toLocaleString()} ر.س` : "مسدّدة بالكامل",
          }] : []),
        ].map((kpi, i) => (
          <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 + i * 0.04 }}
            className={`${card} p-4`}>
            <div className="flex items-start justify-between mb-2">
              <kpi.icon size={18} className={kpi.color} weight="duotone" />
            </div>
            <p className={`text-xl font-black mb-0.5 ${isDark ? "text-white" : "text-slate-800"}`}>{kpi.value}</p>
            <p className={`text-[10px] font-semibold ${isDark ? "text-zinc-500" : "text-slate-400"}`}>{kpi.label}</p>
            <p className={`text-[10px] mt-0.5 ${isDark ? "text-zinc-700" : "text-slate-300"}`}>{kpi.sub}</p>
          </motion.div>
        ))}
      </motion.div>

      {/* ── Main Grid ─────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

        {/* Left column: Cases + Consultations */}
        <div className="lg:col-span-2 space-y-4">

          {/* Cases */}
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.10 }}
            className={`${card} overflow-hidden`}>
            <div className={`flex items-center justify-between px-4 py-3 border-b ${isDark ? "border-white/[0.05]" : "border-slate-100"}`}>
              <div className="flex items-center gap-2">
                <Gavel size={15} className="text-[#0B3D2E] dark:text-emerald-400" weight="duotone" />
                <span className={`text-[13px] font-black ${isDark ? "text-zinc-200" : "text-slate-700"}`}>القضايا</span>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isDark ? "bg-white/[0.06] text-zinc-500" : "bg-slate-100 text-slate-500"}`}>
                  {casesView === "ready" || casesView === "empty" ? relatedCases.length : "—"}
                </span>
              </div>
              <Link href={`${base}/cases?client=${clientId}`}
                className={`text-[11px] font-semibold flex items-center gap-0.5 ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-400 hover:text-royal"}`}>
                عرض الكل <ArrowLeft size={10} />
              </Link>
            </div>
            {casesView === "loading" ? (
              <div className="p-8 text-center">
                <div className="inline-block w-6 h-6 rounded-full border-2 border-[#0B3D2E]/30 border-t-[#0B3D2E] animate-spin" />
                <p className={`text-[12px] mt-2 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>جارٍ قراءة القضايا…</p>
              </div>
            ) : casesView === "unreadable" ? (
              <div className="p-8 text-center">
                <Warning size={28} weight="duotone" className="mx-auto mb-2 text-red-500" />
                <p className={`text-[12px] font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>تعذّرت قراءة القضايا</p>
                <p className={`text-[11px] mt-1 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                  هذه ليست قائمة فارغة — قد تكون لهذا الموكّل قضايا لم تُقرأ.
                </p>
              </div>
            ) : casesView === "empty" ? (
              <div className="p-8 text-center">
                <Scales size={28} className={`mx-auto mb-2 ${isDark ? "text-zinc-700" : "text-slate-300"}`} weight="duotone" />
                <p className={`text-[12px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>لا توجد قضايا</p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.04] dark:divide-white/[0.04]">
                {relatedCases.map(c => {
                  const st = STATUS_CASE[c.status];
                  return (
                    <Link key={c.id} href={`${base}/cases/${c.id}`}
                      className={`flex items-center gap-3 px-4 py-3 hover:bg-royal/[0.03] transition-colors group`}>
                      <div className={`w-2 h-2 rounded-full flex-shrink-0 ${st.dot}`} />
                      <div className="flex-1 min-w-0">
                        <p className={`text-[13px] font-semibold truncate ${isDark ? "text-zinc-200" : "text-slate-700"}`}>{c.title}</p>
                        <p className={`text-[10px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>{c.date}</p>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${isDark ? "bg-white/[0.06]" : "bg-slate-100"} ${st.text}`}>{st.label}</span>
                      <ArrowLeft size={12} className={`flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity ${isDark ? "text-zinc-500" : "text-slate-400"}`} />
                    </Link>
                  );
                })}
              </div>
            )}
          </motion.div>

          {/* Consultations */}
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.16 }}
            className={`${card} overflow-hidden`}>
            <div className={`flex items-center justify-between px-4 py-3 border-b ${isDark ? "border-white/[0.05]" : "border-slate-100"}`}>
              <div className="flex items-center gap-2">
                <ChatDots size={15} className="text-blue-500" weight="duotone" />
                <span className={`text-[13px] font-black ${isDark ? "text-zinc-200" : "text-slate-700"}`}>الاستشارات</span>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isDark ? "bg-white/[0.06] text-zinc-500" : "bg-slate-100 text-slate-500"}`}>
                  {consultsView === "ready" || consultsView === "empty" ? relatedConsults.length : "—"}
                </span>
              </div>
            </div>
            {consultsView === "loading" ? (
              <div className="p-8 text-center">
                <div className="inline-block w-6 h-6 rounded-full border-2 border-[#0B3D2E]/30 border-t-[#0B3D2E] animate-spin" />
                <p className={`text-[12px] mt-2 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>جارٍ قراءة الاستشارات…</p>
              </div>
            ) : consultsView === "unreadable" ? (
              <div className="p-8 text-center">
                <Warning size={28} weight="duotone" className="mx-auto mb-2 text-red-500" />
                <p className={`text-[12px] font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>تعذّرت قراءة الاستشارات</p>
                <p className={`text-[11px] mt-1 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                  هذه ليست قائمة فارغة — قد تكون لهذا الموكّل استشارات لم تُقرأ.
                </p>
              </div>
            ) : consultsView === "empty" ? (
              <div className="p-8 text-center">
                <ChatDots size={28} className={`mx-auto mb-2 ${isDark ? "text-zinc-700" : "text-slate-300"}`} weight="duotone" />
                <p className={`text-[12px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>لا توجد استشارات</p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.03]">
                {relatedConsults.map(q => (
                  <div key={q.id} className="flex items-center gap-3 px-4 py-3">
                    {q.status === "done"
                      ? <CheckCircle size={14} className="text-emerald-500 flex-shrink-0" weight="duotone" />
                      : <Clock size={14} className="text-amber-500 flex-shrink-0" weight="duotone" />}
                    <div className="flex-1 min-w-0">
                      <p className={`text-[13px] font-semibold truncate ${isDark ? "text-zinc-200" : "text-slate-700"}`}>{q.title}</p>
                      <p className={`text-[10px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                        {q.status === "done" ? "منتهية" : "قيد الانتظار"}{q.date ? ` · ${q.date}` : ""}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </motion.div>

          {/* N01-7: عقود هذا الموكّل (contracts.lawyer_client_id) — read-only */}
          {/* A-21: an account with no card has its contracts by the account. */}
          {client.source === "profile"
            ? <LinkedContractsList clientUserId={client.clientUserId ?? clientId} isDark={isDark} basePath={base} />
            : <LinkedContractsList lawyerClientId={clientId} isDark={isDark} basePath={base} />}
        </div>

        {/* Right column: Financial position + Notes */}
        <div className="space-y-4">

          {/* Financial position — item 81. The fee agreement the lawyer typed
              in, not a payment record: no payment provider is connected. */}
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}
            className={`${card} p-4`}>
            <p className={`text-[10px] font-bold uppercase tracking-widest mb-3 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>الوضع المالي</p>
            {!hasFees ? (
              <p className={`text-[12px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>لا اتفاق أتعاب مسجَّلاً</p>
            ) : (
              <>
                <div className="flex items-end justify-between mb-2">
                  <div>
                    <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>إجمالي الأتعاب</p>
                    <p className={`text-base font-black ${isDark ? "text-white" : "text-slate-800"}`}>{(client.feeTotalSar as number).toLocaleString()} <span className="text-[10px] font-normal">ر.س</span></p>
                  </div>
                  <div className="text-left">
                    <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>مسدّد</p>
                    <p className={`text-base font-black ${isDark ? "text-white" : "text-slate-800"}`}>{(client.feePaidSar ?? 0).toLocaleString()} <span className="text-[10px] font-normal">ر.س</span></p>
                  </div>
                </div>
                {(outstanding ?? 0) > 0 && (
                  <p className="text-[12px] font-bold text-red-500 mb-2">متبقٍ: {(outstanding as number).toLocaleString()} ر.س</p>
                )}
                {payPct !== null && (
                  <div className={`h-3 rounded-full overflow-hidden ${isDark ? "bg-white/[0.06]" : "bg-slate-100"}`}>
                    <div
                      className={`h-full rounded-full transition-all ${payPct === 100 ? "bg-emerald-500" : payPct >= 50 ? "bg-amber-500" : "bg-red-500"}`}
                      style={{ width: `${payPct}%` }} />
                  </div>
                )}
                {payPct !== null && (
                  <p className={`text-[9px] font-bold mt-1 text-left ${payPct === 100 ? "text-emerald-500" : payPct >= 50 ? "text-amber-500" : "text-red-500"}`}>{payPct}% مسدّد</p>
                )}
                <p className={`text-[9px] mt-2 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                  أرقام مُدخَلة يدوياً — لا يوجد سجل مدفوعات في النظام.
                </p>
              </>
            )}
            {firstEngagement && (
              <div className={`flex items-center justify-between mt-3 pt-3 border-t text-[11px] ${isDark ? "border-white/[0.05] text-zinc-500" : "border-slate-100 text-slate-400"}`}>
                <span>أول تعامل</span>
                <span className={`font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>{formatDate(firstEngagement)}</span>
              </div>
            )}
          </motion.div>

          {/* Confidential notes. A-21: they are kept on a client card — an
              account with no card is offered the card first. */}
          {client.source === "profile" ? (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.22 }}
            className={`${card} p-4`}>
            <div className="flex items-center gap-2 mb-2">
              <Notepad size={15} className="text-amber-500" weight="duotone" />
              <span className={`text-[13px] font-black ${isDark ? "text-zinc-200" : "text-slate-700"}`}>ملاحظات سرية</span>
            </div>
            <p className={`text-[11px] leading-relaxed ${isDark ? "text-zinc-400" : "text-slate-600"}`}>
              الملاحظات السرية تُحفظ على بطاقة الموكّل، وهذا الحساب بلا بطاقة بعد. أنشئ بطاقة أولاً، ثم أضف ملاحظاتك عليها.
            </p>
            <button onClick={createCardForProfile} disabled={creatingCard}
              className="mt-3 flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12px] font-bold bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0a3328] disabled:opacity-50 transition-colors">
              <IdentificationCard size={13} /> {creatingCard ? "جارٍ الإنشاء…" : "أنشئ بطاقة أولاً"}
            </button>
            {createCardError && <p className="mt-1.5 text-[10px] font-semibold text-red-500">{createCardError}</p>}
          </motion.div>
          ) : (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.22 }}
            className={`${card} overflow-hidden`}>
            <div className={`flex items-center justify-between px-4 py-3 border-b ${isDark ? "border-white/[0.05]" : "border-slate-100"}`}>
              <div className="flex items-center gap-2">
                <Notepad size={15} className="text-amber-500" weight="duotone" />
                <span className={`text-[13px] font-black ${isDark ? "text-zinc-200" : "text-slate-700"}`}>ملاحظات سرية</span>
                {(notesView === "ready" || notesView === "empty") && (
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isDark ? "bg-amber-500/10 text-amber-400" : "bg-amber-50 text-amber-600"}`}>{notes.length}</span>
                )}
              </div>
              <button type="button" aria-expanded={showArchived}
                onClick={() => { const next = !showArchived; setShowArchived(next); if (next) loadArchivedNotes(); }}
                className={`flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg transition-colors ${isDark ? "text-zinc-400 hover:bg-white/[0.06]" : "text-slate-500 hover:bg-slate-100"}`}>
                <Archive size={11} /> {showArchived ? "إخفاء المؤرشفة" : "المؤرشفة"}
              </button>
            </div>

            <div className={`px-4 py-2 flex items-start gap-1.5 text-[10px] border-b ${isDark ? "border-white/[0.05] bg-amber-500/[0.06] text-amber-400" : "border-slate-100 bg-amber-50 text-amber-700"}`}>
              <LockKey size={12} className="flex-shrink-0 mt-0.5" />
              {/* Owner decision ١٦٩: what each scope reaches, as RLS enforces it since
                  20261017_41 (no platform-admin read; a firm note carries the card's firm). */}
              <span><strong>من يرى هذه الملاحظات:</strong> {privateCard ? "أنت فقط، لأن بطاقة هذا الموكّل ليست من بطاقات مكتب." : "«خاصة بي» أنت فقط. «للمكتب» أعضاء مكتب هذا الموكّل النشطون."} الموكّل لا يراها أبداً.</span>
            </div>

            <div className="p-4">
              <div className={`flex flex-col gap-2 p-3 rounded-xl border ${isDark ? "border-white/[0.07] bg-white/[0.02]" : "border-slate-200 bg-slate-50"}`}>
                <textarea
                  value={noteBody} onChange={e => setNoteBody(e.target.value)}
                  placeholder="أضف ملاحظة جديدة..."
                  onKeyDown={e => { if (e.key === "Enter" && e.ctrlKey) submitNote(); }}
                  rows={2}
                  className={`w-full bg-transparent text-[12px] outline-none resize-none ${isDark ? "text-zinc-300 placeholder:text-zinc-600" : "text-slate-700 placeholder:text-slate-400"}`}
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 text-[10px]">
                    <button type="button" onClick={() => setNoteVisibility("private")}
                      className={`px-2 py-1 rounded-lg font-bold transition-colors ${
                        noteVisibility === "private"
                          ? isDark ? "bg-white/10 text-white" : "bg-slate-200 text-slate-700"
                          : isDark ? "text-zinc-600" : "text-slate-400"
                      }`}>خاصة بي</button>
                    {!privateCard && <button type="button" onClick={() => setNoteVisibility("firm")}
                      disabled={firmNoteReason !== null} title={firmNoteReason ?? undefined}
                      className={`px-2 py-1 rounded-lg font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                        noteVisibility === "firm"
                          ? isDark ? "bg-white/10 text-white" : "bg-slate-200 text-slate-700"
                          : isDark ? "text-zinc-600" : "text-slate-400"
                      }`}>للمكتب</button>}
                  </div>
                  <button onClick={submitNote}
                    disabled={!noteBody.trim() || addingNote}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 text-white text-[11px] font-bold hover:bg-amber-600 disabled:opacity-40 transition-all">
                    {addingNote ? "جارٍ الحفظ…" : "إضافة"}
                  </button>
                </div>
              </div>

              {noteError && <p role="alert" className="mt-2 text-[11px] font-semibold text-red-500">{noteError}</p>}

              {undoNote && (
                <div role="status" className={`mt-2 flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-[11px] ${isDark ? "bg-white/[0.04] text-zinc-300" : "bg-slate-100 text-slate-700"}`}>
                  <span>أُرشفت الملاحظة — محفوظة في «المؤرشفة» حتى تستعيدها.</span>
                  <span className="flex items-center gap-2">
                    <button type="button" onClick={() => restoreNote(undoNote.id)} disabled={restoringNoteId === undoNote.id}
                      className="flex items-center gap-1 font-bold text-royal hover:underline disabled:opacity-40">
                      <ArrowCounterClockwise size={11} /> {restoringNoteId === undoNote.id ? "جارٍ الاستعادة…" : "تراجع"}
                    </button>
                    <button type="button" onClick={() => setUndoNote(null)} aria-label="إغلاق التنبيه"
                      className={isDark ? "text-zinc-500 hover:text-zinc-300" : "text-slate-400 hover:text-slate-600"}>
                      <X size={11} />
                    </button>
                  </span>
                </div>
              )}

              {showArchived && (
                <div className={`mt-3 p-3 rounded-xl border border-dashed ${isDark ? "border-white/[0.08]" : "border-slate-200"}`}>
                  <p className={`text-[10px] font-bold mb-2 ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
                    ملاحظاتك المؤرشفة على هذا الموكّل — تبقى محفوظة حتى تستعيدها، ولا تُحذف تلقائياً.
                  </p>
                  {archivedView === "loading" && <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>جارٍ التحميل…</p>}
                  {archivedView === "unreadable" && (
                    <button onClick={loadArchivedNotes} className="flex items-center gap-1 text-[10px] font-bold text-royal hover:underline">
                      <ArrowClockwise size={11} /> تعذّرت قراءة المؤرشفة — إعادة المحاولة
                    </button>
                  )}
                  {archivedView === "empty" && (
                    <p className={`text-[11px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                      {archiveAvailable ? "لا توجد ملاحظات مؤرشفة." : "الأرشفة غير مفعّلة بعد على قاعدة البيانات — لا توجد ملاحظات مؤرشفة."}
                    </p>
                  )}
                  {archivedView === "ready" && (
                    <div className="space-y-1.5">
                      {archivedNotes.map(note => (
                        <div key={note.id} className={`flex items-start justify-between gap-2 p-2 rounded-lg text-[11px] ${isDark ? "bg-white/[0.02] text-zinc-400" : "bg-slate-50 text-slate-500"}`}>
                          <span className="min-w-0">
                            <span className="block">{note.body}</span>
                            <span className="text-[9px]">أُرشفت {note.archivedAt ? formatDate(note.archivedAt) : ""}</span>
                          </span>
                          <button type="button" onClick={() => restoreNote(note.id)} disabled={restoringNoteId === note.id}
                            className="flex-shrink-0 flex items-center gap-1 text-[10px] font-bold text-royal hover:underline disabled:opacity-40">
                            <ArrowCounterClockwise size={10} /> {restoringNoteId === note.id ? "جارٍ الاستعادة…" : "استعادة"}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="mt-3 space-y-2">
                {notesView === "loading" && (
                  <div className="text-center py-4">
                    <div className="inline-block w-5 h-5 rounded-full border-2 border-[#0B3D2E]/30 border-t-[#0B3D2E] animate-spin" />
                  </div>
                )}
                {notesView === "unreadable" && (
                  <div className="text-center py-4">
                    <p className={`text-[11px] font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>تعذّرت قراءة الملاحظات</p>
                    <p className={`text-[10px] mt-1 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>هذه ليست قائمة فارغة — قد توجد ملاحظات لم تُقرأ.</p>
                    <button onClick={loadNotes} className="mt-1.5 flex items-center gap-1 mx-auto text-[10px] font-bold text-royal hover:underline">
                      <ArrowClockwise size={11} /> إعادة المحاولة
                    </button>
                  </div>
                )}
                {notesView === "empty" && (
                  <p className={`text-center text-[11px] py-4 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>لا توجد ملاحظات بعد</p>
                )}
                {notesView === "ready" && notes.map(note => (
                  <motion.div key={note.id} layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}
                    className={`relative p-3 rounded-xl border text-[11px] leading-relaxed transition-all ${isDark ? "border-white/[0.05] bg-white/[0.02]" : "border-slate-100 bg-white"}`}>
                    <p className={`mb-1.5 ${isDark ? "text-zinc-300" : "text-slate-700"}`}>{note.body}</p>
                    <div className="flex items-center justify-between">
                      <span className={`flex items-center gap-2 text-[9px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                        {formatDate(note.createdAt)}
                        <span title={note.visibility === "firm" ? "من يراها: أعضاء مكتب الموكّل النشطون" : "من يراها: أنت فقط"} className={`px-1.5 py-0.5 rounded-full font-bold ${
                          note.visibility === "firm"
                            ? isDark ? "bg-indigo-500/10 text-indigo-400" : "bg-indigo-50 text-indigo-600"
                            : isDark ? "bg-white/[0.06] text-zinc-500" : "bg-slate-100 text-slate-500"
                        }`}>{note.visibility === "firm" ? "للمكتب" : "خاصة بي"}</span>
                      </span>
                      {note.mine && (
                        <button onClick={() => removeNote(note.id)} disabled={deletingNoteId === note.id}
                          title="تُنقل إلى «المؤرشفة» ويمكن استعادتها"
                          className={`flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded font-bold transition-all disabled:opacity-40 ${isDark ? "text-zinc-500 hover:text-amber-400" : "text-slate-400 hover:text-amber-600"}`}>
                          <Archive size={10} /> {deletingNoteId === note.id ? "جارٍ الأرشفة…" : "أرشفة"}
                        </button>
                      )}
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          </motion.div>
          )}

        </div>
      </div>

      {/* Link-to-platform-account modal (A2). Radio cards are this lawyer's
          own "profile" rows — a platform account with a request assigned to
          this lawyer but no card yet, see getLawyerClients()/lawyerClientsService.ts. */}
      {showLinkModal && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="fixed inset-0 z-[200] flex items-center justify-center p-4"
          style={{ background: "rgba(0,0,0,0.55)", backdropFilter: "blur(4px)" }}
          onClick={closeLinkModal}>
          <motion.div initial={{ scale: 0.92, opacity: 0, y: 20 }} animate={{ scale: 1, opacity: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 28 }}
            className={`w-full max-w-md rounded-3xl border shadow-2xl overflow-hidden max-h-[85vh] flex flex-col ${isDark ? "border-white/[0.08] bg-zinc-900" : "border-slate-200 bg-white"}`}
            onClick={e => e.stopPropagation()}>
            <div className={`flex items-center justify-between px-5 py-4 border-b ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
              <h2 className={`text-[15px] font-bold ${isDark ? "text-white" : "text-slate-800"}`}>ربط بحساب على المنصّة</h2>
              <button onClick={closeLinkModal}
                className={`p-2 rounded-xl transition-colors ${isDark ? "hover:bg-white/[0.07] text-zinc-500" : "hover:bg-slate-100 text-slate-400"}`}>
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-2.5 overflow-y-auto flex-1">
              {accountsView === "loading" ? (
                <div className="text-center py-8">
                  <div className="inline-block w-6 h-6 rounded-full border-2 border-[#0B3D2E]/30 border-t-[#0B3D2E] animate-spin" />
                </div>
              ) : accountsView === "unreadable" ? (
                <div className="text-center py-8">
                  <Warning size={24} className="mx-auto mb-2 text-red-500" weight="duotone" />
                  <p className={`text-[12px] font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>تعذّرت قراءة الحسابات</p>
                  <button onClick={loadAccounts} className="mt-2 flex items-center gap-1 mx-auto text-[11px] font-bold text-royal hover:underline">
                    <ArrowClockwise size={12} /> إعادة المحاولة
                  </button>
                </div>
              ) : accountsView === "empty" || platformAccounts.length === 0 ? (
                <p className={`text-[12px] text-center leading-relaxed py-8 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                  لا حسابات على المنصّة طلبت خدمة منك بعد — يظهر هنا كل عميل له طلب مُسنَد إليك.
                </p>
              ) : (
                platformAccounts.map(acc => (
                  <label key={acc.id}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                      selectedAccountId === acc.id
                        ? isDark ? "border-royal bg-royal/10" : "border-royal bg-royal/5"
                        : isDark ? "border-white/[0.06] hover:border-white/[0.15]" : "border-slate-200 hover:border-slate-300"
                    }`}>
                    <input type="radio" name="link-platform-account" className="mt-1 accent-[#0B3D2E]"
                      checked={selectedAccountId === acc.id}
                      onChange={() => setSelectedAccountId(acc.id)} />
                    <div className="flex-1 min-w-0">
                      <p className={`text-[13px] font-bold truncate ${isDark ? "text-zinc-100" : "text-slate-800"}`}>{acc.name}</p>
                      <p className={`text-[11px] truncate ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                        {[acc.email, acc.phone].filter(Boolean).join(" · ") || "بلا بيانات تواصل"}
                      </p>
                      <p className={`text-[10px] mt-0.5 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                        {countPhraseAr(acc.requestCount, REQUEST_COUNT_FORMS)}
                      </p>
                    </div>
                  </label>
                ))
              )}
              {linkModalError && <p className="text-[11px] font-semibold text-red-500">{linkModalError}</p>}
            </div>

            <div className={`px-5 py-4 border-t space-y-2.5 ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
              <p className={`text-[10px] leading-relaxed ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                بعد الربط يرى العميل في حسابه العقود التي تربطها بهذه البطاقة، وتظهر استشاراته وطلباته تحت الموكّل نفسه.
              </p>
              <div className="flex items-center gap-2">
                <button onClick={confirmLink} disabled={!selectedAccountId || linking}
                  className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-[12px] font-bold bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0a3328] disabled:opacity-50 transition-colors">
                  {linking ? "جارٍ الربط…" : "ربط"}
                </button>
                <button onClick={closeLinkModal} disabled={linking}
                  className={`px-4 py-2.5 rounded-xl text-[12px] font-bold transition-colors ${isDark ? "text-zinc-400 hover:bg-white/[0.05]" : "text-slate-500 hover:bg-slate-100"}`}>
                  إلغاء
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}

    </div>
  );
}
