/**
 * l21 regs (delivery 30-Nov §2.3): parse the two fixture laws and seed them
 * into an in-memory client — no database, no network. Used by
 * scripts/parsers/parse-laws.l21-regulation-sections.test.ts and by the
 * one-off generator of golden-flag-off-rows.json (written with the code of
 * f7e88546, before §2.3 was built).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseLaws } from "../../parse-laws.ts";
import { seedLaws } from "../../../seed-library.ts";

type Row = Record<string, unknown>;

export const FIXTURE_DIR = __dirname;

/** Copies the fixture .md files to a fresh temp dir with LF line ends (a CRLF checkout must not change the result). */
export function fixtureCopy(files: Record<string, string> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nzamy-l21-regs-"));
  for (const name of fs.readdirSync(FIXTURE_DIR).filter((f) => f.endsWith(".md"))) {
    fs.writeFileSync(path.join(dir, name), fs.readFileSync(path.join(FIXTURE_DIR, name), "utf8").replace(/\r\n/g, "\n"), "utf8");
  }
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text.replace(/\r\n/g, "\n"), "utf8");
  return dir;
}

export function parseFixture(dir: string, options?: unknown): { parsed: Row; report: Record<string, any> } {
  const reportDir = fs.mkdtempSync(path.join(os.tmpdir(), "nzamy-l21-regs-report-"));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const parsed = (parseLaws as any)(dir, reportDir, ...(options === undefined ? [] : [options])) as Row;
  const reportFile = fs.readdirSync(reportDir).find((f) => f.startsWith("parse-report-laws"));
  const report = reportFile ? JSON.parse(fs.readFileSync(path.join(reportDir, reportFile), "utf8")) : {};
  return { parsed, report };
}

export async function seedRows(parsed: Row, options?: unknown): Promise<Record<string, Row[]>> {
  const inserted: Record<string, Row[]> = {};
  const client = {
    async upsert(table: string, rows: Row[]) {
      inserted[table] = [...(inserted[table] || []), ...rows];
      return { data: rows, error: null };
    },
    async delete() { return { error: null }; },
  };
  const errors: string[] = [];
  // JSON round trip: the seeder reads laws.json, never the live objects.
  const data = JSON.parse(JSON.stringify(parsed));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (seedLaws as any)(client, data, false, errors, false, undefined, ...(options === undefined ? [] : [options]));
  if (errors.length) throw new Error(errors.join("\n"));
  return inserted;
}
