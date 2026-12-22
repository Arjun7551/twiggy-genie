
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST() {
  try {
    const supabase = await createClient();

    // 1. Authenticate user
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Please log in to preview your order." },
        { status: 401 }
      );
    }

    // 2. Fetch delivery profile
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("delivery_address, city, delivery_lat, delivery_lng")
      .eq("id", user.id)
      .single();

    if (profileError) throw profileError;

    if (
      !profile.delivery_address ||
      !profile.city ||
      profile.delivery_lat === null ||
      profile.delivery_lng === null
    ) {
      return NextResponse.json(
        { error: "Please save a valid delivery address in your profile." },
        { status: 400 }
      );
    }

    // 3. Find active cart
    const { data: cart, error: cartError } = await supabase
      .from("carts")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (cartError) throw cartError;

    if (!cart) {
      return NextResponse.json(
        { error: "Your cart is empty." },
        { status: 400 }
      );
    }

    // 4. Fetch cart items
    const { data: cartItems, error: itemsError } = await supabase
      .from("cart_items")
      .select("dish_id, quantity")
      .eq("cart_id", cart.id);

    if (itemsError) throw itemsError;

    if (!cartItems || cartItems.length === 0) {
      return NextResponse.json(
        { error: "Your cart is empty." },
        { status: 400 }
      );
    }

    // 5. Fetch current dish details
    const dishIds = cartItems.map((item) => item.dish_id);

    const { data: dishes, error: dishesError } = await supabase
      .from("dishes")
      .select("id, name, restaurant_id, price, prep_minutes")
      .in("id", dishIds);

    if (dishesError) throw dishesError;

    if (dishes.length !== cartItems.length) {
      return NextResponse.json(
        { error: "Some cart dishes are no longer available." },
        { status: 409 }
      );
    }

    // 6. Ensure all dishes belong to one restaurant
    const restaurantIds = [
      ...new Set(dishes.map((dish) => dish.restaurant_id)),
    ];

    if (restaurantIds.length !== 1) {
      return NextResponse.json(
        { error: "Your cart contains dishes from multiple restaurants." },
        { status: 409 }
      );
    }

    const restaurantId = restaurantIds[0];

    // 7. Fetch restaurant details
    const { data: restaurant, error: restaurantError } = await supabase
      .from("restaurants")
      .select("id, name, is_open, lat, lng")
      .eq("id", restaurantId)
      .single();

    if (restaurantError) throw restaurantError;

    if (!restaurant.is_open) {
      return NextResponse.json(
        { error: "This restaurant is currently closed." },
        { status: 409 }
      );
    }

    // 8. Calculate item totals and subtotal
    const items = cartItems.map((cartItem) => {
      const dish = dishes.find(
        (item) => item.id === cartItem.dish_id
      );

      if (!dish) {
        throw new Error(`Dish ${cartItem.dish_id} not found.`);
      }

      const unitPrice = Number(dish.price);

      return {
        dishId: dish.id,
        dishName: dish.name,
        quantity: cartItem.quantity,
        unitPrice,
        itemTotal: unitPrice * cartItem.quantity,
        prepMinutes: dish.prep_minutes,
      };
    });

    const subtotal = items.reduce(
      (total, item) => total + item.itemTotal,
      0
    );

    const prepMinutes = Math.max(
      ...items.map((item) => item.prepMinutes)
    );

    // 9. Calculate road travel time using Google Routes API
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;

    if (!apiKey) {
      throw new Error("Google Maps API key is not configured.");
    }

    const routeResponse = await fetch(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask":
            "routes.distanceMeters,routes.duration",
        },
        body: JSON.stringify({
          origin: {
            location: {
              latLng: {
                latitude: restaurant.lat,
                longitude: restaurant.lng,
              },
            },
          },
          destination: {
            location: {
              latLng: {
                latitude: profile.delivery_lat,
                longitude: profile.delivery_lng,
              },
            },
          },
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_UNAWARE",
          units: "METRIC",
        }),
        cache: "no-store",
      }
    );

    if (!routeResponse.ok) {
      console.error(
        "Google Routes API failed:",
        routeResponse.status
      );

      return NextResponse.json(
        { error: "Could not calculate delivery travel time." },
        { status: 502 }
      );
    }

    const routeData = await routeResponse.json();
    const route = routeData.routes?.[0];

    if (!route) {
      return NextResponse.json(
        { error: "No delivery route found." },
        { status: 422 }
      );
    }

    const travelSeconds = Number.parseInt(route.duration, 10);

    if (
      !Number.isFinite(travelSeconds) ||
      travelSeconds < 0
    ) {
      throw new Error("Invalid travel duration returned by Google.");
    }

    const travelMinutes = Math.ceil(travelSeconds / 60);
    const distanceKm = Number(
      (route.distanceMeters / 1000).toFixed(2)
    );

    // 10. Calculate final ETA
    const etaMinutes = prepMinutes + travelMinutes;

    // No delivery fee configured yet.
    const deliveryFee = 0;
    const totalAmount = subtotal + deliveryFee;

    // 11. Create confirmation preview valid for 10 minutes
    const expiresAt = new Date(
      Date.now() + 10 * 60 * 1000
    ).toISOString();

    const { data: preview, error: previewError } = await supabase
      .from("order_previews")
      .insert({
        user_id: user.id,
        cart_id: cart.id,
        restaurant_id: restaurant.id,
        items,
        subtotal,
        delivery_fee: deliveryFee,
        total_amount: totalAmount,
        delivery_address: profile.delivery_address,
        city: profile.city,
        distance_km: distanceKm,
        prep_minutes: prepMinutes,
        travel_minutes: travelMinutes,
        eta_minutes: etaMinutes,
        expires_at: expiresAt,
      })
      .select("id, expires_at")
      .single();

    if (previewError) throw previewError;

    // 12. Return order preview
    return NextResponse.json({
      message: "Order preview generated successfully.",
      confirmationId: preview.id,
      expiresAt: preview.expires_at,
      restaurant: restaurant.name,
      items,
      subtotal,
      deliveryFee,
      totalAmount,
      deliveryAddress: profile.delivery_address,
      city: profile.city,
      distanceKm,
      prepMinutes,
      travelMinutes,
      etaMinutes,
    });

  } catch (error) {
    console.error("Order preview error:", error);

    return NextResponse.json(
      { error: "Failed to generate order preview." },
      { status: 500 }
    );
  }
}
