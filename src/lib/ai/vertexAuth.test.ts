/**
 * vertexAuth.test.ts — batch l24 «licence»: the Vertex login shared by the
 * library embeddings and the two generateContent checks. embeddingClient.test.ts
 * still pins the embeddings' own behaviour, unchanged by the move.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/vertexAuth.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  VERTEX_TOKEN_URL,
  VertexLoginError,
  forgetVertexToken,
  parseVertexServiceAccount,
  resetVertexTokenCache,
  vertexAccessToken,
  vertexHost,
  vertexLocation,
  vertexModelUrl,
  vertexProjectId,
} from "./vertexAuth.ts";

function fakeServiceAccountB64(email = "checker@demo-project.iam.gserviceaccount.com"): string {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return Buffer.from(
    JSON.stringify({
      type: "service_account",
      project_id: "demo-project",
      client_email: email,
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    }),
  ).toString("base64");
}

test("service account: the three fields or null; project and location overrides", () => {
  assert.equal(parseVertexServiceAccount(undefined), null);
  assert.equal(parseVertexServiceAccount("  "), null);
  assert.equal(parseVertexServiceAccount("bm90LWpzb24="), null, "not JSON");
  assert.equal(parseVertexServiceAccount(Buffer.from('{"project_id":"p"}').toString("base64")), null, "no key / e-mail");
  const sa = parseVertexServiceAccount(fakeServiceAccountB64());
  assert.equal(sa?.projectId, "demo-project");
  assert.equal(sa?.clientEmail, "checker@demo-project.iam.gserviceaccount.com");
  assert.equal(vertexProjectId({}, sa!), "demo-project");
  assert.equal(vertexProjectId({ VERTEX_PROJECT_ID: " other " }, sa!), "other");
  assert.equal(vertexLocation({}), "global");
  assert.equal(vertexLocation({ VERTEX_LOCATION: "europe-west4" }), "europe-west4");
});

test("model address: the global host vs a regional host, exactly as the embeddings built it", () => {
  assert.equal(vertexHost("global"), "https://aiplatform.googleapis.com");
  assert.equal(vertexHost("us-central1"), "https://us-central1-aiplatform.googleapis.com");
  assert.equal(
    vertexModelUrl({ projectId: "demo-project", location: "global", model: "gemini-2.5-flash" }, "generateContent"),
    "https://aiplatform.googleapis.com/v1/projects/demo-project/locations/global/publishers/google/models/gemini-2.5-flash:generateContent",
  );
  assert.equal(
    vertexModelUrl({ projectId: "demo-project", location: "me-central2", model: "gemini-embedding-2" }, "batchEmbedContents"),
    "https://me-central2-aiplatform.googleapis.com/v1/projects/demo-project/locations/me-central2/publishers/google/models/gemini-embedding-2:batchEmbedContents",
  );
});

test("login: one shared login, a signed JWT, a refusal is a VertexLoginError (status only) and is not cached; forget drops a token", async () => {
  resetVertexTokenCache();
  const sa = parseVertexServiceAccount(fakeServiceAccountB64("forget@demo-project.iam.gserviceaccount.com"))!;
  let logins = 0;
  let refuse = false;
  const request = async (url: string, init: RequestInit) => {
    assert.equal(url, VERTEX_TOKEN_URL);
    logins++;
    const form = new URLSearchParams(String(init.body));
    assert.equal(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
    const parts = String(form.get("assertion")).split(".");
    assert.equal(parts.length, 3, "header.claims.signature");
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    assert.equal(claims.scope, "https://www.googleapis.com/auth/cloud-platform");
    assert.equal(claims.aud, VERTEX_TOKEN_URL);
    if (refuse) return new Response('{"error":"invalid_grant","error_description":"secret detail"}', { status: 400 });
    return new Response(JSON.stringify({ access_token: `t-${logins}`, expires_in: 3600 }), { status: 200 });
  };
  const [a, b] = await Promise.all([vertexAccessToken(sa, request), vertexAccessToken(sa, request)]);
  assert.equal(a, "t-1");
  assert.equal(b, "t-1");
  assert.equal(logins, 1, "parallel calls share one login");
  assert.equal(await vertexAccessToken(sa, request), "t-1", "cached");

  forgetVertexToken(sa.clientEmail);
  refuse = true;
  await assert.rejects(vertexAccessToken(sa, request), (err: unknown) => {
    assert.ok(err instanceof VertexLoginError);
    assert.equal(err.status, 400);
    assert.doesNotMatch(err.message, /secret detail|invalid_grant/, "never the endpoint's body");
    return true;
  });
  refuse = false;
  assert.equal(await vertexAccessToken(sa, request), "t-3", "a failed login is not cached");
  resetVertexTokenCache();
});

test("a login that fails late does not delete a newer, good token", async () => {
  resetVertexTokenCache();
  const sa = parseVertexServiceAccount(fakeServiceAccountB64("late@demo-project.iam.gserviceaccount.com"))!;
  let failFirst: (() => void) | null = null;
  const slowFail = () =>
    new Promise<Response>((_resolve, reject) => {
      failFirst = () => reject(new Error("aborted"));
    });
  const first = vertexAccessToken(sa, slowFail);
  first.catch(() => {});
  forgetVertexToken(sa.clientEmail); // e.g. a 401 elsewhere: the next caller logs in again
  let logins = 0;
  const good = async () => {
    logins++;
    return new Response(JSON.stringify({ access_token: "fresh", expires_in: 3600 }), { status: 200 });
  };
  assert.equal(await vertexAccessToken(sa, good), "fresh");
  failFirst!();
  await assert.rejects(first);
  assert.equal(await vertexAccessToken(sa, good), "fresh");
  assert.equal(logins, 1, "the late failure left the fresh token in place");
  resetVertexTokenCache();
});

test("one implementation: embeddingClient no longer carries its own JWT / token code", () => {
  const src = readFileSync(join(import.meta.dirname, "embeddingClient.ts"), "utf8");
  for (const gone of ["createSign", "oauth2.googleapis.com", "aiplatform.googleapis.com", "vertexTokenCache"]) {
    assert.equal(src.includes(gone), false, gone);
  }
  assert.ok(src.includes('vertexModelUrl(vertex, "batchEmbedContents")'));
  assert.ok(src.includes("forgetVertexToken(vertex.clientEmail)"));
});
