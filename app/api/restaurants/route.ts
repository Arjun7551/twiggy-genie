
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const params = request.nextUrl.searchParams;

    const city = params.get("city")?.trim();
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
    let query = supabase
      .from("restaurants")
      .select("*")
      .order("rating", { ascending: false });

    if (city) query = query.ilike("city", city);
    if (cuisine) query = query.ilike("cuisine", cuisine);
    if (search) query = query.ilike("name", `%${search}%`);

    if (minRating !== null) {
      query = query.gte("rating", minRating);
    }

    if (maxPriceBand !== null) {
      query = query.lte("price_band", maxPriceBand);
    }

    if (openOnlyParam?.toLowerCase() === "true") {
      query = query.eq("is_open", true);
    }

    const { data: restaurants, error } = await query;

    if (error) throw error;

    let filteredRestaurants = restaurants ?? [];

    if (filteredRestaurants.length === 0) {
      return NextResponse.json({
        restaurants: [],
        count: 0,
      });
    }

    // 3. Apply dish-level filters
    let matchingDishes: {
      restaurant_id: string;
      prep_minutes: number;
    }[] = [];

    if (vegType || maxDishPrice !== null || maxEtaMinutes !== null) {
      const restaurantIds = filteredRestaurants.map(
        (restaurant) => restaurant.id
      );

      let dishQuery = supabase
        .from("dishes")
        .select("restaurant_id, prep_minutes")
        .in("restaurant_id", restaurantIds);

      if (vegType) {
        dishQuery = dishQuery.eq("veg_type", vegType);
      }

      if (maxDishPrice !== null) {
        dishQuery = dishQuery.lte("price", maxDishPrice);
      }

      const { data, error: dishError } = await dishQuery;

      if (dishError) throw dishError;

      matchingDishes = data ?? [];

      const matchingRestaurantIds = new Set(
        matchingDishes.map((dish) => dish.restaurant_id)
      );

      filteredRestaurants = filteredRestaurants.filter(
        (restaurant) => matchingRestaurantIds.has(restaurant.id)
      );

      if (filteredRestaurants.length === 0) {
        return NextResponse.json({
          restaurants: [],
          count: 0,
        });
      }
    }

    // 4. Apply delivery ETA filter
    if (maxEtaMinutes !== null) {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        return NextResponse.json(
          { error: "Please log in to filter by delivery ETA." },
          { status: 401 }
        );
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("delivery_lat, delivery_lng")
        .eq("id", user.id)
        .single();

      if (profileError) throw profileError;

      if (
        profile?.delivery_lat == null ||
        profile?.delivery_lng == null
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

        if (current === undefined || dish.prep_minutes < current) {
          prepTimeByRestaurant.set(
            dish.restaurant_id,
            dish.prep_minutes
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
