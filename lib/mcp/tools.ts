import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpAuthContext } from "@/lib/mcp/auth";
import { buildCartView, collectCartRows, type CartRow } from "@/lib/mcp/cart-view";
import { collectKeysetRows, sortRestaurantResults } from "@/lib/mcp/restaurant-search";
import { createUserOrderPreview } from "@/lib/commerce/order-preview";
import { addDishToUserCart } from "@/lib/mcp/commerce";
import {
  addToCartInput, addToCartOutput, cancelOrderInput, cancelOrderOutput,
  getMenuInput, getMenuOutput, placeOrderInput, placeOrderOutput,
  previewOrderInput, previewOrderOutput, searchRestaurantsInput,
  searchRestaurantsOutput, trackOrderInput, trackOrderOutput,
  viewCartInput, viewCartOutput,
} from "@/lib/mcp/schemas";

export function registerMcpTools(server: McpServer, context: McpAuthContext) {
  const { supabase, user } = context;

  server.registerTool("search_restaurants", { description: "Search restaurants using supported basic filters.", inputSchema: searchRestaurantsInput, outputSchema: searchRestaurantsOutput }, async (input) => {
    let restaurantIds: string[] | undefined;
    if (input.vegType) {
      const dishRows = await collectKeysetRows(async (cursor, pageSize) => {
        let query = supabase.from("dishes").select("id,restaurant_id").eq("veg_type", input.vegType).order("id", { ascending: true }).limit(pageSize);
        if (cursor !== null) query = query.gt("id", cursor);
        const { data, error } = await query;
        return { rows: data ?? [], error };
      });
      restaurantIds = [...new Set(dishRows.map((row) => row.restaurant_id).filter((id): id is string => typeof id === "string"))];
      if (!restaurantIds.length) {
        const result = { restaurants: [], count: 0 };
        return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
      }
    }

    const restaurants = await collectKeysetRows(async (cursor, pageSize) => {
      let query = supabase.from("restaurants")
        .select("id,name,city,cuisine,rating,price_band,is_open")
        .order("id", { ascending: true })
        .limit(pageSize);
      if (cursor !== null) query = query.gt("id", cursor);
      if (input.city) query = query.ilike("city", input.city);
      if (input.cuisine) query = query.ilike("cuisine", input.cuisine);
      if (input.search) query = query.ilike("name", `%${input.search}%`);
      if (restaurantIds) query = query.in("id", restaurantIds);
      if (input.minRating !== undefined) query = query.gte("rating", input.minRating);
      if (input.maxPriceBand !== undefined) query = query.lte("price_band", input.maxPriceBand);
      if (input.openOnly !== undefined) query = query.eq("is_open", input.openOnly);
      const { data, error } = await query;
      return { rows: data ?? [], error };
    });
    const result = { restaurants: sortRestaurantResults(restaurants), count: restaurants.length };
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });

  server.registerTool("get_menu", { description: "Get a restaurant and its dishes by restaurant ID.", inputSchema: getMenuInput, outputSchema: getMenuOutput }, async ({ restaurantId }) => {
    const [{ data: restaurant, error: restaurantError }, { data: dishes, error: dishesError }] = await Promise.all([
      supabase.from("restaurants").select("id,name,city,cuisine,is_open").eq("id", restaurantId).maybeSingle(),
      supabase.from("dishes").select("id,name,restaurant_id,price,veg_type,rating,jain_friendly,spice_level,prep_minutes").eq("restaurant_id", restaurantId).order("rating", { ascending: false }).limit(200),
    ]);
    if (restaurantError || dishesError) throw new Error("Menu lookup failed.");
    const result = { restaurant, dishes: dishes ?? [], count: dishes?.length ?? 0 };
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

  server.registerTool("add_to_cart", { description: "Add a dish to the authenticated user's active cart.", inputSchema: addToCartInput, outputSchema: addToCartOutput }, async ({ dishId, quantity }) => {
    const result = await addDishToUserCart(supabase, dishId, quantity);
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });
  server.registerTool("preview_order", { description: "Preview the authenticated user's active cart and create a ten-minute confirmation.", inputSchema: previewOrderInput, outputSchema: previewOrderOutput }, async () => {
    const result = await createUserOrderPreview(supabase, user.id);
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  });

  server.registerTool("place_order", { description: "Place an order using a valid, unused preview confirmation ID.", inputSchema: placeOrderInput, outputSchema: placeOrderOutput }, async ({ confirmationId }) => {
    const { data, error } = await supabase.rpc("place_order_from_preview", { p_confirmation_id: confirmationId });
    if (error) {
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
