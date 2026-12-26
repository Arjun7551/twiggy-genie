import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpAuthContext } from "@/lib/mcp/auth";
import { buildCartView, collectCartRows, type CartRow } from "@/lib/mcp/cart-view";
import { collectKeysetRows, queryRestaurantsWithEligibleDishes, sortRestaurantResults } from "@/lib/mcp/restaurant-search";
import { canonicalCityName } from "@/lib/ai/city-resolution";
import { createUserOrderPreview } from "@/lib/commerce/order-preview";
import { addDishToUserCart } from "@/lib/mcp/commerce";
import { filterDishesForProfile, normalizeAllergens } from "@/lib/ai/constraints";
import {
  addToCartInput, addToCartOutput, cancelOrderInput, cancelOrderOutput,
  getMenuInput, getMenuOutput, placeOrderInput, placeOrderOutput,
  previewOrderInput, previewOrderOutput, searchRestaurantsInput,
  searchRestaurantsOutput, trackOrderInput, trackOrderOutput,
  viewCartInput, viewCartOutput,
} from "@/lib/mcp/schemas";

export function registerMcpTools(server: McpServer, context: McpAuthContext) {
  const { supabase, user } = context;
  const getProfileConstraints = async () => {
    const { data, error } = await supabase.from("profiles").select("diet,allergens,city").eq("id", user.id).maybeSingle();
    if (error || !data) throw new Error("Could not load your dietary preferences.");
    return { diet: data.diet ?? "veg", allergens: normalizeAllergens(data.allergens), city: data.city ?? null };
  };

  server.registerTool("search_restaurants", { description: "Search restaurants and return only places with dishes that match the authenticated user's diet and allergen restrictions. maxDishPrice is a per-item price ceiling. Pass the city the user named; an explicit city overrides the profile city.", inputSchema: searchRestaurantsInput, outputSchema: searchRestaurantsOutput }, async (input) => {
    const profile = await getProfileConstraints();
    const explicitCity = input.city?.trim();
    const fallbackCity = profile.city?.trim();
    const city = explicitCity
      ? (canonicalCityName(explicitCity) ?? explicitCity)
      : fallbackCity
        ? (canonicalCityName(fallbackCity) ?? fallbackCity)
        : undefined;
    const dietKey = profile.diet.trim().toLowerCase().replaceAll("-", "");
    const restaurants = sortRestaurantResults(await queryRestaurantsWithEligibleDishes({
      isDishEligible: (dish) => filterDishesForProfile([dish], profile, input.maxDishPrice).length === 1,
      fetchRestaurantPage: async (cursor, pageSize) => {
        let query = supabase.from("restaurants").select("id,name,city,cuisine,rating,price_band,is_open").order("id", { ascending: true }).limit(pageSize);
        if (cursor !== null) query = query.gt("id", cursor);
        if (city) query = query.ilike("city", city);
        if (input.cuisine) query = query.ilike("cuisine", input.cuisine);
        if (input.search) query = query.ilike("name", `%${input.search}%`);
        if (input.minRating !== undefined) query = query.gte("rating", input.minRating);
        if (input.maxPriceBand !== undefined) query = query.lte("price_band", input.maxPriceBand);
        if (input.openOnly !== undefined) query = query.eq("is_open", input.openOnly);
        const { data, error } = await query;
        return { rows: data ?? [], error };
      },
      fetchDishPage: async (restaurantIds, cursor, pageSize) => {
        let query = supabase.from("dishes").select("id,restaurant_id,veg_type,jain_friendly,allergens,price").in("restaurant_id", [...restaurantIds]).order("id", { ascending: true }).limit(pageSize);
        if (cursor !== null) query = query.gt("id", cursor);
        if (dietKey === "veg" || dietKey === "jain") query = query.eq("veg_type", "veg");
        if (dietKey === "eggetarian") query = query.in("veg_type", ["veg", "egg"]);
        if (input.vegType) query = query.eq("veg_type", input.vegType);
        if (input.maxDishPrice !== undefined) query = query.lte("price", input.maxDishPrice);
        const { data, error } = await query;
        return { rows: data ?? [], error };
      },
    }));
    const result = { restaurants, count: restaurants.length };
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });

  server.registerTool("get_menu", { description: "Get a restaurant menu filtered for the authenticated user's diet and allergens. Use search to match dish names; maxPrice is a per-dish ceiling.", inputSchema: getMenuInput, outputSchema: getMenuOutput }, async (input) => {
    const profile = await getProfileConstraints();
    const [{ data: restaurant, error: restaurantError }, dishes] = await Promise.all([
      supabase.from("restaurants").select("id,name,city,cuisine,is_open").eq("id", input.restaurantId).maybeSingle(),
      collectKeysetRows(async (cursor, pageSize) => {
        let query = supabase.from("dishes").select("id,name,restaurant_id,price,veg_type,rating,jain_friendly,spice_level,prep_minutes,allergens")
          .eq("restaurant_id", input.restaurantId).order("id", { ascending: true }).limit(pageSize);
        if (cursor !== null) query = query.gt("id", cursor);
        if (input.search) query = query.ilike("name", `%${input.search}%`);
        if (input.maxPrice !== undefined) query = query.lte("price", input.maxPrice);
        if (input.maxSpiceLevel !== undefined) query = query.lte("spice_level", input.maxSpiceLevel);
        if (input.minRating !== undefined) query = query.gte("rating", input.minRating);
        if (input.vegType) query = query.eq("veg_type", input.vegType);
        if (input.jainFriendly !== undefined) query = query.eq("jain_friendly", input.jainFriendly);
        const { data, error } = await query;
        return { rows: data ?? [], error };
      }),
    ]);
    if (restaurantError) throw new Error("Menu lookup failed.");
    const eligibleDishes = filterDishesForProfile(dishes, profile, input.maxPrice).sort((left, right) => {
      const leftRating = left.rating ?? -1;
      const rightRating = right.rating ?? -1;
      return rightRating - leftRating || left.id.localeCompare(right.id);
    });
    const result = { restaurant, dishes: eligibleDishes, count: eligibleDishes.length };
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });

  server.registerTool("view_cart", { description: "View the authenticated user's active cart.", inputSchema: viewCartInput, outputSchema: viewCartOutput }, async () => {
    const { data: cart, error } = await supabase.from("carts").select("id").eq("user_id", user.id).eq("status", "active").maybeSingle();
    if (error) throw new Error("Cart lookup failed.");
    if (!cart) {
      const result = { cartId: null, items: [], itemCount: 0, subtotal: 0 };
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    }
    const rows = await collectCartRows(async (cursor, pageSize) => {
      let query = supabase.from("cart_items")
        .select("id,dish_id,quantity,dishes(id,name,price,restaurant_id,veg_type,rating)")
        .eq("cart_id", cart.id)
        .order("id", { ascending: true })
        .limit(pageSize);
      if (cursor !== null) query = query.gt("id", cursor);
      const { data: page, error: pageError } = await query;
      return { rows: (page ?? []) as unknown as CartRow[], error: pageError };
    });
    let result;
    try {
      result = buildCartView(cart.id, rows);
    } catch {
      throw new Error("Cart contains an invalid or unavailable item.");
    }
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });

  server.registerTool("add_to_cart", { description: "Add a dish to the authenticated user's active cart after checking profile dietary restrictions, allergens, and order budget.", inputSchema: addToCartInput, outputSchema: addToCartOutput }, async ({ dishId, quantity }) => {
    const result = await addDishToUserCart(supabase, user.id, dishId, quantity);
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });
  server.registerTool("preview_order", { description: "Preview the authenticated user's active cart and create a ten-minute confirmation.", inputSchema: previewOrderInput, outputSchema: previewOrderOutput }, async () => {
    const result = await createUserOrderPreview(supabase, user.id);
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });

  server.registerTool("place_order", { description: "Place an order using a valid, unused preview confirmation ID. For totals above ₹2,000, explicitly set highValueConfirmationId to that same ID after the user confirms the amount.", inputSchema: placeOrderInput, outputSchema: placeOrderOutput }, async ({ confirmationId, highValueConfirmationId }) => {
    const { data, error } = await supabase.rpc("place_order_from_preview_confirmed", { p_confirmation_id: confirmationId, p_high_value_confirmation_id: highValueConfirmationId });
    if (error) {
      if (/High-value order requires explicit confirmation/i.test(error.message)) {
        const result = { success: false, message: "This order exceeds ₹2,000 and requires explicit confirmation of the amount." };
        return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
      }
      const message = /expired|already been used|invalid confirmation|no longer active|stale|changed|no longer available/i.test(error.message) ? "Confirmation is invalid, expired, already used, or the cart or preview has changed." : "Order placement failed.";
      return { content: [{ type: "text", text: JSON.stringify({ success: false, message }) }], structuredContent: { success: false, message } };
    }
    const result = { success: true, message: "Order placed successfully.", orderId: data.orderId, status: data.status, totalAmount: Number(data.totalAmount) };
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });

  server.registerTool("track_order", { description: "Read an order belonging to the authenticated user.", inputSchema: trackOrderInput, outputSchema: trackOrderOutput }, async ({ orderId }) => {
    const { data, error } = await supabase.from("orders").select("id,status,total_amount,created_at,eta_minutes,restaurants(id,name),order_items(id,dish_name,unit_price,quantity)").eq("id", orderId).eq("user_id", user.id).maybeSingle();
    if (error) throw new Error("Order lookup failed.");
    const result = { found: Boolean(data), order: data };
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });

  server.registerTool("cancel_order", { description: "Cancel an order through the existing user-scoped database function.", inputSchema: cancelOrderInput, outputSchema: cancelOrderOutput }, async ({ orderId, reason }) => {
    const { data, error } = await supabase.rpc("cancel_order_for_user", { p_order_id: orderId, p_reason: (reason || "Cancelled by customer").slice(0, 500) });
    if (error) {
      const message = /order not found/i.test(error.message) ? "Order not found." : /status changed|no longer available/i.test(error.message) ? "Order can no longer be cancelled." : "Order cancellation failed.";
      return { content: [{ type: "text", text: JSON.stringify({ success: false, message }) }], structuredContent: { success: false, message } };
    }
    const result = { success: true, message: "Order cancelled successfully.", orderId, status: data?.status ?? "cancelled" };
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });
}
