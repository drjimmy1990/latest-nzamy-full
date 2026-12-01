/**
 * One-off: writes golden-flag-off-rows.json — the seeder rows of the two
 * fixture laws as the code of f7e88546 (before §2.3) produces them. Run once
 * on that commit; the flag-OFF test compares every later build against it.
 *   node --import tsx scripts/parsers/fixtures/l21-regulation-sections/gen-golden.ts
 */
import fs from "node:fs";
import path from "node:path";
import { FIXTURE_DIR, fixtureCopy, parseFixture, seedRows } from "./harness.ts";

void (async () => {
  const { parsed } = parseFixture(fixtureCopy());
  const rows = await seedRows(parsed);
  fs.writeFileSync(path.join(FIXTURE_DIR, "golden-flag-off-rows.json"), JSON.stringify(rows, null, 2) + "\n", "utf8");
  console.log(Object.fromEntries(Object.entries(rows).map(([t, r]) => [t, r.length])));
})();
