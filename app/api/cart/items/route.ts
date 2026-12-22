
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();

    // 1. Authenticate user
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Please log in to add items to your cart." },
        { status: 401 }
      );
    }

    // 2. Validate request body
    const body = await request.json();
    const { dishId, quantity = 1 } = body;

    if (
      typeof dishId !== "string" ||
      !dishId.trim() ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 20
    ) {
      return NextResponse.json(
        { error: "Valid dishId and quantity (1-20) are required." },
        { status: 400 }
      );
    }

    // 3. Fetch dish and restaurant
    const { data: dish, error: dishError } = await supabase
      .from("dishes")
      .select("id, name, restaurant_id, price")
      .eq("id", dishId.trim())
      .maybeSingle();

    if (dishError) throw dishError;

    if (!dish) {
      return NextResponse.json(
        { error: "Dish not found." },
        { status: 404 }
      );
    }

    const { data: restaurant, error: restaurantError } =
      await supabase
        .from("restaurants")
        .select("id, name, is_open")
        .eq("id", dish.restaurant_id)
        .single();

    if (restaurantError) throw restaurantError;

    if (!restaurant.is_open) {
      return NextResponse.json(
        { error: "This restaurant is currently closed." },
        { status: 409 }
      );
    }

    // 4. Find or create active cart
    let { data: cart, error: cartError } = await supabase
      .from("carts")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (cartError) throw cartError;

    if (!cart) {
      const { data: newCart, error: createCartError } =
        await supabase
          .from("carts")
          .insert({ user_id: user.id })
          .select("id")
          .single();

      if (createCartError) throw createCartError;

      cart = newCart;
    }

    // 5. Prevent mixing restaurants in one cart
    const { data: existingItem, error: existingError } =
      await supabase
        .from("cart_items")
        .select("dish_id")
        .eq("cart_id", cart.id)
        .limit(1)
        .maybeSingle();

    if (existingError) throw existingError;

    if (existingItem) {
      const { data: existingDish, error: existingDishError } =
        await supabase
          .from("dishes")
          .select("restaurant_id")
          .eq("id", existingItem.dish_id)
          .single();

      if (existingDishError) throw existingDishError;

      if (existingDish.restaurant_id !== dish.restaurant_id) {
        return NextResponse.json(
          {
            error:
              "Your cart already contains items from another restaurant. Clear your cart before switching restaurants.",
          },
          { status: 409 }
        );
      }
    }

    // 6. Check whether dish already exists in cart
    const { data: cartItem, error: itemError } = await supabase
      .from("cart_items")
      .select("id, quantity")
      .eq("cart_id", cart.id)
      .eq("dish_id", dish.id)
      .maybeSingle();

    if (itemError) throw itemError;

    let savedItem;

    if (cartItem) {
      const newQuantity = cartItem.quantity + quantity;

      if (newQuantity > 20) {
        return NextResponse.json(
          { error: "Maximum quantity per dish is 20." },
          { status: 400 }
        );
      }

      const { data, error } = await supabase
        .from("cart_items")
        .update({
          quantity: newQuantity,
          updated_at: new Date().toISOString(),
        })
        .eq("id", cartItem.id)
        .select()
        .single();

      if (error) throw error;
      savedItem = data;
    } else {
      const { data, error } = await supabase
        .from("cart_items")
        .insert({
          cart_id: cart.id,
          dish_id: dish.id,
          quantity,
        })
        .select()
        .single();

      if (error) throw error;
      savedItem = data;
    }

    // 7. Return result
    return NextResponse.json(
      {
        message: "Item added to cart successfully.",
        cartId: cart.id,
        restaurant: restaurant.name,
        item: {
          ...savedItem,
          dishName: dish.name,
          unitPrice: dish.price,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Add to cart error:", error);

    return NextResponse.json(
      { error: "Failed to add item to cart." },
      { status: 500 }
    );
  }
}


export async function PATCH(request: NextRequest) {
  try {
    const supabase = await createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Please log in." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { cartItemId, quantity } = body;

    if (
      typeof cartItemId !== "string" ||
      !cartItemId.trim() ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 20
    ) {
      return NextResponse.json(
        { error: "Valid cartItemId and quantity (1-20) are required." },
        { status: 400 }
      );
    }

    const { data: cart } = await supabase
      .from("carts")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (!cart) {
      return NextResponse.json(
        { error: "Active cart not found." },
        { status: 404 }
      );
    }

    const { data: item, error } = await supabase
      .from("cart_items")
      .update({
        quantity,
        updated_at: new Date().toISOString(),
      })
      .eq("id", cartItemId)
      .eq("cart_id", cart.id)
      .select()
      .maybeSingle();

    if (error) throw error;

    if (!item) {
      return NextResponse.json(
        { error: "Cart item not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      message: "Cart item quantity updated.",
      item,
    });
  } catch (error) {
    console.error("Update cart item error:", error);

    return NextResponse.json(
      { error: "Failed to update cart item." },
      { status: 500 }
    );
  }
}


export async function DELETE(request: NextRequest) {
  try {
    const supabase = await createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Please log in." },
        { status: 401 }
      );
    }

    const cartItemId = request.nextUrl.searchParams.get("cartItemId");

    if (!cartItemId) {
      return NextResponse.json(
        { error: "cartItemId is required." },
        { status: 400 }
      );
    }

    const { data: cart } = await supabase
      .from("carts")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (!cart) {
      return NextResponse.json(
        { error: "Active cart not found." },
        { status: 404 }
      );
    }

    const { data: item, error } = await supabase
      .from("cart_items")
      .delete()
      .eq("id", cartItemId)
      .eq("cart_id", cart.id)
      .select("id")
      .maybeSingle();

    if (error) throw error;

    if (!item) {
      return NextResponse.json(
        { error: "Cart item not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      message: "Cart item removed successfully.",
    });
  } catch (error) {
    console.error("Remove cart item error:", error);

    return NextResponse.json(
      { error: "Failed to remove cart item." },
      { status: 500 }
    );
  }
}
