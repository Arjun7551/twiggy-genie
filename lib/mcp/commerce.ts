import type { SupabaseClient } from "@supabase/supabase-js";
import { CommerceError } from "@/lib/commerce/errors";
import { validateAddToCartConstraints, type UserProfileConstraints } from "@/lib/ai/constraints";
import { collectCartRows } from "@/lib/commerce/cart-pagination";
export { CommerceError } from "@/lib/commerce/errors";

export async function addDishToUserCart(supabase: SupabaseClient, userId: string, dishId: string, quantity: number) {
  if (!/^\S+$/.test(dishId) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new CommerceError("Valid dishId and quantity (1-20) are required.", 400);
  }
  const [profileResult, dishResult, cartResult] = await Promise.all([
    supabase.from("profiles").select("full_name,diet,allergens,city,budget,delivery_address").eq("id", userId).maybeSingle(),
    supabase.from("dishes").select("id,name,price,veg_type,jain_friendly,allergens,restaurant_id").eq("id", dishId.trim()).maybeSingle(),
    supabase.from("carts").select("id").eq("user_id", userId).eq("status", "active").maybeSingle(),
  ]);
  if (profileResult.error || dishResult.error || cartResult.error) {
    throw new CommerceError("Dish restrictions could not be verified. Please try again.", 503);
  }
  const profileRow = profileResult.data;
  const dish = dishResult.data;
  if (!profileRow || !dish) throw new CommerceError("Dish could not be verified.", 404);
  const profile: UserProfileConstraints = {
    fullName: profileRow.full_name ?? null,
    diet: profileRow.diet ?? "veg",
    allergens: Array.isArray(profileRow.allergens) ? profileRow.allergens : [],
    city: profileRow.city ?? null,
    budget: profileRow.budget === null || profileRow.budget === undefined ? null : Number(profileRow.budget),
    deliveryAddress: profileRow.delivery_address ?? null,
  };
  let currentCartSubtotal = 0;
  const activeCartId = cartResult.data?.id;
  if (activeCartId) {
    const rows = await collectCartRows(async (cursor, pageSize) => {
      let query = supabase.from("cart_items").select("id,quantity,dishes(price)").eq("cart_id", activeCartId)
        .order("id", { ascending: true }).limit(pageSize);
      if (cursor !== null) query = query.gt("id", cursor);
      const { data, error } = await query;
      return { rows: data ?? [], error };
    });
    currentCartSubtotal = rows.reduce((subtotal, row) => {
      const linked = Array.isArray(row.dishes) ? row.dishes[0] : row.dishes;
      const unitPrice = Number((linked as { price?: unknown } | null)?.price);
      if (!Number.isFinite(unitPrice) || !Number.isInteger(row.quantity) || row.quantity < 1) {
        throw new CommerceError("Cart contents could not be verified.", 409);
      }
      return subtotal + unitPrice * row.quantity;
    }, 0);
  }
  const validation = validateAddToCartConstraints({ dish, quantity, currentCartSubtotal, profile });
  if (!validation.allowed) throw new CommerceError(validation.reason, 409);

  const { data, error } = await supabase.rpc("add_cart_item", {
    p_dish_id: dishId.trim(),
    p_quantity: quantity,
  });
  if (error) {
    const message = error.message || "Cart update failed.";
    if (/Authentication required/i.test(message)) throw new CommerceError(message, 401);
    if (/not found/i.test(message)) throw new CommerceError(message, 404);
    if (/quantity|required/i.test(message)) throw new CommerceError(message, 400);
    if (/closed|another restaurant|dietary|allergen|budget/i.test(message)) throw new CommerceError(message, 409);
    throw error;
  }
  if (!data || typeof data !== "object" || typeof data.cartId !== "string" || typeof data.created !== "boolean" || !data.item) {
    throw new Error("Cart RPC returned an invalid result.");
  }
  return data;
}
