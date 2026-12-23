import type { SupabaseClient } from "@supabase/supabase-js";
import { CommerceError } from "@/lib/commerce/errors";
export { CommerceError } from "@/lib/commerce/errors";

export async function addDishToUserCart(supabase: SupabaseClient, dishId: string, quantity: number) {
  if (!/^\S+$/.test(dishId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new CommerceError("Valid dishId and quantity (1-20) are required.", 400);
  }
  const { data, error } = await supabase.rpc("add_cart_item", {
    p_dish_id: dishId.trim(),
    p_quantity: quantity,
  });
  if (error) {
    const message = error.message || "Cart update failed.";
    if (/Authentication required/i.test(message)) throw new CommerceError(message, 401);
    if (/not found/i.test(message)) throw new CommerceError(message, 404);
    if (/quantity|required/i.test(message)) throw new CommerceError(message, 400);
    if (/closed|another restaurant/i.test(message)) throw new CommerceError(message, 409);
    throw error;
  }
  if (!data || typeof data !== "object" || typeof data.cartId !== "string" || typeof data.created !== "boolean" || !data.item) {
    throw new Error("Cart RPC returned an invalid result.");
  }
  return data;
}
