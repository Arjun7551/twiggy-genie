
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { collectCartRows } from "@/lib/commerce/cart-pagination";
import { buildCartResponse, type CartReadDishRow } from "@/lib/commerce/cart-read";

export async function GET() {
  try {
    const supabase = await createClient();

    // Authenticate user
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Please log in to view your cart." },
        { status: 401 }
      );
    }

    // Find active cart
    const { data: cart, error: cartError } = await supabase
      .from("carts")
      .select("id, status, created_at, updated_at")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (cartError) throw cartError;

    if (!cart) {
      return NextResponse.json({
        message: "Your cart is empty.",
        items: [],
        itemCount: 0,
        subtotal: 0,
      });
    }

    const cartItems = await collectCartRows(async (cursor, pageSize) => {
      let query = supabase
        .from("cart_items")
        .select("id, dish_id, quantity")
        .eq("cart_id", cart.id)
        .order("id", { ascending: true })
        .limit(pageSize);
      if (cursor !== null) query = query.gt("id", cursor);
      const { data, error } = await query;
      return { rows: data ?? [], error };
    });

    if (!cartItems || cartItems.length === 0) {
      return NextResponse.json({
        cartId: cart.id,
        message: "Your cart is empty.",
        items: [],
        itemCount: 0,
        subtotal: 0,
      });
    }

    const dishMap = new Map<string, CartReadDishRow>();
    const dishIds = cartItems.map((item) => item.dish_id);
    for (let start = 0; start < dishIds.length; start += 100) {
      const batch = dishIds.slice(start, start + 100);
      const { data: dishes, error: dishesError } = await supabase
        .from("dishes")
        .select("id, name, restaurant_id, price, veg_type, rating")
        .in("id", batch);
      if (dishesError) throw dishesError;
      for (const dish of dishes ?? []) dishMap.set(dish.id, dish);
    }

    return NextResponse.json(buildCartResponse(cart.id, cartItems, dishMap));

  } catch (error) {
    console.error("View cart error:", error);

    return NextResponse.json(
      { error: "Failed to fetch cart." },
      { status: 500 }
    );
  }
}
