/**
 * founderPlansSql.test.ts — release 30, track A: the numbers and names that
 * live both in TypeScript and in 20270119_10 are the same ones. The behaviour
 * of the functions is proved by supabase/tests/rls/founder_plans_r30.sh.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { PRICE_BOOK } from "../pricing/priceBook.ts";
import { FOUNDER_PLAN_CAMPAIGNS, FOUNDER_PLAN_CAMPAIGN_IDS, FOUNDER_PLAN_GRACE_DAYS } from "./founderCampaigns.ts";

const read = (p: string) => readFileSync(new URL(`../../../supabase/migrations/${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SQL = read("20270119_10_client_business_founder_plans.sql");
const END_SQL = read("20270119_11_lawyer_founder_ends_25_jan.sql");
const setting = (key: string) => {
  const m = SQL.match(new RegExp(`\\('${key}',\\s*'(\\{[^']*\\})'::jsonb`));
  assert.ok(m, `${key} is seeded`);
  return JSON.parse(m![1]) as Record<string, unknown>;
};

test("the seats, the dates and the pause of both campaigns (owner v9, file 10)", () => {
  assert.deepEqual(setting("founder_client_campaign"), { starts_on: "2026-12-17", ends_on: "2027-01-25", capacity: 496, sale_paused: false });
  // review M2: the company sale starts paused until the owner decides to open it
  assert.deepEqual(setting("founder_business_campaign"), { starts_on: "2026-12-17", ends_on: "2027-01-25", capacity: 9, sale_paused: true });
  assert.match(SQL, /on conflict \(key\) do nothing;/, "an admin's value is never overwritten");
});

test("the grace is one number", () => {
  assert.match(SQL, new RegExp(`as \\$\\$ select ${FOUNDER_PLAN_GRACE_DAYS} \\$\\$;`));
});

test("each campaign sells, in SQL, the plan, tier and buyer the price book sells", () => {
  for (const id of FOUNDER_PLAN_CAMPAIGN_IDS) {
    const c = FOUNDER_PLAN_CAMPAIGNS[id];
    const item = PRICE_BOOK[id];
    const branch = SQL.slice(SQL.indexOf(`p_campaign = '${id}' then`)).split("select s.value")[0];
    assert.match(branch, new RegExp(`buyer := '${c.buyer}'; plan_id := '${item.grantsPlan}'; tier := '${item.tier}';`));
    assert.ok(SQL.includes(`where s.key = '${c.settingKey}'`));
    assert.deepEqual(item.buyers, [c.buyer]);
    assert.equal(item.founderCampaign, id);
  }
  // the two doors branch on exactly these ids
  assert.equal(SQL.split(`o.item_id in ('${FOUNDER_PLAN_CAMPAIGN_IDS.join("', '")}')`).length - 1, 2);
});

test("the plan row a company order needs is the professional company card of /pricing, at its price", () => {
  assert.match(SQL, /values \('biz-sm-pro', 'pro', 'corporate', '[^']+', '[^']+', 0, 24988,/);
  const cards = readFileSync(new URL("../../constants/pricing/pricing.companies.ts", import.meta.url), "utf8");
  assert.match(cards, /id: "biz-sm-pro", name: "Professional"[^}]*priceYearly: "24,988"/);
});

test("the lawyer's end date moves in its own optional file, and nothing else needs it", () => {
  assert.match(END_SQL, /value ->> 'ends_on' = '2027-01-31'/, "only the date it replaces");
  assert.doesNotMatch(SQL, /update public\.platform_settings/, "20270119_10 touches no existing setting");
  assert.ok(!SQL.includes("20270119_11"));
});
