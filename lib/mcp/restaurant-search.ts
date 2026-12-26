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

const DEFAULT_RESTAURANT_ID_CHUNK = 80;

export async function queryRestaurantsWithEligibleDishes<
  TRestaurant extends { id: string },
  TDish extends { id: string; restaurant_id?: string | null },
>(params: {
  fetchRestaurantPage: (
    cursor: string | null,
    pageSize: number,
  ) => Promise<{ rows: TRestaurant[]; error: unknown | null }>;
  fetchDishPage: (
    restaurantIds: readonly string[],
    cursor: string | null,
    pageSize: number,
  ) => Promise<{ rows: TDish[]; error: unknown | null }>;
  isDishEligible: (dish: TDish) => boolean;
  pageSize?: number;
  idChunkSize?: number;
}): Promise<TRestaurant[]> {
  const pageSize = params.pageSize ?? 100;
  const idChunkSize = params.idChunkSize ?? DEFAULT_RESTAURANT_ID_CHUNK;
  if (!Number.isInteger(idChunkSize) || idChunkSize < 1) {
    throw new Error("Invalid restaurant id chunk size.");
  }

  const restaurants = await collectKeysetRows(params.fetchRestaurantPage, pageSize);
  if (restaurants.length === 0) return [];

  const eligibleRestaurantIds = new Set<string>();
  for (let index = 0; index < restaurants.length; index += idChunkSize) {
    const restaurantIds = restaurants.slice(index, index + idChunkSize).map((row) => row.id);
    const dishes = await collectKeysetRows(
      (cursor, size) => params.fetchDishPage(restaurantIds, cursor, size),
      pageSize,
    );
    for (const dish of dishes) {
      if (!params.isDishEligible(dish)) continue;
      if (typeof dish.restaurant_id === "string" && dish.restaurant_id) {
        eligibleRestaurantIds.add(dish.restaurant_id);
      }
    }
  }

  return restaurants.filter((restaurant) => eligibleRestaurantIds.has(restaurant.id));
}

export function sortRestaurantResults<T extends { id: string; rating: number | null }>(rows: T[]): T[] {
  return [...rows].sort((left, right) => {
    if (left.rating === null && right.rating !== null) return -1;
    if (left.rating !== null && right.rating === null) return 1;
    if (left.rating !== null && right.rating !== null && left.rating !== right.rating) return right.rating - left.rating;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });
}
