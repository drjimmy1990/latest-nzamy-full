/**
 * A-56 (profile audit 2026-12-10): the case and client pickers of the
 * time / expenses / trust / fee-statement screens read a capped list. When
 * the server says the list was cut, the screen says how many of how many it
 * shows — and, for cases, where the rest are reached. Pure.
 */

export type PickerReadSummary =
  | { ok: true; truncated: boolean; shown: number; total: number | null }
  | { ok: false };

const ar = (n: number) => n.toLocaleString("ar-SA");

export function pickerTruncationNotice(cases: PickerReadSummary, clients: PickerReadSummary): string | null {
  const parts: string[] = [];
  if (cases.ok && cases.truncated && cases.total !== null) {
    parts.push(
      `قائمة القضايا تعرض ${ar(cases.shown)} من ${ar(cases.total)} فقط — لقضية غير ظاهرة استعمل قسم «الوقت والمصروفات» في صفحة القضية.`,
    );
  }
  if (clients.ok && clients.truncated && clients.total !== null) {
    parts.push(`قائمة الموكلين تعرض ${ar(clients.shown)} من ${ar(clients.total)} فقط.`);
  }
  return parts.length > 0 ? parts.join(" ") : null;
}
