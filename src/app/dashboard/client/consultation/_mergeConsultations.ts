/**
 * One card per booked consultation (audit 2026-12-10, C-01).
 *
 * A consultation is a facet of an order: every `type = 'consultation'`
 * service_requests row gets a consultations row from the trigger
 * `consultation_from_service_request()` (20260905). The two rows have
 * different ids, and the list used to dedupe by id alone — so every booking
 * was listed twice, and the second card opened «الاستشارة غير موجودة».
 *
 * The page now keys a consultations row's card by its `request_id`, and this
 * folds it onto the request's card: the request stays the record (its title,
 * channel and named lawyer win); the consultations row only fills
 * what the request does not carry — the appointment, whether a lawyer has
 * been assigned, and the session's outcome while the request is still open
 * (production 2026-12-10: 5 consultations completed or cancelled under a
 * request still «بانتظار التعيين»). A request already closed keeps its own
 * status. A consultations row with no request card (the request list
 * failed to load) is still shown, once.
 */

export interface MergeableConsultCard {
  id: string;
  /** "upcoming" is the only open state; anything else is a closed one. */
  status: string;
  requestStatusLabel: string;
  scheduledDate: string;
  provider: string | null;
  providerName: string | null;
  channel: string | null;
}

function foldFacet<T extends MergeableConsultCard>(card: T, facet: T): T {
  const keepOwnProvider = Boolean(card.providerName) || card.channel === "ai";
  const takeFacetOutcome = card.status === "upcoming" && facet.status !== "upcoming";
  return {
    ...card,
    status: takeFacetOutcome ? facet.status : card.status,
    requestStatusLabel: takeFacetOutcome ? facet.requestStatusLabel : card.requestStatusLabel,
    scheduledDate: card.scheduledDate || facet.scheduledDate,
    channel: card.channel ?? facet.channel,
    provider: keepOwnProvider ? card.provider : facet.provider ?? card.provider,
  };
}

export function mergeConsultationSources<T extends MergeableConsultCard>(
  requestCards: readonly T[],
  consultationCards: readonly T[],
): T[] {
  const facetById = new Map<string, T>();
  for (const facet of consultationCards) if (!facetById.has(facet.id)) facetById.set(facet.id, facet);

  const seen = new Set<string>();
  const merged: T[] = [];
  for (const card of requestCards) {
    if (seen.has(card.id)) continue;
    seen.add(card.id);
    const facet = facetById.get(card.id);
    merged.push(facet ? foldFacet(card, facet) : card);
  }
  for (const facet of consultationCards) {
    if (seen.has(facet.id)) continue;
    seen.add(facet.id);
    merged.push(facet);
  }
  return merged;
}
