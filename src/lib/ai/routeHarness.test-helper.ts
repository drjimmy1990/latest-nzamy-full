/**
 * routeHarness.test-helper.ts — runs a real Next.js route handler under
 * `node --test`, so a test asserts the JSON the route actually returns (G2 of
 * the individual-answer fix pass), not a helper the route is supposed to call.
 *
 * How: `module.registerHooks` (Node ≥ 22.15, no flag) resolves the `@/` alias
 * and extensionless relative imports to the `.ts` files, and swaps exactly two
 * modules for stand-ins:
 *   - `next/server`: NextResponse / NextRequest over the platform Response /
 *     Request (NextResponse.json → a JSON Response; `nextUrl` on the request);
 *   - `@/lib/supabase/server`: createClient / createServiceClient hand back a
 *     fake client whose every query is recorded and answered by the test.
 * Everything else the route imports is the real code (apiAuth, the ext token
 * check, the presentation helpers, the history and progress readers).
 *
 * The hooks live for this test process only (node --test runs each file in its
 * own process). Not a test file itself (no `.test.ts` suffix).
 */
import * as nodeModule from "node:module";
import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = join(import.meta.dirname, "..", "..");
const STUB = "nz-route-harness:";

export interface FakeQuery {
  client: "session" | "service";
  table: string;
  op: "select" | "insert" | "update" | "upsert" | "delete" | "rpc";
  columns?: string;
  returning?: string;
  payload?: unknown;
  /** [method, ...args] for every filter / modifier call (eq, is, in, order, limit, maybeSingle, …). */
  calls: Array<[string, ...unknown[]]>;
}

export type FakeAnswer = (q: FakeQuery) => { data?: unknown; error?: unknown } | undefined;

export interface FakeUser {
  id: string;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
}

interface HarnessState {
  session: unknown;
  service: unknown;
}

declare global {
  var __nzRouteHarness: HarnessState | undefined;
}

const STUB_SOURCES: Record<string, string> = {
  "next/server": `
export class NextResponse extends Response {
  static json(body, init = {}) {
    const headers = new Headers(init.headers);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
    return new NextResponse(JSON.stringify(body), { status: init.status ?? 200, headers });
  }
}
export class NextRequest extends Request {
  constructor(input, init) {
    super(input, init);
    this.nextUrl = new URL(this.url);
  }
}
export function after() {}
`,
  "@/lib/supabase/server": `
const state = () => {
  if (!globalThis.__nzRouteHarness) throw new Error("route harness: call fakeSupabase() first");
  return globalThis.__nzRouteHarness;
};
export async function createClient() { return state().session; }
export async function createServiceClient() { return state().service; }
`,
  "next/headers": `
export async function cookies() { return { get: () => undefined, getAll: () => [], set: () => {}, delete: () => {}, has: () => false }; }
export async function headers() { return new Headers(); }
`,
  "next/cache": `
export function revalidatePath() {}
export function revalidateTag() {}
export function unstable_cache(fn) { return fn; }
`,
  "server-only": "export {};",
};

function withExtension(base: string): string | null {
  if (existsSync(base) && statSync(base).isFile()) return base;
  for (const ext of [".ts", ".tsx", ".js", ".mjs"]) if (existsSync(base + ext)) return base + ext;
  for (const index of ["index.ts", "index.tsx", "index.js"]) {
    const p = join(base, index);
    if (existsSync(p)) return p;
  }
  return null;
}

let installed = false;

/** Register the resolve / load hooks (once per process). */
export function installRouteHarness(): void {
  if (installed) return;
  installed = true;
  const registerHooks = (nodeModule as unknown as { registerHooks: (hooks: unknown) => void }).registerHooks;
  if (typeof registerHooks !== "function") throw new Error("route harness: node:module registerHooks is missing (Node ≥ 22.15 needed)");
  registerHooks({
    resolve(specifier: string, context: { parentURL?: string }, nextResolve: (s: string, c: unknown) => unknown) {
      if (Object.prototype.hasOwnProperty.call(STUB_SOURCES, specifier)) {
        return { url: STUB + specifier, shortCircuit: true };
      }
      if (specifier.startsWith("@/")) {
        const file = withExtension(join(SRC, specifier.slice(2)));
        if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
      }
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
        const file = withExtension(resolvePath(dirname(fileURLToPath(context.parentURL)), specifier));
        if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
    load(url: string, context: unknown, nextLoad: (u: string, c: unknown) => unknown) {
      if (url.startsWith(STUB)) {
        return { format: "module", source: STUB_SOURCES[url.slice(STUB.length)], shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
}

function fakeClient(kind: "session" | "service", user: FakeUser | null, answer: FakeAnswer, log: FakeQuery[]) {
  const settle = (q: FakeQuery) => {
    log.push(q);
    const r = answer(q) ?? {};
    return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
  };
  const chain = (q: FakeQuery): unknown => {
    const proxy: unknown = new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "then") {
            return (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => settle(q).then(res, rej);
          }
          if (typeof prop === "symbol") return undefined;
          if (prop === "select") {
            return (columns?: string) => {
              if (q.op === "select") q.columns = columns;
              else q.returning = columns;
              return proxy;
            };
          }
          if (prop === "insert" || prop === "update" || prop === "upsert") {
            return (payload: unknown) => {
              q.op = prop;
              q.payload = payload;
              return proxy;
            };
          }
          if (prop === "delete") {
            return () => {
              q.op = "delete";
              return proxy;
            };
          }
          return (...args: unknown[]) => {
            q.calls.push([prop, ...args]);
            return proxy;
          };
        },
      },
    );
    return proxy;
  };
  return {
    from: (table: string) => chain({ client: kind, table, op: "select", calls: [] }),
    rpc: (fn: string, args: unknown) => chain({ client: kind, table: fn, op: "rpc", payload: args, calls: [] }),
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
      admin: {
        getUserById: async (id: string) => ({
          data: { user: { id, app_metadata: {}, user_metadata: {} } },
          error: null,
        }),
      },
    },
  };
}

/** Install a fake session client (signed in as `user`) and service client; every query lands in `log`. */
export function fakeSupabase(user: FakeUser | null, answer: FakeAnswer): { log: FakeQuery[] } {
  const log: FakeQuery[] = [];
  globalThis.__nzRouteHarness = {
    session: fakeClient("session", user, answer, log),
    service: fakeClient("service", user, answer, log),
  };
  return { log };
}

/** True when the query carries this call, e.g. calledWith(q, "eq", "id", RUN). */
export function calledWith(q: FakeQuery, method: string, ...args: unknown[]): boolean {
  return q.calls.some(([m, ...a]) => m === method && args.every((v, i) => a[i] === v));
}

/** Import a route module by its path under src/ (works with `[id]` folders). */
export async function loadRoute(relFromSrc: string): Promise<Record<string, unknown>> {
  installRouteHarness();
  return (await import(pathToFileURL(join(SRC, relFromSrc)).href)) as Record<string, unknown>;
}

type Handler = (req: Request, ctx?: { params: Promise<Record<string, string>> }) => Promise<Response>;

/** Call one of the route's handlers and read its JSON reply. */
export async function callRoute(
  route: Record<string, unknown>,
  method: string,
  url: string,
  opts: { params?: Record<string, string>; headers?: Record<string, string>; body?: unknown } = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { NextRequest } = (await import("next/server")) as unknown as { NextRequest: new (u: string, i?: RequestInit) => Request };
  const handler = route[method] as Handler;
  if (typeof handler !== "function") throw new Error(`route harness: no ${method} handler`);
  // A JSON body for POST / PATCH handlers (request.json()); none for GET.
  const init: RequestInit = opts.body === undefined
    ? { method, headers: opts.headers }
    : { method, headers: { "content-type": "application/json", ...opts.headers }, body: JSON.stringify(opts.body) };
  const req = new NextRequest(url, init);
  const res = await handler(req, opts.params ? { params: Promise.resolve(opts.params) } : undefined);
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
