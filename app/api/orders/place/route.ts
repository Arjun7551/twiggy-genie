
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
        { error: "Please log in to place your order." },
        { status: 401 }
      );
    }

    // 2. Read confirmation ID
    const body = await request.json().catch(() => null);
    const confirmationId = body?.confirmationId;
    const highValueConfirmationId = body?.highValueConfirmationId ?? null;

    if (
      highValueConfirmationId !== null &&
      (typeof highValueConfirmationId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(highValueConfirmationId))
    ) {
      return NextResponse.json(
        { error: "High-value confirmation must match an order preview ID." },
        { status: 400 }
      );
    }

    if (
      typeof confirmationId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        confirmationId
      )
    ) {
      return NextResponse.json(
        { error: "A valid confirmation ID is required." },
        { status: 400 }
      );
    }

    // 3. Place order atomically through PostgreSQL
    const { data, error } = await supabase.rpc(
      "place_order_from_preview_confirmed",
      {
        p_confirmation_id: confirmationId,
        p_high_value_confirmation_id: highValueConfirmationId,
      }
    );

    if (error) {
      console.error("Order placement RPC error:", error);

      const message = error.message || "";

      if (
        message.includes("Invalid confirmation ID") ||
        message.includes("already been used") ||
        message.includes("expired") ||
        message.includes("no longer active") ||
        message.includes("stale") ||
        message.includes("changed") ||
        message.includes("no longer available") ||
        message.includes("High-value order requires explicit confirmation")
      ) {
        return NextResponse.json(
          { error: message },
          { status: 409 }
        );
      }

      if (message.includes("Authentication required")) {
        return NextResponse.json(
          { error: "Please log in to place your order." },
          { status: 401 }
        );
      }

      throw error;
    }

    // 4. Return created order
    return NextResponse.json(
      {
        message: "Order placed successfully.",
        orderId: data.orderId,
        status: data.status,
        totalAmount: data.totalAmount,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Order placement error:", error);

    return NextResponse.json(
      { error: "Failed to place your order." },
      { status: 500 }
    );
  }
}
