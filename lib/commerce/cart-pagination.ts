export type CartPageRow = { id: string };

export async function collectCartRows<T extends CartPageRow>(
  fetchPage: (cursor: string | null, pageSize: number) => Promise<{ rows: T[]; error: unknown | null }>,
  pageSize = 100,
): Promise<T[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new Error("Invalid cart page size.");
  }

  const rows: T[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;

  while (true) {
    const page = await fetchPage(cursor, pageSize);
    if (page.error) throw new Error("Cart item pagination failed.");
    if (page.rows.length > pageSize) throw new Error("Cart item pagination returned an oversized page.");

    for (const row of page.rows) {
      if (!row.id || (cursor !== null && row.id <= cursor) || seen.has(row.id)) {
        throw new Error("Cart item pagination did not advance consistently.");
      }
      seen.add(row.id);
      rows.push(row);
    }

    if (page.rows.length < pageSize) return rows;
    const nextCursor = page.rows.at(-1)?.id;
    if (!nextCursor || nextCursor === cursor) {
      throw new Error("Cart item pagination did not advance.");
    }
    cursor = nextCursor;
  }
}
