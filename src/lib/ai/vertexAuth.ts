/**
 * vertexAuth.ts — the ONE Google Cloud Vertex AI login of the platform
 * (batch l24 «licence», owner item ١٣): the service account, the project and
 * location, the address of a Gemini publisher model, and the OAuth access
 * token. Moved here unchanged from embeddingClient.ts so the library
 * embeddings (GRAPH_RAG_EMBEDDING_BACKEND=vertex) and the two generateContent
 * checks (geminiChecks.ts: the licence photo and the platform reviews) share
 * one implementation and one token cache.
 *
 *   VERTEX_SERVICE_ACCOUNT_JSON_B64  the service account JSON, base64 on one line
 *   VERTEX_PROJECT_ID                optional; else the account's project_id
 *   VERTEX_LOCATION                  optional; else "global"
 *
 * The token: a JWT signed RS256 with the account's private key, exchanged at
 * oauth2.googleapis.com for an access token (scope cloud-platform), cached
 * until 5 minutes before it expires; parallel calls share one login and a
 * failed login is not cached. The HTTP request is the CALLER's (it brings its
 * own retries and timeout). Nothing here logs or returns the key, the signed
 * assertion or the token endpoint's answer.
 *
 * Pure apart from node:crypto (imported lazily) and the injected request, so
 * `node --test` loads it.
 */

export interface VertexServiceAccount {
  clientEmail: string;
  privateKey: string;
  projectId: string;
}

/** Where a Gemini model is called on Vertex. */
export interface VertexTarget {
  projectId: string;
  location: string;
  model: string;
}

export type VertexRequest = (url: string, init: RequestInit) => Promise<Response>;

export const VERTEX_TOKEN_URL = "https://oauth2.googleapis.com/token";

const accountCache = new Map<string, VertexServiceAccount | null>();

/** The base64 service account JSON → its three fields, or null when unusable. Cached per value. */
export function parseVertexServiceAccount(encodedRaw: string | undefined): VertexServiceAccount | null {
  const encoded = (encodedRaw || "").trim();
  if (!encoded) return null;
  let account = accountCache.get(encoded);
  if (account === undefined) {
    account = null;
    try {
      const sa = JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) as Record<string, unknown>;
      const clientEmail = typeof sa.client_email === "string" ? sa.client_email : "";
      const privateKey = typeof sa.private_key === "string" ? sa.private_key : "";
      const projectId = typeof sa.project_id === "string" ? sa.project_id : "";
      if (clientEmail && privateKey && projectId) {
        account = { clientEmail, privateKey, projectId };
      }
    } catch {
      account = null;
    }
    accountCache.set(encoded, account);
  }
  return account;
}

/** VERTEX_PROJECT_ID, else the service account's own project. */
export function vertexProjectId(env: Record<string, string | undefined>, account: VertexServiceAccount): string {
  return (env.VERTEX_PROJECT_ID || "").trim() || account.projectId;
}

/** VERTEX_LOCATION, else "global". */
export function vertexLocation(env: Record<string, string | undefined>): string {
  return (env.VERTEX_LOCATION || "").trim() || "global";
}

/** The «global» location has its own host; a region is a prefix of the host. */
export function vertexHost(location: string): string {
  return location === "global" ? "https://aiplatform.googleapis.com" : `https://${location}-aiplatform.googleapis.com`;
}

/** The address of a Google publisher model method (batchEmbedContents, generateContent…). */
export function vertexModelUrl(target: VertexTarget, method: string): string {
  return (
    vertexHost(target.location) +
    `/v1/projects/${encodeURIComponent(target.projectId)}/locations/${encodeURIComponent(target.location)}` +
    `/publishers/google/models/${encodeURIComponent(target.model)}:${method}`
  );
}

/** The token endpoint refused the login (its HTTP status only — never its body). */
export class VertexLoginError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`Vertex login HTTP ${status}`);
    this.name = "VertexLoginError";
    this.status = status;
  }
}

const tokenCache = new Map<string, { token: Promise<string>; expiresAt: number }>();

function base64Url(input: string): string {
  return Buffer.from(input).toString("base64url");
}

/** An OAuth access token for the service account, cached until 5 min before it expires. */
export async function vertexAccessToken(
  account: Pick<VertexServiceAccount, "clientEmail" | "privateKey">,
  request: VertexRequest,
): Promise<string> {
  const cached = tokenCache.get(account.clientEmail);
  if (cached && cached.expiresAt > Date.now()) return cached.token;

  const issuedAt = Math.floor(Date.now() / 1000);
  const token = (async () => {
    const { createSign } = await import("node:crypto");
    const unsigned = `${base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64Url(
      JSON.stringify({
        iss: account.clientEmail,
        scope: "https://www.googleapis.com/auth/cloud-platform",
        aud: VERTEX_TOKEN_URL,
        iat: issuedAt,
        exp: issuedAt + 3600,
      }),
    )}`;
    const signature = createSign("RSA-SHA256").update(unsigned).sign(account.privateKey).toString("base64url");
    const res = await request(VERTEX_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${signature}`,
      }).toString(),
    });
    // A request with its own retries (embeddingClient's) throws before this on
    // a refusal; a plain fetch answers it, so it is checked here too.
    if (!res.ok) throw new VertexLoginError(res.status);
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) throw new Error("Vertex login returned no access token");
    const lifetimeSec = Number(json.expires_in) > 0 ? Number(json.expires_in) : 3600;
    tokenCache.set(account.clientEmail, { token: Promise.resolve(json.access_token), expiresAt: Date.now() + (lifetimeSec - 300) * 1000 });
    return json.access_token;
  })();
  // Parallel calls share one login; a failed login is not cached. It drops
  // only its OWN entry: a late failure must not delete a newer, good token.
  const entry = { token, expiresAt: Date.now() + 60_000 };
  tokenCache.set(account.clientEmail, entry);
  token.catch(() => {
    if (tokenCache.get(account.clientEmail) === entry) tokenCache.delete(account.clientEmail);
  });
  return token;
}

/** A rejected token (HTTP 401): log in again on the next call instead of reusing it for up to an hour. */
export function forgetVertexToken(clientEmail: string): void {
  tokenCache.delete(clientEmail);
}

/** Test seam: forget cached Vertex logins. */
export function resetVertexTokenCache(): void {
  tokenCache.clear();
}
