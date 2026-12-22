
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const apiKey = process.env.GOOGLE_MAPS_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        { error: "Geocoding service is not configured." },
        { status: 500 }
      );
    }

    const address = request.nextUrl.searchParams
      .get("address")
      ?.trim();

    if (!address || address.length > 300) {
      return NextResponse.json(
        { error: "A valid address is required." },
        { status: 400 }
      );
    }

    const url = new URL(
      `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(address)}`
    );

    const response = await fetch(url, {
      headers: {
        "X-Goog-Api-Key": apiKey,
      },
      cache: "no-store",
    });

    const result = await response.json();

    if (!response.ok) {
      console.error("Google Geocoding API error:", response.status);

      return NextResponse.json(
        { error: "Address geocoding failed." },
        { status: response.status }
      );
    }

    const location = result.results?.[0]?.location;

    if (!location) {
      return NextResponse.json(
        { error: "Address could not be located." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      formattedAddress: result.results[0].formattedAddress,
      latitude: location.latitude,
      longitude: location.longitude,
    });

  } catch (error) {
    console.error("Geocoding error:", error);

    return NextResponse.json(
      { error: "Unable to geocode address." },
      { status: 500 }
    );
  }
}
