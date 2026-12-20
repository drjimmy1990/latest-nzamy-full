/**
 * readAllRows.ts — release 33: the database API answers one page (1,000 rows at most)
 * and says nothing of the rest. This reads on until a short page. `complete` is false
 * when the cap was reached first: the caller then says so instead of showing a part as
 * the whole. Order the query by a unique column, or rows may be read twice or missed.
 */
type Page = { data: unknown; error: { code?: string; message?: string } | null };

export async function readAllRows<T>(
  page: (from: number, to: number) => PromiseLike<Page>,
  { size = 500, maxPages = 40 }: { size?: number; maxPages?: number } = {},
): Promise<{ rows: T[]; complete: boolean; error: null } | { rows: null; complete: false; error: { code?: string; message?: string } }> {
  const rows: T[] = [];
  for (let n = 0; n < maxPages; n++) {
    const { data, error } = await page(n * size, (n + 1) * size - 1);
    if (error) return { rows: null, complete: false, error };
    const got = (Array.isArray(data) ? data : []) as T[];
    rows.push(...got);
    if (got.length < size) return { rows, complete: true, error: null };
  }
  return { rows, complete: false, error: null };
}
