/**
 * libraryOrderMoved.test.ts — l27 (owner 6 Dec 2026, section ٧; library agent
 * reply ٤): «لائحة التفتيش على الأنشطة السياحية» (LAW-25-0107) was an order page
 * at /laws/orders/2a561c17-de87-5bae-bb2d-595a483456eb until 3 Dec, and is a law
 * page now. The old address answered 404; next.config sends it to the law page.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/nav/libraryOrderMoved.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const FROM = "/laws/orders/2a561c17-de87-5bae-bb2d-595a483456eb";
const TO = "/laws/tourism-activities-inspection-regulation";

test("l27: the moved tourism inspection regulation's old order address goes to its law page (308)", () => {
  const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
  assert.ok(config.includes(`{ source: "${FROM}", destination: "${TO}", permanent: true }`), `${FROM} → ${TO}`);
  // the one order id only: every other order page still opens
  assert.ok(!/source: "\/laws\/orders\/:/.test(config), "no rule takes every order page");
  // the target is a law page (/laws/[slug]), not another redirect
  assert.ok(existsSync(join(process.cwd(), "src", "app", "laws", "[slug]", "page.tsx")));
  assert.ok(!config.includes(`{ source: "${TO}"`), `${TO} redirects again`);
});
