
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  try {
    const { id } = await context.params;
    const supabase = await createClient();
    const params = request.nextUrl.searchParams;

    const vegType = params.get("vegType")?.toLowerCase();
    const jainFriendly = params.get("jainFriendly");
    const search = params.get("search")?.trim();
    const maxPriceParam = params.get("maxPrice");
    const maxSpiceParam = params.get("maxSpiceLevel");
    const minRatingParam = params.get("minRating");

    if (
      vegType &&
      !["veg", "egg", "nonveg"].includes(vegType)
    ) {
      return NextResponse.json(
        { error: "vegType must be veg, egg, or nonveg." },
        { status: 400 }
      );
    }

    if (
      jainFriendly !== null &&
      !["true", "false"].includes(jainFriendly.toLowerCase())
    ) {
      return NextResponse.json(
        { error: "jainFriendly must be true or false." },
        { status: 400 }
      );
    }

    const maxPrice = maxPriceParam === null ? null : Number(maxPriceParam);
    const maxSpice = maxSpiceParam === null ? null : Number(maxSpiceParam);
    const minRating = minRatingParam === null ? null : Number(minRatingParam);

    if (
      maxPrice !== null &&
      (!Number.isFinite(maxPrice) || maxPrice < 0)
    ) {
      return NextResponse.json(
        { error: "maxPrice must be a non-negative number." },
        { status: 400 }
      );
    }

    if (
      maxSpice !== null &&
      (!Number.isInteger(maxSpice) || maxSpice < 0 || maxSpice > 5)
    ) {
      return NextResponse.json(
        { error: "maxSpiceLevel must be between 0 and 5." },
        { status: 400 }
      );
    }

    if (
      minRating !== null &&
      (!Number.isFinite(minRating) || minRating < 0 || minRating > 5)
    ) {
      return NextResponse.json(
        { error: "minRating must be between 0 and 5." },
        { status: 400 }
      );
    }

    const { data: restaurant, error: restaurantError } = await supabase
      .from("restaurants")
      .select("id, name, city, cuisine, is_open")
      .eq("id", id)
      .maybeSingle();

    if (restaurantError) {
      throw restaurantError;
    }

    if (!restaurant) {
      return NextResponse.json(
        { error: "Restaurant not found." },
        { status: 404 }
      );
    }

    let query = supabase
      .from("dishes")
      .select("*")
      .eq("restaurant_id", id)
      .order("rating", { ascending: false });

    if (vegType) {
      query = query.eq("veg_type", vegType);
    }

    if (jainFriendly !== null) {
      query = query.eq(
        "jain_friendly",
        jainFriendly.toLowerCase() === "true"
      );
    }

    if (search) {
      query = query.ilike("name", `%${search}%`);
    }

    if (maxPrice !== null) {
      query = query.lte("price", maxPrice);
    }

    if (maxSpice !== null) {
      query = query.lte("spice_level", maxSpice);
    }

    if (minRating !== null) {
      query = query.gte("rating", minRating);
    }

    const { data: dishes, error } = await query;

    if (error) {
      throw error;
    }

    return NextResponse.json({
      restaurant,
      dishes,
      count: dishes.length,
    });
  } catch (error) {
    console.error("Menu API error:", error);

    return NextResponse.json(
      { error: "Failed to fetch restaurant menu." },
      { status: 500 }
    );
  }
}
