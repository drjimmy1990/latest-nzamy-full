import { officePlanRefusal, officeScopeRefusal } from "@/lib/auth/assertOfficePlan";
import { NextResponse, NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { cardSpaceRefusal, firmForRecord } from "@/lib/auth/firmRecordScope";
import { resolveCaseFileFirmId } from "@/app/api/v1/cases/[id]/notes/_resolveFirmVisibility";
import { requireVerifiedProvider } from "@/lib/auth/verifiedProviderServer";
import { parseIsoDate } from "@/lib/services/deadlineEngine";
import {
  CONTRACT_STATUSES, isContractStatus, isContractType,
  isPartyRole, isPartyKind, isEntityType,
} from "@/lib/services/contractVocabulary";
import { ensureRenewalObligation } from "./_obligations";
import {
  CONTRACT_SELECT, ISO_DATE_RE, dbErrorResponse, toContractDto, profileNames, contractListExtras, withUnreadableCounts,
  resolveCaseLink, type ContractRow,
} from "./_shared";
import { parseRequestIdInput } from "@/lib/services/contractCaseLink";
import { assertLinkableAccount } from "../clients/_link";
import { parseCounterpartyContact, mergeCounterpartyMetadata } from "@/lib/services/contractCounterparty";
import { normalizeCaseSearch } from "@/lib/services/caseSearchFilter";

/**
 * /api/v1/lawyer/contracts — Phase 3 (مدير العقود).
 *
 * Backed by `public.contracts` (migration
 * 20260905_phase3_consultations_and_contracts.sql). GET lists the caller's
 * (or firm's) contracts; POST creates one, optionally seeding its parties and
 * — whenever it carries an end date — the one renewal-notice obligation
 * `ensureRenewalObligation` keeps in step with `ends_on` / `renewal_notice_days`.
 */

const COMMERCIAL_REGISTER_RE = /^[0-9]{10}$/;

/**
 * GET /api/v1/lawyer/contracts?status=<ContractStatus>|all&limit[&requestId][&lawyerClientId][&q]
 * RLS-scoped, ordered updated_at desc. Response: { data: Contract[], total }.
 * N01-7: `requestId` lists one case's contracts (cases/[id]), `lawyerClientId`
 * one client card's (clients/[id]) — both are plain equality filters on rows
 * RLS already returns.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { supabase } = auth;

    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status") || "all";
    if (statusParam !== "all" && !isContractStatus(statusParam)) {
      return NextResponse.json(
        { error: `status يجب أن يكون أحد: ${[...CONTRACT_STATUSES, "all"].join(", ")}` },
        { status: 400 },
      );
    }
    const limitParam = Number(searchParams.get("limit"));
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 200) : 200;

    let query = supabase.from("contracts").select(CONTRACT_SELECT, { count: "exact" });
    if (statusParam !== "all") query = query.eq("status", statusParam);
    const requestIdParam = searchParams.get("requestId");
    if (requestIdParam) query = query.eq("request_id", requestIdParam);
    const lawyerClientIdParam = searchParams.get("lawyerClientId");
    if (lawyerClientIdParam) query = query.eq("lawyer_client_id", lawyerClientIdParam);
    // A-21: a platform account with no card — its contracts by the account.
    const clientUserIdParam = searchParams.get("clientUserId");
    if (clientUserIdParam) query = query.eq("client_user_id", clientUserIdParam);
    // A-56: `q` narrows by title (the finance form's contract search, for a
    // contract past the capped list). Normalised like the case search: LIKE
    // wildcards and quotes are dropped, so the term matches as a substring.
    const q = normalizeCaseSearch(searchParams.get("q"));
    if (q) query = query.ilike("title", `%${q}%`);

    const { data, error, count } = await query.order("updated_at", { ascending: false }).limit(limit);
    if (error) {
      console.error("[lawyer/contracts GET] query failed:", error.message, error.code);
      return NextResponse.json({ error: "تعذّر تحميل العقود." }, { status: 500 });
    }

    const rows = (data ?? []) as unknown as ContractRow[];
    const ids = rows.map((r) => r.id);
    const [extrasMap, names] = await Promise.all([
      contractListExtras(supabase, ids),
      profileNames(rows.flatMap((r) => [r.owner_user_id, r.client_user_id])),
    ]);

    const dtos = rows.map((r) =>
      withUnreadableCounts(toContractDto(r, {
        ownerName: r.owner_user_id ? names.get(r.owner_user_id) ?? null : null,
        clientName: r.client_user_id ? names.get(r.client_user_id) ?? null : null,
        ...(extrasMap.get(r.id) ?? { versionsCount: 0, pendingObligations: 0, nextDueOn: null }),
      }), extrasMap.get(r.id)),
    );

    return NextResponse.json({ data: dtos, total: count ?? dtos.length });
  } catch (err) {
    console.error("[lawyer/contracts GET] Unexpected error:", err);
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}

interface CreatePartyBody {
  role?: string;
  partyKind?: string;
  name?: string;
  entityType?: string;
  lawyerClientId?: string | null;
  commercialRegisterNo?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
}

interface CreateBody {
  title?: string;
  contractType?: string;
  status?: string;
  counterpartyName?: string | null;
  /** N01-5: «الطرف الآخر» contact, stored in metadata.counterparty. */
  counterpartyPhone?: string | null;
  counterpartyIdNo?: string | null;
  lawyerClientId?: string | null;
  clientUserId?: string | null;
  /** N01-6: one of the caller's own cases (service_requests.id). */
  requestId?: string | null;
  valueSar?: number | null;
  currency?: string;
  startsOn?: string | null;
  endsOn?: string | null;
  autoRenew?: boolean;
  renewalNoticeDays?: number;
  signedOn?: string | null;
  notes?: string;
  parties?: CreatePartyBody[];
  /** The space of the screen: "firm" or "personal" (src/lib/nav/workSpace.ts). */
  entityScope?: unknown;
}

function isIsoOrNull(value: string | null | undefined): boolean {
  return value === undefined || value === null || (ISO_DATE_RE.test(value) && !!parseIsoDate(value));
}

/**
 * Best-effort — the contract row is already committed by the time this runs.
 * An invalid party in the array is skipped (and logged), never fails the
 * request; `position` mirrors the party's index in the submitted array.
 *
 * lawyerClientId is body-supplied and NOT checked against contractId's own
 * owner/firm — same shape as the fixed contracts.client_user_id hole (a bare
 * id from the client, straight into a foreign key). It is not a read-access
 * grant (PARTY_SELECT never joins back to lawyer_clients — name/phone/email
 * on a party row are whatever was typed into this same request, not hydrated
 * from the card), but it is still a wrong association: without this check a
 * lawyer could tag a party with a card id belonging to a different lawyer or
 * firm. Mirrors the same-file POST /[id]/parties route's existing check —
 * lawyer_clients SELECT is RLS-scoped, so a maybeSingle() that resolves
 * proves the caller can actually see that card. A card of the other space
 * (the office's on a private contract, or the reverse) is dropped the same way
 * (owner v10, 19 Dec 2026, R30 Q17); no screen sends parties with a new contract.
 */
async function insertParties(
  supabase: SupabaseClient,
  contractId: string,
  parties: CreatePartyBody[],
  firmId: string | null,
  userType: string | null | undefined,
): Promise<void> {
  try {
    const requestedClientIds = Array.from(
      new Set(parties.map((p) => p?.lawyerClientId).filter((id): id is string => typeof id === "string" && !!id)),
    );
    let visibleClientIds = new Set<string>();
    if (requestedClientIds.length > 0) {
      const { data: visibleRows, error: visibleErr } = await supabase
        .from("lawyer_clients").select("id, firm_id").in("id", requestedClientIds);
      if (visibleErr) {
        console.error("[lawyer/contracts POST] lawyer_clients visibility check failed:", visibleErr.message, visibleErr.code);
      }
      visibleClientIds = new Set(((visibleRows ?? []) as { id: string; firm_id: string | null }[])
        .filter((r) => !cardSpaceRefusal(r.firm_id, firmId, userType))
        .map((r) => r.id));
    }

    const rows: Record<string, unknown>[] = [];
    parties.forEach((p, index) => {
      if (!p || typeof p !== "object") {
        console.error("[lawyer/contracts POST] skipping non-object party at index", index);
        return;
      }
      const name = typeof p.name === "string" ? p.name.trim() : "";
      if (!isPartyRole(p.role) || !isPartyKind(p.partyKind) || !isEntityType(p.entityType) || !name) {
        console.error("[lawyer/contracts POST] skipping invalid party at index", index);
        return;
      }
      const commercialRegisterNo = p.commercialRegisterNo ?? null;
      if (commercialRegisterNo !== null && !COMMERCIAL_REGISTER_RE.test(commercialRegisterNo)) {
        console.error("[lawyer/contracts POST] skipping party with invalid commercial register at index", index);
        return;
      }
      let lawyerClientId = p.lawyerClientId ?? null;
      if (lawyerClientId && !visibleClientIds.has(lawyerClientId)) {
        console.error("[lawyer/contracts POST] dropping unresolvable/foreign lawyerClientId on party at index", index);
        lawyerClientId = null;
      }
      rows.push({
        contract_id: contractId,
        role: p.role,
        party_kind: p.partyKind,
        name,
        entity_type: p.entityType,
        lawyer_client_id: lawyerClientId,
        commercial_register_no: commercialRegisterNo,
        contact_phone: p.contactPhone ?? null,
        contact_email: p.contactEmail ?? null,
        position: index,
      });
    });
    if (rows.length === 0) return;
    const { error } = await supabase.from("contract_parties").insert(rows);
    if (error) console.error("[lawyer/contracts POST] parties insert failed:", error.message, error.code);
  } catch (err) {
    console.error("[lawyer/contracts POST] parties insert threw:", err);
  }
}

/**
 * POST /api/v1/lawyer/contracts — Response: 201 { data: Contract }.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    // Owner ق٢٦-٤ / ق٢٦-٥: «contracts» is «إدارة المكتب» — refused on the free side.
    const officeLocked = await officePlanRefusal(auth.supabase, "contracts", auth.userType);
    if (officeLocked) return officeLocked;
    const { user, supabase } = auth;
    // R9b (l11): an unverified account creates no contract (403, Arabic).
    const unverified = await requireVerifiedProvider(user.id, auth.userType);
    if (unverified) return unverified;

    const body = (await request.json()) as CreateBody;

    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) return NextResponse.json({ error: "عنوان العقد مطلوب." }, { status: 400 });

    if (!isContractType(body.contractType)) {
      return NextResponse.json({ error: "نوع العقد غير صالح." }, { status: 400 });
    }
    const contractType = body.contractType;

    if (body.status !== undefined && !isContractStatus(body.status)) {
      return NextResponse.json({ error: "حالة العقد غير صالحة." }, { status: 400 });
    }
    const status = body.status ?? "draft";

    if (!isIsoOrNull(body.startsOn)) {
      return NextResponse.json({ error: "تاريخ البداية غير صالح." }, { status: 400 });
    }
    const startsOn = body.startsOn ?? null;

    if (!isIsoOrNull(body.endsOn)) {
      return NextResponse.json({ error: "تاريخ النهاية غير صالح." }, { status: 400 });
    }
    const endsOn = body.endsOn ?? null;

    if (startsOn && endsOn && endsOn < startsOn) {
      return NextResponse.json({ error: "تاريخ النهاية لا يسبق تاريخ البداية" }, { status: 400 });
    }

    if (
      body.valueSar !== undefined && body.valueSar !== null &&
      (typeof body.valueSar !== "number" || !Number.isFinite(body.valueSar) || body.valueSar < 0)
    ) {
      return NextResponse.json({ error: "قيمة العقد غير صالحة." }, { status: 400 });
    }
    const valueSar = body.valueSar ?? null;

    const currency = typeof body.currency === "string" && body.currency.trim() ? body.currency.trim() : "SAR";
    const autoRenew = !!body.autoRenew;

    if (
      body.renewalNoticeDays !== undefined &&
      (!Number.isInteger(body.renewalNoticeDays) || body.renewalNoticeDays < 0 || body.renewalNoticeDays > 365)
    ) {
      return NextResponse.json({ error: "أيام إشعار التجديد يجب أن تكون عدداً صحيحاً بين ٠ و٣٦٥." }, { status: 400 });
    }
    const renewalNoticeDays = body.renewalNoticeDays ?? 30;

    if (!isIsoOrNull(body.signedOn)) {
      return NextResponse.json({ error: "تاريخ التوقيع غير صالح." }, { status: 400 });
    }
    const signedOn = body.signedOn ?? null;

    const notes = typeof body.notes === "string" ? body.notes.trim() : "";
    const counterpartyName =
      typeof body.counterpartyName === "string" ? body.counterpartyName.trim() || null : null;
    const counterpartyContact = parseCounterpartyContact(body);
    if (!counterpartyContact.ok) {
      return NextResponse.json({ error: counterpartyContact.error }, { status: 400 });
    }
    const counterpartyMetadata = mergeCounterpartyMetadata({}, counterpartyContact);

    let lawyerClientId: string | null = null;
    // The linked lawyer_clients row's own platform account, when it has one —
    // read alongside `id` so a contract created against a client CARD can
    // still reach that client's «عقودي» even when the caller never passes
    // clientUserId explicitly (the create form only knows the client card).
    let linkedClientUserId: string | null = null;
    let cardFirmId: string | null = null;
    if (body.lawyerClientId) {
      const { data: clientRow, error: clientErr } = await supabase
        .from("lawyer_clients").select("id, client_user_id, firm_id").eq("id", body.lawyerClientId).maybeSingle();
      if (clientErr) {
        console.error("[lawyer/contracts POST] lawyer_clients lookup failed:", clientErr.message, clientErr.code);
      }
      if (!clientRow) return NextResponse.json({ error: "بطاقة الموكّل غير موجودة" }, { status: 400 });
      lawyerClientId = clientRow.id as string;
      linkedClientUserId = (clientRow as { client_user_id: string | null }).client_user_id ?? null;
      cardFirmId = (clientRow as { firm_id: string | null }).firm_id ?? null;
    }

    // clientUserId — an explicit body value (a string, or an explicit
    // null/empty meaning "do not share") always wins. Only when the caller
    // left the field out of the body entirely do we fall back to the linked
    // lawyer_clients row's own platform account — the one path that lets a
    // contract created against a client card reach that client's «عقودي»
    // without the caller having to already know the account id.
    const clientUserIdExplicit =
      body.clientUserId !== undefined
        ? (typeof body.clientUserId === "string" && body.clientUserId.trim() ? body.clientUserId.trim() : null)
        : undefined;
    const clientUserId = clientUserIdExplicit !== undefined ? clientUserIdExplicit : linkedClientUserId;

    // An EXPLICIT clientUserId must prove a prior relationship — the same
    // guard PATCH/POST on lawyer_clients run before binding a card to an
    // account — otherwise this insert is the exact hole that guard was built
    // to close, just reached through a different table: `client_user_id` sets
    // read access on `contracts` directly (contracts SELECT RLS), so an
    // unchecked value here hands a stranger the contract immediately. The
    // fallback-from-card path (linkedClientUserId, clientUserIdExplicit
    // undefined) is NOT re-checked here on the assumption that the card was
    // itself linked through the guarded PATCH/POST — true for any link made
    // since that guard shipped, NOT for a card whose client_user_id was
    // written before it existed. Stale unvetted links are a data-state issue,
    // not something this request can detect; see the fixer report.
    if (typeof clientUserIdExplicit === "string") {
      const linkCheck = await assertLinkableAccount(supabase, user.id, clientUserIdExplicit, undefined, false);
      if (!linkCheck.ok) {
        return NextResponse.json({ error: linkCheck.error }, { status: linkCheck.status });
      }
    }

    // N01-6 «ربط بقضية قائمة»: an own case only, of the same client card.
    const requestIdInput = parseRequestIdInput(body.requestId);
    if (requestIdInput.kind === "invalid") {
      return NextResponse.json({ error: "معرّف القضية غير صالح." }, { status: 400 });
    }
    const requestId = requestIdInput.kind === "set" ? requestIdInput.requestId : null;
    // firm_id — ALWAYS resolved server-side, never trusted from the body; sent
    // only when non-null. Owner v10 (19 Dec 2026), R30 Q17: a contract on a
    // case carries the CASE's firm (the rule hearings, stages and deadlines
    // follow), so a private case's contract is private too; with no case it is
    // filed in the space the screen names, its firm proven by the membership.
    let firmId: string | null;
    if (requestId) {
      const caseLink = await resolveCaseLink(supabase, user.id, requestId, lawyerClientId);
      if (!caseLink.ok) return NextResponse.json({ error: caseLink.error }, { status: caseLink.status });
      const rowFirm = await resolveCaseFileFirmId(supabase, user.id, caseLink.firmId);
      if ("error" in rowFirm) return NextResponse.json({ error: rowFirm.error }, { status: rowFirm.status });
      firmId = rowFirm.firmId;
    } else {
      const scope = await firmForRecord(supabase, user.id, { requestedScope: body.entityScope, userType: auth.userType });
      if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
      firmId = scope.firmId;
    }
    // … and its client's card is of that same space.
    const otherSpace = lawyerClientId ? cardSpaceRefusal(cardFirmId, firmId, auth.userType) : null;
    if (otherSpace) return NextResponse.json({ error: otherSpace.error }, { status: otherSpace.status });
    // No exemption for a platform client's case: the contracts are the plan's, as for a lawyer in no firm.
    const closed = await officeScopeRefusal(supabase, { id: user.id, userType: auth.userType }, "contracts", firmId);
    if (closed) return closed;

    const { data, error } = await supabase
      .from("contracts")
      .insert({
        owner_user_id: user.id,
        ...(firmId ? { firm_id: firmId } : {}),
        lawyer_client_id: lawyerClientId,
        client_user_id: clientUserId,
        request_id: requestId,
        title,
        contract_type: contractType,
        status,
        counterparty_name: counterpartyName,
        value_sar: valueSar,
        currency,
        starts_on: startsOn,
        ends_on: endsOn,
        auto_renew: autoRenew,
        renewal_notice_days: renewalNoticeDays,
        signed_on: signedOn,
        notes,
        ...(counterpartyMetadata ? { metadata: counterpartyMetadata } : {}),
      })
      .select(CONTRACT_SELECT)
      .single();

    if (error || !data) {
      console.error("[lawyer/contracts POST] insert failed:", error?.message, error?.code);
      // Until 20261123_40 runs, contracts.request_id is still UNIQUE.
      if (error?.code === "23505" && requestId) {
        return NextResponse.json({ error: "هذه القضية مربوطة بعقد آخر — لا يمكن ربط عقد ثانٍ بها حالياً." }, { status: 409 });
      }
      const { status: httpStatus, message } = dbErrorResponse(error);
      return NextResponse.json({ error: message }, { status: httpStatus });
    }

    const row = data as unknown as ContractRow;

    if (Array.isArray(body.parties) && body.parties.length > 0) {
      await insertParties(supabase, row.id, body.parties, firmId, auth.userType);
    }

    await ensureRenewalObligation({
      supabase,
      userId: user.id,
      contract: {
        id: row.id,
        title: row.title,
        firm_id: row.firm_id,
        starts_on: row.starts_on,
        ends_on: row.ends_on,
        renewal_notice_days: row.renewal_notice_days,
        status: row.status,
      },
    });

    const [extrasMap, names] = await Promise.all([
      contractListExtras(supabase, [row.id]),
      profileNames([row.owner_user_id, row.client_user_id]),
    ]);

    return NextResponse.json(
      {
        data: withUnreadableCounts(toContractDto(row, {
          ownerName: row.owner_user_id ? names.get(row.owner_user_id) ?? null : null,
          clientName: row.client_user_id ? names.get(row.client_user_id) ?? null : null,
          ...(extrasMap.get(row.id) ?? { versionsCount: 0, pendingObligations: 0, nextDueOn: null }),
        }), extrasMap.get(row.id)),
      },
      { status: 201 },
    );
  } catch (err) {
    console.error("[lawyer/contracts POST] Unexpected error:", err);
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}
