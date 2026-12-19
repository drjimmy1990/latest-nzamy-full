import { officePlanRefusal, storedRowRefusal } from "@/lib/auth/assertOfficePlan";
import { NextResponse, NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { isPartyRole, isPartyKind, isEntityType } from "@/lib/services/contractVocabulary";
import { normalizeCommercialRegister, isValidCommercialRegister } from "@/lib/services/clientIdentityRules";
import { checkSaudiPhone, checkOptionalEmail, phoneAllowsUnified } from "@/lib/services/contactFieldRules";
import { PARTY_SELECT, toPartyDto, dbErrorResponse, type PartyRow } from "../../../_shared";
import { refuseContractWrite } from "@/lib/firm/consultationGuard";
import { cardSpaceRefusal } from "@/lib/auth/firmRecordScope";

/**
 * PATCH/DELETE /api/v1/lawyer/contracts/[id]/parties/[pid] — Phase 3.
 * Writes go through RLS (`can_manage_contract`); an update/delete affecting
 * 0 rows means the party is not on THIS contract — 404, not a silent no-op.
 */

interface PartyPatchBody {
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

async function resolveContract(supabase: SupabaseClient, id: string) {
  const { data: contract, error } = await supabase
    .from("contracts")
    .select("id, title, firm_id, starts_on, status")
    .eq("id", id)
    .maybeSingle();
  return { contract, error };
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string; pid: string }> }) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    // Owner ق٢٦-٤ / ق٢٦-٥: «contracts» is «إدارة المكتب» — refused on the free side.
    const officeLocked = await officePlanRefusal(auth.supabase, "contracts", auth.userType);
    if (officeLocked) return officeLocked;
    const { user, supabase } = auth;
    const { id, pid } = await context.params;
    const readOnly = await refuseContractWrite(supabase, user.id, id);
    if (readOnly) return readOnly;
    // R30 Q17 (owner v10, 19 Dec 2026): an old private row follows his own plan too.
    const closed = await storedRowRefusal(supabase, { id: user.id, userType: auth.userType }, "contracts", "contracts", id);
    if (closed) return closed;

    const { contract, error: contractError } = await resolveContract(supabase, id);
    if (contractError) {
      console.error("[contracts/parties PATCH] contract lookup failed:", contractError.message, contractError.code);
    }
    if (!contract) {
      return NextResponse.json({ error: "العقد غير موجود" }, { status: 404 });
    }

    const body = (await request.json()) as PartyPatchBody;
    const patch: Record<string, unknown> = {};

    if (body.role !== undefined) {
      if (!isPartyRole(body.role)) {
        return NextResponse.json({ error: "دور الطرف غير صالح." }, { status: 400 });
      }
      patch.role = body.role;
    }
    if (body.partyKind !== undefined) {
      if (!isPartyKind(body.partyKind)) {
        return NextResponse.json({ error: "نوع الطرف غير صالح." }, { status: 400 });
      }
      patch.party_kind = body.partyKind;
    }
    if (body.entityType !== undefined) {
      if (!isEntityType(body.entityType)) {
        return NextResponse.json({ error: "نوع الكيان غير صالح." }, { status: 400 });
      }
      patch.entity_type = body.entityType;
    }
    if (body.name !== undefined) {
      const trimmedName = typeof body.name === "string" ? body.name.trim() : "";
      if (!trimmedName) {
        return NextResponse.json({ error: "اسم الطرف مطلوب." }, { status: 400 });
      }
      patch.name = trimmedName;
    }
    if (body.lawyerClientId !== undefined) {
      if (body.lawyerClientId === null) {
        patch.lawyer_client_id = null;
      } else {
        if (typeof body.lawyerClientId !== "string" || !body.lawyerClientId) {
          return NextResponse.json({ error: "بطاقة الموكّل غير موجودة" }, { status: 400 });
        }
        const { data: clientRow, error: clientError } = await supabase
          .from("lawyer_clients")
          .select("id, firm_id")
          .eq("id", body.lawyerClientId)
          .maybeSingle();
        if (clientError) {
          console.error("[contracts/parties PATCH] client lookup failed:", clientError.message, clientError.code);
        }
        if (!clientRow) {
          return NextResponse.json({ error: "بطاقة الموكّل غير موجودة" }, { status: 400 });
        }
        // Owner v10 (19 Dec 2026), R30 Q17: a card of the contract's own space.
        // The form sends every field, so the card the party already has stays.
        const otherSpace = cardSpaceRefusal(clientRow.firm_id, contract.firm_id, auth.userType);
        if (otherSpace) {
          const { data: party, error: partyError } = await supabase
            .from("contract_parties").select("lawyer_client_id").eq("id", pid).eq("contract_id", id).maybeSingle();
          if (partyError) console.error("[contracts/parties PATCH] party lookup failed:", partyError.message, partyError.code);
          if (party?.lawyer_client_id !== clientRow.id) {
            return NextResponse.json({ error: otherSpace.error }, { status: otherSpace.status });
          }
        }
        patch.lawyer_client_id = body.lawyerClientId;
      }
    }
    if (body.commercialRegisterNo !== undefined) {
      if (body.commercialRegisterNo === null || body.commercialRegisterNo === "") {
        patch.commercial_register_no = null;
      } else if (typeof body.commercialRegisterNo !== "string" || !isValidCommercialRegister(body.commercialRegisterNo)) {
        return NextResponse.json({ error: "رقم السجل التجاري يجب أن يتكوّن من ١٠ أرقام." }, { status: 400 });
      } else {
        patch.commercial_register_no = normalizeCommercialRegister(body.commercialRegisterNo);
      }
    }
    // LIVE-F39 — same rules as POST (contactFieldRules.ts). When the patch
    // does not carry entityType the stored one decides whether a 920 number
    // is allowed, so a company party can keep its unified number.
    if (body.contactPhone !== undefined) {
      let entityForPhone: string | null | undefined = body.entityType;
      if (entityForPhone === undefined) {
        const { data: current } = await supabase
          .from("contract_parties").select("entity_type").eq("id", pid).eq("contract_id", id).maybeSingle();
        entityForPhone = (current?.entity_type as string | undefined) ?? null;
      }
      const phone = checkSaudiPhone(body.contactPhone, { allowUnified: phoneAllowsUnified(entityForPhone) });
      if (!phone.ok) return NextResponse.json({ error: phone.error, field: "phone" }, { status: 400 });
      patch.contact_phone = phone.value;
    }
    if (body.contactEmail !== undefined) {
      const email = checkOptionalEmail(body.contactEmail);
      if (!email.ok) return NextResponse.json({ error: email.error, field: "email" }, { status: 400 });
      patch.contact_email = email.value;
    }
    if (body.position !== undefined) {
      if (!Number.isInteger(body.position) || body.position < 0) {
        return NextResponse.json({ error: "الترتيب يجب أن يكون رقماً صحيحاً." }, { status: 400 });
      }
      patch.position = body.position;
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json({ error: "لا يوجد ما يُحدَّث" }, { status: 400 });
    }

    const { data, error } = await supabase
      .from("contract_parties")
      .update(patch)
      .eq("id", pid)
      .eq("contract_id", id)
      .select(PARTY_SELECT)
      .maybeSingle();

    if (error) {
      const { status, message } = dbErrorResponse(error, "الطرف");
      return NextResponse.json({ error: message }, { status });
    }
    if (!data) {
      return NextResponse.json({ error: "الطرف غير موجود" }, { status: 404 });
    }

    return NextResponse.json({ data: toPartyDto(data as unknown as PartyRow) });
  } catch (err) {
    console.error("[contracts/parties PATCH] Unexpected error:", err);
    return NextResponse.json({ error: "خطأ غير متوقع" }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string; pid: string }> }) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;
    const { id, pid } = await context.params;
    const readOnly = await refuseContractWrite(supabase, user.id, id);
    if (readOnly) return readOnly;

    const { contract, error: contractError } = await resolveContract(supabase, id);
    if (contractError) {
      console.error("[contracts/parties DELETE] contract lookup failed:", contractError.message, contractError.code);
    }
    if (!contract) {
      return NextResponse.json({ error: "العقد غير موجود" }, { status: 404 });
    }

    const { error, count } = await supabase
      .from("contract_parties")
      .delete({ count: "exact" })
      .eq("id", pid)
      .eq("contract_id", id);

    if (error) {
      console.error("[contracts/parties DELETE] query failed:", error.message, error.code);
      return NextResponse.json({ error: "تعذّر حذف الطرف." }, { status: 500 });
    }
    if (!count) {
      return NextResponse.json({ error: "الطرف غير موجود" }, { status: 404 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[contracts/parties DELETE] Unexpected error:", err);
    return NextResponse.json({ error: "تعذّر حذف الطرف." }, { status: 500 });
  }
}
