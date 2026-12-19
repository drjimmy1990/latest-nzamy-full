/**
 * lostReply.test-helper.ts — a small run server for the «lost reply» tests
 * (owner CHAT-13, 19 Dec 2026): it keeps runs by idempotency key as the real
 * start functions do (the same key is the same run, answered 409 duplicate),
 * counts what was charged, and can lose a reply after the run was taken, lose
 * a request before it arrived, or be unreachable. A clock moves only by
 * advance(), so a minute takes no time.
 */
export interface FakeRun {
  id: string;
  key: string;
  tool: string;
  conversationId: string;
  price: number;
  status: "running" | "succeeded" | "failed";
  input: Record<string, unknown>;
}

type Lose = "reply" | "request" | "half";

export function fakeClock() {
  let t = 1_000_000;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const settle = async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r));
  };
  return {
    now: () => t,
    setTimeout: ((fn: () => void, ms: number) => {
      const id = nextId++;
      timers.set(id, { at: t + ms, fn });
      return id;
    }) as never,
    clearTimeout: ((id: number) => void timers.delete(id)) as never,
    pending: () => timers.size,
    settle,
    advance: async (ms: number) => {
      const end = t + ms;
      await settle();
      for (;;) {
        const due = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        t = due[1].at;
        due[1].fn();
        await settle();
      }
      t = end;
    },
  };
}

export function runServer(opts: {
  output: (run: FakeRun) => unknown;
  citations?: unknown[];
  price: (tool: string, firstOfConversation: boolean) => number;
}) {
  const runs: FakeRun[] = [];
  const posts: Array<Record<string, unknown>> = [];
  const lose: Lose[] = [];
  let offline = false;
  let failNext = false;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const uuid = (n: number) => `${String(n).padStart(8, "0")}-1111-4222-8333-444455556666`;

  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (offline) throw new TypeError("Failed to fetch");
    if (init?.method === "POST") {
      const how = lose.shift();
      if (how === "request") throw new TypeError("Failed to fetch");
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posts.push(body);
      const key = String(body.idempotencyKey);
      const same = runs.find((r) => r.key === key);
      if (same) return json({ error: "هذا الطلب أُرسل من قبل", code: "duplicate", runId: same.id, status: same.status }, 409);
      const conversationId = typeof body.conversationId === "string" ? body.conversationId : uuid(900 + runs.length);
      const first = !runs.some((r) => r.conversationId === conversationId && r.status === "succeeded");
      const run: FakeRun = {
        id: uuid(runs.length + 1), key, tool: String(body.tool), conversationId,
        price: opts.price(String(body.tool), first), status: failNext ? "failed" : "succeeded",
        input: body.input as Record<string, unknown>,
      };
      failNext = false;
      runs.push(run);
      if (how === "reply") throw new TypeError("Failed to fetch");
      if (how === "half") return new Response('{"runId":"' + run.id + '","output":{"rep', { status: 200 });
      if (run.status === "failed") return json({ error: "تعذّر إكمال الطلب، وأُعيدت نقاطك", code: "tool_failed", runId: run.id }, 502);
      return json({ runId: run.id, status: "succeeded", output: opts.output(run), citations: opts.citations ?? [], chargedPoints: run.price, conversationId });
    }
    const byKey = /\/runs\/progress\?key=([^&]+)/.exec(url);
    if (byKey) {
      const run = runs.find((r) => r.key === decodeURIComponent(byKey[1]));
      return json(run ? { runId: run.id, status: run.status, step: null, events: [{ id: 1, kind: "query", label: "بحث" }], final: run.status !== "running" } : { runId: null, status: null, events: [] });
    }
    const one = /\/runs\/([0-9a-f-]{36})(\/events)?/.exec(url);
    const run = one ? runs.find((r) => r.id === one[1]) : undefined;
    if (!run) return json({ error: "غير موجود" }, 404);
    if (one?.[2]) return json({ status: run.status, step: null, events: [], final: run.status !== "running" });
    return json({
      run: {
        id: run.id, tool: run.tool, status: run.status, conversation_id: run.conversationId,
        output: run.status === "succeeded" ? opts.output(run) : null,
        citations: opts.citations ?? [],
        charged_points: run.price, error_code: run.status === "failed" ? "model_error" : null,
        refunded_at: run.status === "failed" ? "2026-12-19T00:00:00Z" : null,
      },
    });
  }) as unknown as typeof fetch;

  return {
    fetchImpl,
    runs,
    posts,
    lose: (how: Lose) => void lose.push(how),
    goOffline: (v: boolean) => { offline = v; },
    failNext: () => { failNext = true; },
    /** What the account paid: a failed run was refunded. */
    paid: () => runs.filter((r) => r.status === "succeeded").reduce((n, r) => n + r.price, 0),
  };
}
