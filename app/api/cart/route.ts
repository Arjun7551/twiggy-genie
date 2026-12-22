
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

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

    // Fetch cart items
    const { data: cartItems, error: itemsError } = await supabase
      .from("cart_items")
      .select("id, dish_id, quantity")
      .eq("cart_id", cart.id);

    if (itemsError) throw itemsError;

    if (!cartItems || cartItems.length === 0) {
      return NextResponse.json({
        cartId: cart.id,
        message: "Your cart is empty.",
        items: [],
        itemCount: 0,
        subtotal: 0,
      });
    }

    // Fetch dish details
    const dishIds = cartItems.map((item) => item.dish_id);

    const { data: dishes, error: dishesError } = await supabase
      .from("dishes")
      .select("id, name, restaurant_id, price, veg_type, rating")
      .in("id", dishIds);

    if (dishesError) throw dishesError;

    const dishMap = new Map(
      dishes.map((dish) => [dish.id, dish])
    );

    const items = cartItems.map((item) => {
      const dish = dishMap.get(item.dish_id);

      if (!dish) {
        throw new Error(`Dish ${item.dish_id} not found.`);
      }

      return {
        cartItemId: item.id,
        dishId: dish.id,
        name: dish.name,
        restaurantId: dish.restaurant_id,
        quantity: item.quantity,
        unitPrice: Number(dish.price),
        itemTotal: Number(dish.price) * item.quantity,
        vegType: dish.veg_type,
        rating: dish.rating,
      };
    });

    const subtotal = items.reduce(
      (total, item) => total + item.itemTotal,
      0
    );

    return NextResponse.json({
      cartId: cart.id,
      items,
      itemCount: items.reduce(
        (total, item) => total + item.quantity,
        0
      ),
      subtotal,
    });

  } catch (error) {
    console.error("View cart error:", error);

    return NextResponse.json(
      { error: "Failed to fetch cart." },
      { status: 500 }
    );
  }
}
