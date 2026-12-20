import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Owner v11 (20 Dec 2026), test ٢٩٦: «رفض» and «اعتماد» were drawn only under the
// mouse, so the screen looked as if it had neither, and a phone never showed them.
// What a person presses is always drawn; only these decorations wait for the mouse.
const DECORATION: Record<string, number> = {
  "src/app/ai/templates/page.tsx": 1, // the cover over a card that is a button itself
  "src/app/dashboard/firm/finance/page.tsx": 1, // a bar's value
  "src/app/dashboard/firm/finance/reports/page.tsx": 2, // a bar's value
  "src/app/dashboard/lawyer/clients/page.tsx": 1, // the row's arrow
  "src/app/dashboard/lawyer/clients/[id]/page.tsx": 1, // the row's arrow
  "src/app/services/tracking/page.tsx": 1, // the card's arrow line
  "src/components/admin/graphExplorer/ExplorerSidebar.tsx": 1, // the row's icon
};

function tsx(dir: string): string[] {
  return readdirSync(join(process.cwd(), dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? tsx(`${dir}/${e.name}`) : e.name.endsWith(".tsx") ? [`${dir}/${e.name}`] : [],
  );
}

test("no button waits for the mouse to be drawn", () => {
  const found: Record<string, number> = {};
  for (const file of tsx("src")) {
    const hidden = readFileSync(join(process.cwd(), file), "utf8")
      .split("\n")
      // A tooltip takes no press; «md:group-hover» with the keyboard's focus: hidden on a wide screen only (the task cards).
      .filter((line) => !line.includes("pointer-events-none") && /(?<![\w:-])opacity-0(?![\w-])/.test(line) && /(?<!md:)group-hover(?:\/\w+)?:opacity-100/.test(line)).length;
    if (hidden) found[file] = hidden;
  }
  assert.deepEqual(found, DECORATION);
});
