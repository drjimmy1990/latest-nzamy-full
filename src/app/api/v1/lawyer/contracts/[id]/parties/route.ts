import { officePlanRefusal, storedRowRefusal } from "@/lib/auth/assertOfficePlan";
import { NextResponse, NextRequest } from "next/server";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { isPartyRole, isPartyKind, isEntityType } from "@/lib/services/contractVocabulary";
import { normalizeCommercialRegister, isValidCommercialRegister } from "@/lib/services/clientIdentityRules";
import { checkContactPair, phoneAllowsUnified } from "@/lib/services/contactFieldRules";
import { PARTY_SELECT, toPartyDto, dbErrorResponse, type PartyRow } from "../../_shared";
import { refuseContractWrite } from "@/lib/firm/consultationGuard";
import { cardSpaceRefusal } from "@/lib/auth/firmRecordScope";

/**
 * POST /api/v1/lawyer/contracts/[id]/parties — Phase 3 (مدير العقود).
 *
 * A party card on a contract — no national ids here (Phase 2 rule: hash-only,
 * and only on lawyer_clients); a party is linked to a client card instead
 * through `lawyerClientId`. Writes go through RLS (`can_manage_contract`).
 */

interface PartyBody {
  role?: string;
  partyKind?: string;
  name?: string;
  entityType?: string;
  lawyerClientId?: string | null;
  commercialRegisterNo?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  position?: number;
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    // Owner ق٢٦-٤ / ق٢٦-٥: «contracts» is «إدارة المكتب» — refused on the free side.
    const officeLocked = await officePlanRefusal(auth.supabase, "contracts", auth.userType);
    if (officeLocked) return officeLocked;
    const { user, supabase } = auth;
    const { id } = await context.params;
    const readOnly = await refuseContractWrite(supabase, user.id, id);
    if (readOnly) return readOnly;
    // R30 Q17 (owner v10, 19 Dec 2026): an old private row follows his own plan too.
    const closed = await storedRowRefusal(supabase, { id: user.id, userType: auth.userType }, "contracts", "contracts", id);
    if (closed) return closed;

    const { data: contract, error: contractError } = await supabase
      .from("contracts")
      .select("id, title, firm_id, starts_on, status")
      .eq("id", id)
      .maybeSingle();
    if (contractError) {
      console.error("[contracts/parties POST] contract lookup failed:", contractError.message, contractError.code);
    }
    if (!contract) {
      return NextResponse.json({ error: "العقد غير موجود" }, { status: 404 });
    }

    const body = (await request.json()) as PartyBody;
    const { role, partyKind, name, entityType, lawyerClientId, commercialRegisterNo, contactPhone, contactEmail, position } = body;

    if (!isPartyRole(role)) {
      return NextResponse.json({ error: "دور الطرف غير صالح." }, { status: 400 });
    }
    if (!isPartyKind(partyKind)) {
      return NextResponse.json({ error: "نوع الطرف غير صالح." }, { status: 400 });
    }
    if (!isEntityType(entityType)) {
      return NextResponse.json({ error: "نوع الكيان غير صالح." }, { status: 400 });
    }
    const trimmedName = typeof name === "string" ? name.trim() : "";
    if (!trimmedName) {
      return NextResponse.json({ error: "اسم الطرف مطلوب." }, { status: 400 });
    }

    let resolvedLawyerClientId: string | null = null;
    if (lawyerClientId !== undefined && lawyerClientId !== null) {
      if (typeof lawyerClientId !== "string" || !lawyerClientId) {
        return NextResponse.json({ error: "بطاقة الموكّل غير موجودة" }, { status: 400 });
      }
      const { data: clientRow, error: clientError } = await supabase
        .from("lawyer_clients")
        .select("id, firm_id")
        .eq("id", lawyerClientId)
        .maybeSingle();
      if (clientError) {
        console.error("[contracts/parties POST] client lookup failed:", clientError.message, clientError.code);
      }
      if (!clientRow) {
        return NextResponse.json({ error: "بطاقة الموكّل غير موجودة" }, { status: 400 });
      }
      // Owner v10 (19 Dec 2026), R30 Q17: a card of the contract's own space.
      const otherSpace = cardSpaceRefusal(clientRow.firm_id, contract.firm_id, auth.userType);
      if (otherSpace) return NextResponse.json({ error: otherSpace.error }, { status: otherSpace.status });
      resolvedLawyerClientId = lawyerClientId;
    }

    let resolvedCommercialRegisterNo: string | null = null;
    if (commercialRegisterNo !== undefined && commercialRegisterNo !== null && commercialRegisterNo !== "") {
      if (typeof commercialRegisterNo !== "string" || !isValidCommercialRegister(commercialRegisterNo)) {
        return NextResponse.json({ error: "رقم السجل التجاري يجب أن يتكوّن من ١٠ أرقام." }, { status: 400 });
      }
      resolvedCommercialRegisterNo = normalizeCommercialRegister(commercialRegisterNo);
    }

    // LIVE-F39: a party was saved with phone «000» and e-mail «not-an-email»
    // because this route only checked that each was a string. Both are
    // optional; a filled one must have the right format, and the phone is
    // stored normalised. Refused before any row is written.
    const contact = checkContactPair(
      { phone: contactPhone, email: contactEmail },
      { allowUnified: phoneAllowsUnified(entityType) },
    );
    if (!contact.ok) {
      return NextResponse.json({ error: contact.error, field: contact.field }, { status: 400 });
    }

    let resolvedPosition: number;
    if (position === undefined || position === null) {
      const { count, error: countError } = await supabase
        .from("contract_parties")
        .select("id", { count: "exact", head: true })
        .eq("contract_id", id);
      if (countError) {
        console.error("[contracts/parties POST] position count failed:", countError.message, countError.code);
      }
      resolvedPosition = count ?? 0;
    } else if (Number.isInteger(position) && position >= 0) {
      resolvedPosition = position;
    } else {
      return NextResponse.json({ error: "الترتيب يجب أن يكون رقماً صحيحاً." }, { status: 400 });
    }

    const { data, error } = await supabase
      .from("contract_parties")
      .insert({
        contract_id: id,
        role,
        party_kind: partyKind,
        name: trimmedName,
        entity_type: entityType,
        lawyer_client_id: resolvedLawyerClientId,
        commercial_register_no: resolvedCommercialRegisterNo,
        contact_phone: contact.phone,
        contact_email: contact.email,
        position: resolvedPosition,
      })
      .select(PARTY_SELECT)
      .single();

    if (error || !data) {
      const { status, message } = dbErrorResponse(error, "الطرف");
      return NextResponse.json({ error: message }, { status });
    }

    return NextResponse.json({ data: toPartyDto(data as unknown as PartyRow) }, { status: 201 });
  } catch (err) {
    console.error("[contracts/parties POST] Unexpected error:", err);
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}
