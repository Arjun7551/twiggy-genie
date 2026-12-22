
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { error: "Google Maps API key is missing." },
        { status: 500 }
      );
    }

    const params = request.nextUrl.searchParams;

    const originLat = Number(params.get("originLat"));
    const originLng = Number(params.get("originLng"));
    const destinationLat = Number(params.get("destinationLat"));
    const destinationLng = Number(params.get("destinationLng"));

    const coordinates = [
      originLat,
      originLng,
      destinationLat,
      destinationLng,
    ];

    if (
      coordinates.some((value) => !Number.isFinite(value)) ||
      Math.abs(originLat) > 90 ||
      Math.abs(destinationLat) > 90 ||
      Math.abs(originLng) > 180 ||
      Math.abs(destinationLng) > 180
    ) {
      return NextResponse.json(
        { error: "Valid origin and destination coordinates are required." },
        { status: 400 }
      );
    }

    const response = await fetch(
      "https://routes.googleapis.com/directions/v2:computeRoutes",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": "routes.distanceMeters,routes.duration",
        },
        body: JSON.stringify({
          origin: {
            location: {
              latLng: {
                latitude: originLat,
                longitude: originLng,
              },
            },
          },
          destination: {
            location: {
              latLng: {
                latitude: destinationLat,
                longitude: destinationLng,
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

    const result = await response.json();

    if (!response.ok) {
      console.error("Google Routes API error:", response.status, result);

      return NextResponse.json(
        { error: "Route calculation failed." },
        { status: response.status }
      );
    }

    const route = result.routes?.[0];

    if (!route) {
      return NextResponse.json(
        { error: "No driving route found." },
        { status: 404 }
      );
    }

    const travelSeconds = Number.parseInt(route.duration, 10);

    return NextResponse.json({
      distanceMeters: route.distanceMeters,
      distanceKm: Number((route.distanceMeters / 1000).toFixed(2)),
      travelSeconds,
      travelMinutes: Math.ceil(travelSeconds / 60),
    });
  } catch (error) {
    console.error("Directions API error:", error);

    return NextResponse.json(
      { error: "Unable to calculate route." },
      { status: 500 }
    );
  }
}
