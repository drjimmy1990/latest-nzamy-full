/**
 * firmWorld.test-helper.ts — one firm's plans and orders in memory, driven
 * through the REAL checkout (startCheckoutWith) and the REAL grant
 * (grantPurchase), for the tests that follow money over several purchases.
 * The database half answers as the SQL does: grant_plan_subscription cancels
 * every active row and names it in replaced_ids, and one open or paid order
 * may hold a proration key. Not a test file itself (no `.test.ts` suffix).
 */
import { fakeDb, has, RANKS, type FakeHandler, type FakeQuery } from "./fakeDb.test-helper.ts";
import { startCheckoutWith, type CheckoutDeps, type CheckoutInput } from "./checkoutCore.ts";
import { grantPurchase, type GrantPurchaseResult } from "./grantPurchase.ts";
import { PRORATION_ORDER_INDEX, type HeldPlanRow, type SourceOrderRow } from "./upgradeProration.ts";

export const DAY = 86_400_000;
export const USER = "00000000-0000-0000-0000-00000000b0b1";
const FIRM = "00000000-0000-0000-0000-00000000e001";
/** Day 0 of every story: inside the launch prices. */
export const DAY0 = Date.parse("2026-12-21T08:00:00.000Z");
export const at = (day: number) => new Date(DAY0 + day * DAY);
const iso = (d: Date | number) => new Date(d).toISOString();

export type WorldOrder = SourceOrderRow & { billing: string; total_halalas: number; created_at: string; moyasar_payment_id?: string | null; moyasar_intent_id?: string | null };
export interface Seat { order: string; seats: number; starts: string; ends: string }
export interface Bought { status: number; error?: string; order: WorldOrder | null; credit: number; net: number; grant?: GrantPurchaseResult; row?: HeldPlanRow }

const filterOf = (q: FakeQuery, op: string, column: string) => q.filters.find(([k, c]) => k === op && c === column)?.[2];

export function firmWorld() {
  const subs: HeldPlanRow[] = [];
  const orders: WorldOrder[] = [];
  const seats: Seat[] = [];
  const log: FakeQuery[] = [];
  /** Answers before the world does (a failed read, for one). */
  const state: { first: FakeHandler | null } = { first: null };
  let n = 0;

  const db = (now: Date, newId: string) => {
    const f = fakeDb((q) => {
      log.push(q);
      const forced = state.first?.(q);
      if (forced) return forced;
      const ids = filterOf(q, "in", "id") as string[] | undefined;
      if (q.table === "profiles") return { data: { user_type: "firm" } };
      if (q.table === "library_seat_entity_of") return { data: [{ entity_kind: "firm", entity_id: FIRM }] };
      if (q.table === "library_seat_reserve") return { data: "reserved" };
      if (q.table === "library_seat_fulfil") {
        const p = q.payload as { p_order: string; p_seats: number; p_starts: string; p_ends: string };
        if (seats.some((s) => s.order === p.p_order)) return { data: "already" };
        seats.push({ order: p.p_order, seats: p.p_seats, starts: p.p_starts, ends: p.p_ends });
        return { data: "created" };
      }
      if (q.table === "subscriptions") {
        const orderId = filterOf(q, "eq", "metadata->>order_id");
        if (orderId) return { data: subs.filter((s) => s.metadata?.order_id === orderId) };
        return { data: ids ? subs.filter((s) => ids.includes(s.id)) : subs.filter((s) => s.status === "active") };
      }
      if (q.table === "payment_orders" && q.op === "select") {
        if (ids) return { data: orders.filter((o) => ids.includes(o.id)) };
        const key = filterOf(q, "eq", "metadata->proration->>key");
        return { data: key ? orders.filter((o) => ["created", "initiated"].includes(o.status) && (o.metadata?.proration as { key?: string } | undefined)?.key === key) : [] };
      }
      if (q.table === "payment_orders" && q.op === "insert") {
        const p = q.payload as Omit<WorldOrder, "id" | "live" | "created_at">;
        const key = (p.metadata?.proration as { key?: string } | undefined)?.key;
        const taken = key !== undefined && orders.some((o) =>
          ["created", "initiated", "paid"].includes(o.status) && o.live !== false && o.metadata?.already_entitled !== true &&
          (o.metadata?.proration as { key?: string } | undefined)?.key === key);
        if (taken) return { error: { code: "23505", message: `duplicate key value violates unique constraint "${PRORATION_ORDER_INDEX}"` } };
        orders.push({ ...p, id: newId, live: null, created_at: iso(now) });
        return { data: { id: newId } };
      }
      if (q.table === "payment_orders" && q.op === "update") {
        const row = orders.find((o) => has(q, "eq", "id", o.id));
        if (row) Object.assign(row, q.payload);
        return { data: row ? [{ id: row.id }] : [] };
      }
      if (q.table === "founder_seats") return { data: [] };
      if (q.table === "grant_plan_subscription") {
        const p = q.payload as Record<string, string> & { p_running: Array<{ id: string }> };
        const active = subs.filter((s) => s.status === "active");
        const running = active.filter((s) => Date.parse(s.current_period_end as string) > +now).map((s) => s.id).sort();
        if (JSON.stringify(p.p_running.map((r) => r.id).sort()) !== JSON.stringify(running)) return { error: { code: "40001", message: "grant_plan_stale" } };
        for (const s of active) s.status = "cancelled";
        subs.push({
          id: `sub-${p.p_order}`, plan_id: p.p_plan_id, tier: p.p_tier, status: "active", billing_cycle: p.p_billing, started_at: iso(now),
          current_period_start: p.p_period_start, current_period_end: p.p_period_end,
          metadata: { order_id: p.p_order, method: "moyasar", replaced_ids: active.map((s) => s.id) },
        });
        return { data: { inserted: true, current_period_end: p.p_period_end } };
      }
      return { data: null };
    });
    return f.client;
  };

  async function checkout(itemId: string, day: number, over: Partial<CheckoutInput> = {}): Promise<Bought> {
    const id = `00000000-0000-0000-0000-0000000000c${n++}`;
    const client = {
      async listPaymentsByOrder() { return { ok: true as const, data: [] }; },
      async createIntent() { return { ok: true as const, data: { id: `pi-${id}`, clientSecret: "cs", expiresAt: null } }; },
      async cancelIntent(x: string) { return { ok: true as const, data: { id: x, status: "canceled" } }; },
    } as unknown as CheckoutDeps["client"];
    const r = await startCheckoutWith({ admin: db(at(day), id), client, now: () => at(day), ranks: RANKS }, {
      vatPercent: 15, user: { id: USER, email: "buyer@example.test" }, itemId, billing: "yearly",
      origin: "https://nezamy.sa", publishableKey: "pk_test_x", ...over,
    });
    const order = r.status === 200 ? orders.find((o) => o.id === id) ?? null : null;
    const credit = (order?.metadata?.proration as { credit_halalas?: number } | undefined)?.credit_halalas ?? 0;
    return { status: r.status, ...(r.status === 200 ? {} : { error: (r.body as { error: string }).error }), order, credit, net: order?.net_halalas ?? 0 };
  }

  /** The payment lands: the order is paid (live), then granted. */
  async function fulfil(order: WorldOrder, day: number): Promise<GrantPurchaseResult> {
    Object.assign(order, { status: "paid", live: true, moyasar_payment_id: `pay-${order.id}` });
    const r = await grantPurchase(
      { admin: db(at(day), order.id), ranks: RANKS, grantLibrary: async () => ({ ok: false, error: "no personal pass here" }) },
      { id: order.id, user_id: USER, kind: order.kind, item_id: order.item_id as string, billing: order.billing, metadata: order.metadata ?? {} },
      { now: at(day) },
    );
    if (r.ok && r.alreadyEntitled) order.metadata = { ...order.metadata, already_entitled: true };
    return r;
  }

  async function buy(itemId: string, day: number, over: Partial<CheckoutInput> = {}): Promise<Bought> {
    const b = await checkout(itemId, day, over);
    if (!b.order) return b;
    const grant = await fulfil(b.order, day);
    return { ...b, grant, row: subs.find((s) => s.metadata?.order_id === b.order?.id) };
  }

  return { subs, orders, seats, log, state, client: (day: number) => db(at(day), "no-insert"), checkout, fulfil, buy };
}
