/**
 * targetedReach.ts — owner v9 OWN16-04, after review (17 Dec 2026): before a
 * grant for chosen accounts is created, every account is asked what its use
 * will ask, and the accounts that could not use it are named:
 *   library days  the library lock for the account type;
 *   a free plan   activation's own gates (couponRedeemCore.ts step 4): the
 *                 library lock, the plan's buyers, the independent consultant
 *                 and the office plans, the licence (a free code needs it
 *                 verified), and a running paid or higher plan;
 *   a discount    at least one listed product the account may buy (its
 *                 buyers, the library lock, the consultant rule; individual
 *                 services are ordered by the client accounts of the intake).
 * A read that fails refuses the whole grant: nothing is created on a guess.
 * Pure: relative imports, the reads come in as deps.
 */
import { buyerAllowed, resolveItem, type PayableItem } from "../payments/catalog.ts";
import { SERVICES_SCOPE } from "../payments/couponProducts.ts";
import { licenceFreeCodeDecision, licenceGatedPurchase, type LicenceFacts } from "../payments/licenceGate.ts";
import { otherPaidPlanRunning, type HeldPlanRow, type UpgradeDecision } from "../payments/upgradeProration.ts";
import { CONSULTANT_REFUSED_PLAN_ID_LIST } from "../pricing/audienceForUserType.ts";
import { CLIENT_INTAKE_PREFIXES, ROUTE_ACCESS } from "../auth/routeAccess.ts";
import { toArabicDigits } from "../services/arabicCount.ts";
import type { TargetedGift } from "./targetedOffers.ts";

export interface ReachAccount {
  id: string;
  user_type: string | null;
  display_name: string | null;
}

export interface ReachDeps {
  now: Date;
  /** The library lock for the account (readLibraryAccountAccess); a throw is a closed library. */
  libraryOpen: (userId: string) => Promise<boolean>;
  /** An independent legal consultant (readConsultantStanding); null when the read failed. */
  consultant: (userId: string) => Promise<boolean | null>;
  /** The licence facts (readLicenceFacts); null when the read failed. */
  licence: (userId: string, userType: string) => Promise<LicenceFacts | null>;
  /** The plans the account holds (readHeldPlans); null when the read failed. */
  heldPlans: (userId: string, tier: string) => Promise<{ decision: UpgradeDecision; rows: HeldPlanRow[] } | null>;
}

export type ReachResult = { ok: true } | { ok: false; status: 409 | 503; error: string };

export const REACH_CHECK_FAILED_AR = "تعذّر التحقق من الحسابات المختارة الآن، ولم يُنشأ شيء — أعد المحاولة.";

type Why = "type" | "library" | "consultant" | "licence" | "running" | "products";

const WHY_AR: Readonly<Record<Why, string>> = {
  type: "الباقة لا تُباع لنوع حسابه",
  library: "المكتبة القانونية غير متاحة لنوع حسابه",
  consultant: "مستشار قانوني مستقل، وهذه الباقة لإدارة المكتب",
  licence: "رخصته لم توثَّق بعد",
  running: "لديه باقة مدفوعة سارية أو أعلى منها",
  products: "لا يشتري أيًّا من المنتجات المختارة",
};

/** The account types that order individual services (the shared client intake). */
const SERVICE_BUYERS: ReadonlySet<string> = new Set(
  ROUTE_ACCESS.find((r) => r.prefix === CLIENT_INTAKE_PREFIXES[0])?.allowedTypes ?? [],
);

class ReadFailed extends Error {}

const NAMES_SHOWN = 10;

function refusal(refused: ReadonlyMap<Why, string[]>): ReachResult {
  if (refused.size === 0) return { ok: true };
  const parts = [...refused].map(([why, names]) => {
    const shown = names.slice(0, NAMES_SHOWN).join("، ");
    const more = names.length > NAMES_SHOWN ? ` و${toArabicDigits(String(names.length - NAMES_SHOWN))} غيرهم` : "";
    return `${shown}${more} (${WHY_AR[why]})`;
  });
  return { ok: false, status: 409, error: `لا تفيد المنحة هذه الحسابات، فلم يُنشأ شيء — احذفها من القائمة أو غيّر المنحة: ${parts.join("؛ ")}.` };
}

/** Activation's gates for a free plan (couponRedeemCore step 4), in its order. */
async function planRefusal(deps: ReachDeps, item: PayableItem, a: ReachAccount, type: string): Promise<Why | null> {
  if ((item.kind === "library" || item.libraryByBilling) && !(await libraryOpen(deps, a.id))) return "library";
  if (!buyerAllowed(item, type)) return "type";
  if (type === "lawyer" && CONSULTANT_REFUSED_PLAN_ID_LIST.includes(item.id) && (await consultant(deps, a.id))) return "consultant";
  if (licenceGatedPurchase(item, type)) {
    const decision = licenceFreeCodeDecision(type, await deps.licence(a.id, type));
    if (decision.ok === false) {
      if (decision.status === 503) throw new ReadFailed();
      return "licence";
    }
  }
  if (item.kind === "plan" && item.tier) {
    const read = await deps.heldPlans(a.id, item.tier);
    if (!read) throw new ReadFailed();
    if (read.decision.kind === "refused" || read.decision.kind === "credit") return "running";
    if (otherPaidPlanRunning(read.rows, item.id, deps.now.getTime())) return "running";
  }
  return null;
}

/** True when one listed product is one this account may buy. */
async function buysOne(deps: ReachDeps, items: readonly string[], a: ReachAccount, type: string): Promise<boolean> {
  for (const id of items) {
    if (id === SERVICES_SCOPE) {
      if (SERVICE_BUYERS.has(type)) return true;
      continue;
    }
    const item = resolveItem(id);
    if (!item || !buyerAllowed(item, type)) continue;
    if ((item.kind === "library" || item.libraryByBilling) && !(await libraryOpen(deps, a.id))) continue;
    if (type === "lawyer" && CONSULTANT_REFUSED_PLAN_ID_LIST.includes(item.id) && (await consultant(deps, a.id))) continue;
    return true;
  }
  return false;
}

async function libraryOpen(deps: ReachDeps, userId: string): Promise<boolean> {
  try {
    return (await deps.libraryOpen(userId)) === true;
  } catch {
    return false;
  }
}

async function consultant(deps: ReachDeps, userId: string): Promise<boolean> {
  const standing = await deps.consultant(userId);
  if (standing === null) throw new ReadFailed();
  return standing;
}

async function whyNot(deps: ReachDeps, gift: TargetedGift, a: ReachAccount): Promise<Why | null> {
  const type = a.user_type ?? "";
  switch (gift.kind) {
    case "library_days":
      return (await libraryOpen(deps, a.id)) ? null : "library";
    case "plan": {
      const item = resolveItem(gift.planId);
      return item ? planRefusal(deps, item, a, type) : "type";
    }
    case "discount":
      return (await buysOne(deps, gift.allowedItems ?? [], a, type)) ? null : "products";
    default:
      return null;
  }
}

/** Every account asked (ten at a time); the ones the gift could not serve, named by reason. */
export async function targetedReach(deps: ReachDeps, gift: TargetedGift, accounts: readonly ReachAccount[]): Promise<ReachResult> {
  const refused = new Map<Why, string[]>();
  try {
    for (let i = 0; i < accounts.length; i += 10) {
      const batch = accounts.slice(i, i + 10);
      const answers = await Promise.all(batch.map((a) => whyNot(deps, gift, a)));
      answers.forEach((why, j) => {
        if (!why) return;
        const list = refused.get(why) ?? [];
        list.push(batch[j].display_name?.trim() || "حساب بلا اسم");
        refused.set(why, list);
      });
    }
  } catch (err) {
    if (!(err instanceof ReadFailed)) console.error("[offers/targeted] checking the accounts threw:", err instanceof Error ? err.message : "error");
    return { ok: false, status: 503, error: REACH_CHECK_FAILED_AR };
  }
  return refusal(refused);
}
