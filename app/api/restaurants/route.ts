
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { canonicalCityName } from "@/lib/ai/city-resolution";
import { collectKeysetRows, sortRestaurantResults } from "@/lib/mcp/restaurant-search";
import { filterDishesForProfile, normalizeAllergens } from "@/lib/ai/constraints";

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const params = request.nextUrl.searchParams;
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    let profile = { diet: "veg", allergens: [] as string[], city: null as string | null, delivery_lat: null as number | null, delivery_lng: null as number | null };
    if (user) {
      const { data: profileRow, error: profileError } = await supabase.from("profiles")
        .select("diet,allergens,city,delivery_lat,delivery_lng").eq("id", user.id).maybeSingle();
      if (profileError) throw profileError;
      if (profileRow) profile = { diet: profileRow.diet ?? "veg", allergens: normalizeAllergens(profileRow.allergens), city: profileRow.city ?? null, delivery_lat: profileRow.delivery_lat, delivery_lng: profileRow.delivery_lng };
    }

    const rawCity = params.get("city")?.trim() ?? "";
    const city = rawCity ? (canonicalCityName(rawCity) ?? rawCity) : "";
    const cuisine = params.get("cuisine")?.trim();
    const search = params.get("search")?.trim();
    const vegType = params.get("vegType")?.toLowerCase();

    const minRatingParam = params.get("minRating");
    const maxPriceBandParam = params.get("maxPriceBand");
    const maxDishPriceParam = params.get("maxDishPrice");
    const maxEtaParam = params.get("maxEtaMinutes");
    const openOnlyParam = params.get("openOnly");

    const minRating =
      minRatingParam === null ? null : Number(minRatingParam);

    const maxPriceBand =
      maxPriceBandParam === null ? null : Number(maxPriceBandParam);

    const maxDishPrice =
      maxDishPriceParam === null ? null : Number(maxDishPriceParam);

    const maxEtaMinutes =
      maxEtaParam === null ? null : Number(maxEtaParam);

    // 1. Validate filters
    if (vegType && !["veg", "egg", "nonveg"].includes(vegType)) {
      return NextResponse.json(
        { error: "vegType must be veg, egg, or nonveg." },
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

    if (
      maxPriceBand !== null &&
      (!Number.isInteger(maxPriceBand) ||
        maxPriceBand < 1 ||
        maxPriceBand > 4)
    ) {
      return NextResponse.json(
        { error: "maxPriceBand must be between 1 and 4." },
        { status: 400 }
      );
    }

    if (
      maxDishPrice !== null &&
      (!Number.isFinite(maxDishPrice) || maxDishPrice < 0)
    ) {
      return NextResponse.json(
        { error: "maxDishPrice must be a non-negative number." },
        { status: 400 }
      );
    }

    if (
      maxEtaMinutes !== null &&
      (!Number.isInteger(maxEtaMinutes) ||
        maxEtaMinutes < 1 ||
        maxEtaMinutes > 600)
    ) {
      return NextResponse.json(
        { error: "maxEtaMinutes must be between 1 and 600." },
        { status: 400 }
      );
    }

    if (
      openOnlyParam !== null &&
      !["true", "false"].includes(openOnlyParam.toLowerCase())
    ) {
      return NextResponse.json(
        { error: "openOnly must be true or false." },
        { status: 400 }
      );
    }

    // 2. Fetch restaurants
    const profileCity = profile.city ? (canonicalCityName(profile.city) ?? profile.city) : null;
    const requestedCity = city || (user ? profileCity : null);
    let filteredRestaurants = await collectKeysetRows(async (cursor, pageSize) => {
      let query = supabase.from("restaurants").select("*").order("id", { ascending: true }).limit(pageSize);
      if (cursor !== null) query = query.gt("id", cursor);
      if (requestedCity) query = query.ilike("city", requestedCity);
      if (cuisine) query = query.ilike("cuisine", cuisine);
      if (search) query = query.ilike("name", `%${search}%`);
      if (minRating !== null) query = query.gte("rating", minRating);
      if (maxPriceBand !== null) query = query.lte("price_band", maxPriceBand);
      if (openOnlyParam !== null) query = query.eq("is_open", openOnlyParam.toLowerCase() === "true");
      const { data, error } = await query;
      return { rows: data ?? [], error };
    });
    filteredRestaurants = sortRestaurantResults(filteredRestaurants);

    if (filteredRestaurants.length === 0) {
      return NextResponse.json({
        restaurants: [],
        count: 0,
      });
    }

    // 3. Apply dish-level filters
    const restaurantIds = filteredRestaurants.map((restaurant) => restaurant.id);
    const matchingDishRows = restaurantIds.length ? await collectKeysetRows(async (cursor, pageSize) => {
      let dishQuery = supabase.from("dishes").select("id,restaurant_id,veg_type,jain_friendly,allergens,price,prep_minutes")
        .in("restaurant_id", restaurantIds).order("id", { ascending: true }).limit(pageSize);
      if (cursor !== null) dishQuery = dishQuery.gt("id", cursor);
      if (vegType) dishQuery = dishQuery.eq("veg_type", vegType);
      if (maxDishPrice !== null) dishQuery = dishQuery.lte("price", maxDishPrice);
      const { data, error } = await dishQuery;
      return { rows: data ?? [], error };
    }) : [];
    const matchingDishes = user ? filterDishesForProfile(matchingDishRows, profile, maxDishPrice ?? undefined) : matchingDishRows;
    const matchingRestaurantIds = new Set(matchingDishes.map((dish) => dish.restaurant_id));
    filteredRestaurants = filteredRestaurants.filter((restaurant) => matchingRestaurantIds.has(restaurant.id));
    if (filteredRestaurants.length === 0) return NextResponse.json({ restaurants: [], count: 0 });

    // 4. Apply delivery ETA filter
    if (maxEtaMinutes !== null) {
      if (!user) {
        return NextResponse.json(
          { error: "Please log in to filter by delivery ETA." },
          { status: 401 }
        );
      }

      if (
        profile.delivery_lat == null ||
        profile.delivery_lng == null
      ) {
        return NextResponse.json(
          { error: "Please save a valid delivery address in your profile." },
          { status: 400 }
        );
      }

      const apiKey = process.env.GOOGLE_MAPS_API_KEY;

      if (!apiKey) {
        throw new Error("Google Maps API key is not configured.");
      }

      // Find the fastest matching dish preparation time
      // for each candidate restaurant.
      const prepTimeByRestaurant = new Map<string, number>();

      for (const dish of matchingDishes) {
        const current = prepTimeByRestaurant.get(dish.restaurant_id);

        const prepMinutes = dish.prep_minutes ?? 0;
        if (current === undefined || prepMinutes < current) {
          prepTimeByRestaurant.set(
            dish.restaurant_id,
            prepMinutes
          );
        }
      }

      const candidateRestaurants = filteredRestaurants;

      // 5. Calculate routes using the existing Compute Routes API
      // Limit concurrency to reduce simultaneous API requests.
      const etaResults: (typeof filteredRestaurants[number] & {
        estimatedPrepMinutes: number;
        travelMinutes: number;
        estimatedEtaMinutes: number;
        distanceKm: number;
      } | null)[] = [];

      const concurrencyLimit = 5;

      for (
        let start = 0;
        start < candidateRestaurants.length;
        start += concurrencyLimit
      ) {
        const batch = candidateRestaurants.slice(
          start,
          start + concurrencyLimit
        );

        const batchResults = await Promise.all(
          batch.map(async (restaurant) => {
            const prepMinutes = prepTimeByRestaurant.get(
              restaurant.id
            );

            if (prepMinutes === undefined) return null;

            try {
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
                  `Route calculation failed for ${restaurant.id}:`,
                  routeResponse.status,
                  await routeResponse.text()
                );

                return null;
              }

              const routeData = await routeResponse.json();
              const route = routeData.routes?.[0];

              if (!route) return null;

              const travelSeconds = Number.parseInt(
                route.duration,
                10
              );

              if (
                !Number.isFinite(travelSeconds) ||
                travelSeconds < 0 ||
                !Number.isFinite(route.distanceMeters)
              ) {
                return null;
              }

              const travelMinutes = Math.ceil(travelSeconds / 60);
              const estimatedEtaMinutes = prepMinutes + travelMinutes;

              return {
                ...restaurant,
                estimatedPrepMinutes: prepMinutes,
                travelMinutes,
                estimatedEtaMinutes,
                distanceKm: Number(
                  (route.distanceMeters / 1000).toFixed(2)
                ),
              };
            } catch (routeError) {
              console.error(
                `Route request failed for ${restaurant.id}:`,
                routeError
              );

              return null;
            }
          })
        );

        etaResults.push(...batchResults);
      }

      filteredRestaurants = etaResults.filter(
        (restaurant) =>
          restaurant !== null &&
          restaurant.estimatedEtaMinutes <= maxEtaMinutes
      );
    }

    // 6. Return final results
    return NextResponse.json({
      restaurants: filteredRestaurants,
      count: filteredRestaurants.length,
    });
  } catch (error) {
    console.error("Restaurant search error:", error);

    return NextResponse.json(
      { error: "Failed to fetch restaurants." },
      { status: 500 }
    );
  }
}
