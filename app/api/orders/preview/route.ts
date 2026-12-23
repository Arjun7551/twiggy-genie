import { NextResponse } from "next/server";
import { CommerceError } from "@/lib/commerce/errors";
import { createUserOrderPreview } from "@/lib/commerce/order-preview";
import { createClient } from "@/lib/supabase/server";

export async function POST() {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Please log in to preview your order." }, { status: 401 });
    }

    const result = await createUserOrderPreview(supabase, user.id);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof CommerceError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Order preview error:", error);
    return NextResponse.json({ error: "Failed to generate order preview." }, { status: 500 });
  }
}
