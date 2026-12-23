import type { SupabaseClient } from "@supabase/supabase-js";
import { CommerceError } from "@/lib/commerce/errors";
import { mapOrderPreviewRpcResult } from "@/lib/commerce/preview-contract";

type RouteEstimate = { distanceKm: number; travelMinutes: number };

async function getRouteEstimate(
  restaurant: { lat: number; lng: number },
  profile: { delivery_lat: number; delivery_lng: number },
): Promise<RouteEstimate> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) throw new Error("Google Maps API key is not configured.");
  const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": "routes.distanceMeters,routes.duration",
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: restaurant.lat, longitude: restaurant.lng } } },
      destination: { location: { latLng: { latitude: profile.delivery_lat, longitude: profile.delivery_lng } } },
      travelMode: "DRIVE",
      routingPreference: "TRAFFIC_UNAWARE",
      units: "METRIC",
    }),
    cache: "no-store",
  });
  if (!response.ok) throw new CommerceError("Could not calculate delivery travel time.", 502);
  const route = (await response.json()).routes?.[0];
  if (!route) throw new CommerceError("No delivery route found.", 422);
  const travelSeconds = Number.parseInt(route.duration, 10);
  const distanceMeters = Number(route.distanceMeters);
  if (!Number.isFinite(travelSeconds) || travelSeconds < 0 || !Number.isFinite(distanceMeters) || distanceMeters < 0) {
    throw new Error("Invalid travel data returned by Google.");
  }
  return { distanceKm: Number((distanceMeters / 1000).toFixed(2)), travelMinutes: Math.ceil(travelSeconds / 60) };
}

export async function createUserOrderPreview(supabase: SupabaseClient, userId: string) {
  // These reads supply only Google Routes' advisory estimate. The RPC below
  // independently reads and locks the authoritative cart, dishes and profile.
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("delivery_address,city,delivery_lat,delivery_lng")
    .eq("id", userId)
    .single();
  if (profileError) throw profileError;
  if (!profile.delivery_address || !profile.city || profile.delivery_lat === null || profile.delivery_lng === null) {
    throw new CommerceError("Please save a valid delivery address in your profile.", 400);
  }

  const { data: cart, error: cartError } = await supabase
    .from("carts")
    .select("id")
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  if (cartError) throw cartError;
  if (!cart) throw new CommerceError("Your cart is empty.", 400);

  const { data: cartItems, error: itemsError } = await supabase
    .from("cart_items")
    .select("dish_id,quantity")
    .eq("cart_id", cart.id);
  if (itemsError) throw itemsError;
  if (!cartItems?.length) throw new CommerceError("Your cart is empty.", 400);

  const { data: dishes, error: dishesError } = await supabase
    .from("dishes")
    .select("id,restaurant_id")
    .in("id", cartItems.map((item) => item.dish_id));
  if (dishesError) throw dishesError;
  if (dishes.length !== cartItems.length) throw new CommerceError("Some cart dishes are no longer available.", 409);
  const restaurantIds = [...new Set(dishes.map((dish) => dish.restaurant_id))];
  if (restaurantIds.length !== 1) throw new CommerceError("Your cart contains dishes from multiple restaurants.", 409);

  const { data: restaurant, error: restaurantError } = await supabase
    .from("restaurants")
    .select("id,name,is_open,lat,lng")
    .eq("id", restaurantIds[0])
    .single();
  if (restaurantError) throw restaurantError;
  if (!restaurant.is_open) throw new CommerceError("This restaurant is currently closed.", 409);

  const estimate = await getRouteEstimate(restaurant, profile);
  const { data, error } = await supabase.rpc("create_order_preview", {
    p_distance_km: estimate.distanceKm,
    p_travel_minutes: estimate.travelMinutes,
  });
  if (error) {
    const message = error.message || "Order preview failed.";
    if (/Authentication required/i.test(message)) throw new CommerceError(message, 401);
    if (/profile|quantity|route estimate/i.test(message)) throw new CommerceError(message, 400);
    if (/empty|not found|no longer available|multiple restaurants|closed|changed|without a valid price or restaurant/i.test(message)) throw new CommerceError(message, 409);
    throw error;
  }
  return mapOrderPreviewRpcResult(data);
}
