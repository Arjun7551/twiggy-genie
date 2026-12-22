
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(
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

    let body: { reason?: string } = {};

    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const reason =
      typeof body.reason === "string"
        ? body.reason.trim().slice(0, 500)
        : "Cancelled by customer";

    const { data, error } = await supabase.rpc(
      "cancel_order_for_user",
      {
        p_order_id: id,
        p_reason: reason || "Cancelled by customer",
      }
    );

    if (error) {
      console.error("Order cancellation RPC error:", error);

      const message = error.message || "";

      if (message.includes("Order not found")) {
        return NextResponse.json(
          { error: "Order not found" },
          { status: 404 }
        );
      }

      if (
        message.includes("status changed") ||
        message.includes("no longer available")
      ) {
        return NextResponse.json(
          { error: message },
          { status: 409 }
        );
      }

      if (message.includes("Authentication required")) {
        return NextResponse.json(
          { error: "Authentication required" },
          { status: 401 }
        );
      }

      return NextResponse.json(
        { error: "Could not cancel order" },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        message: "Order cancelled successfully.",
        ...data,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Order cancellation error:", error);

    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
