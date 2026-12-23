
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const supabase = await createClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      );
    }

    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuidRegex.test(id)) {
      return NextResponse.json(
        { error: "Invalid order ID" },
        { status: 400 }
      );
    }

    const { data: order, error } = await supabase
      .from("orders")
      .select(`
        *,
        restaurants(id, name),
        order_items(id, dish_id, dish_name, unit_price, quantity)
      `)
      .eq("id", id)
      .eq("user_id", user.id)
      .single();

    if (error || !order) {
      return NextResponse.json(
        { error: "Order not found" },
        { status: 404 }
      );
    }

    
    // Advance the order through the secure database function.
    // Cancelled orders are deliberately left unchanged.
    if (order.status !== "cancelled") {
      const { error: simulationError } = await supabase.rpc(
        "advance_order_status",
        {
          p_order_id: id,
        }
      );

      if (simulationError) {
        console.error("Order simulator error:", simulationError);

        return NextResponse.json(
          { error: "Could not advance order status" },
          { status: 500 }
        );
      }
    }

    // Fetch the latest status after attempting the update.

    const { data: latestOrder, error: latestError } =
      await supabase
        .from("orders")
        .select(`
          *,
          restaurants(id, name),
          order_items(id, dish_id, dish_name, unit_price, quantity)
        `)
        .eq("id", id)
        .eq("user_id", user.id)
        .single();

    if (latestError || !latestOrder) {
      return NextResponse.json(
        { error: "Could not retrieve updated order" },
        { status: 500 }
      );
    }

    return NextResponse.json({ order: latestOrder });
  } catch (error) {
    console.error("Order tracking error:", error);

    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
