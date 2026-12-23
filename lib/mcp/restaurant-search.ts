export type KeysetRow = { id: string };

export async function collectKeysetRows<T extends KeysetRow>(
  fetchPage: (cursor: string | null, pageSize: number) => Promise<{ rows: T[]; error: unknown | null }>,
  pageSize = 100,
): Promise<T[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new Error("Invalid restaurant page size.");
  const rows: T[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;

  while (true) {
    const page = await fetchPage(cursor, pageSize);
    if (page.error) throw new Error("Restaurant search pagination failed.");
    if (page.rows.length > pageSize) throw new Error("Restaurant search returned an oversized page.");

    for (const row of page.rows) {
      if (typeof row.id !== "string" || (cursor !== null && row.id <= cursor) || seen.has(row.id)) {
        throw new Error("Restaurant search pagination did not advance consistently.");
      }
      seen.add(row.id);
      rows.push(row);
    }

    if (page.rows.length < pageSize) return rows;
    const nextCursor = page.rows.at(-1)?.id;
    if (!nextCursor || nextCursor === cursor) throw new Error("Restaurant search pagination did not advance.");
    cursor = nextCursor;
  }
}

export function sortRestaurantResults<T extends { id: string; rating: number | null }>(rows: T[]): T[] {
  return [...rows].sort((left, right) => {
    if (left.rating === null && right.rating !== null) return -1;
    if (left.rating !== null && right.rating === null) return 1;
    if (left.rating !== null && right.rating !== null && left.rating !== right.rating) return right.rating - left.rating;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}
