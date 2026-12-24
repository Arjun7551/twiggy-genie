import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { addDishToUserCart, CommerceError } from "@/lib/mcp/commerce";

function rpcStatus(message: string, fallback = 500) {
  if (/Authentication required/i.test(message)) return 401;
  if (/required|quantity|valid/i.test(message)) return 400;
  if (/not found/i.test(message)) return 404;
  if (/closed|another restaurant|changed|dietary|allergen|budget/i.test(message)) return 409;
  return fallback;
}

function fail(error: unknown, fallback: string) {
  if (error instanceof CommerceError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error(fallback, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: "Please log in to add items to your cart." }, { status: 401 });

    const body = await request.json().catch(() => null);
    const dishId = body?.dishId;
    const quantity = body?.quantity ?? 1;
    if (typeof dishId !== "string" || !dishId.trim() || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      return NextResponse.json({ error: "Valid dishId and quantity (1-20) are required." }, { status: 400 });
    }

    let data;
    try {
      data = await addDishToUserCart(supabase, user.id, dishId.trim(), quantity);
    } catch (error) {
      if (error instanceof CommerceError) return NextResponse.json({ error: error.message }, { status: error.status });
      throw error;
    }
    return NextResponse.json({
      message: data.message,
      cartId: data.cartId,
      restaurant: data.restaurant,
      item: data.item,
    }, { status: 200 });
  } catch (error) {
    return fail(error, "Failed to add item to cart.");
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Please log in." }, { status: 401 });

    const body = await request.json().catch(() => null);
    const cartItemId = body?.cartItemId;
    const quantity = body?.quantity;
    if (typeof cartItemId !== "string" || !cartItemId.trim() || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      return NextResponse.json({ error: "Valid cartItemId and quantity (1-20) are required." }, { status: 400 });
    }

    const { data: item, error } = await supabase.rpc("set_cart_item_quantity", {
      p_cart_item_id: cartItemId,
      p_quantity: quantity,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: rpcStatus(error.message) });
    return NextResponse.json({ message: "Cart item quantity updated.", item });
  } catch (error) {
    return fail(error, "Failed to update cart item.");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Please log in." }, { status: 401 });

    const cartItemId = request.nextUrl.searchParams.get("cartItemId");
    if (!cartItemId) return NextResponse.json({ error: "cartItemId is required." }, { status: 400 });
    const { error } = await supabase.rpc("remove_cart_item", { p_cart_item_id: cartItemId });
    if (error) return NextResponse.json({ error: error.message }, { status: rpcStatus(error.message) });
    return NextResponse.json({ message: "Cart item removed successfully." });
  } catch (error) {
    return fail(error, "Failed to remove cart item.");
  }
}
