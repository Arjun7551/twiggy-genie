import type { SupabaseClient } from "@supabase/supabase-js";
import { isActiveOrderStatus } from "./order-ui";

export type PersistedOrderRecord = {
  id: string;
  status: string;
  total_amount: number;
  eta_minutes: number | null;
  created_at: string;
  restaurants?: { id: string; name: string } | null;
  order_items?: Array<{
    id: string;
    dish_id: string;
    dish_name: string;
    unit_price: number;
    quantity: number;
  }>;
};

export type OrderQuerySupabaseLike = {
  from(table: string): {
    select(columns: string): {
      eq(col: string, val: string): {
        order(
          col: string,
          opts: { ascending: boolean },
        ): {
          limit(n: number): PromiseLike<{
            data: unknown;
            error: unknown;
          }>;
        };
      };
    };
  };
};

export async function loadUserActiveOrders(
  supabase: SupabaseClient | OrderQuerySupabaseLike,
  userId: string,
): Promise<PersistedOrderRecord[]> {
  if (!userId) return [];

  const client = supabase as OrderQuerySupabaseLike;
  const { data, error } = await client
    .from("orders")
    .select(
      "id, status, total_amount, eta_minutes, created_at, restaurants(id, name), order_items(id, dish_id, dish_name, unit_price, quantity)",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error || !Array.isArray(data)) {
    return [];
  }

  return (data as PersistedOrderRecord[]).filter((order) =>
    isActiveOrderStatus(order.status),
  );
}
