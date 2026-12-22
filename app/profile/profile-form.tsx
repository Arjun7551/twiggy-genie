
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Profile = {
  full_name: string | null;
  diet: string;
  allergens: string[];
  delivery_address: string | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  city: string | null;
  budget: number | null;
};

export default function ProfileForm({
  profile,
  email,
}: {
  profile: Profile;
  email: string;
}) {
  const router = useRouter();

  const [fullName, setFullName] = useState(profile.full_name ?? "");
  const [diet, setDiet] = useState(profile.diet);
  const [allergens, setAllergens] = useState(
    profile.allergens?.join(", ") ?? ""
  );
  const [address, setAddress] = useState(profile.delivery_address ?? "");
  const [city, setCity] = useState(profile.city ?? "");
  const [budget, setBudget] = useState(
    profile.budget?.toString() ?? ""
  );
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    try {
      const supabase = createClient();

      const allergenList = allergens
        .split(",")
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean);

      let deliveryLat: number | null = null;
      let deliveryLng: number | null = null;

      const cleanAddress = address.trim();
      const cleanCity = city.trim();

      // Reuse existing coordinates if the address and city are unchanged.
      if (
        cleanAddress &&
        cleanAddress === (profile.delivery_address ?? "") &&
        cleanCity === (profile.city ?? "") &&
        profile.delivery_lat !== null &&
        profile.delivery_lng !== null
      ) {
        deliveryLat = profile.delivery_lat;
        deliveryLng = profile.delivery_lng;
      } else if (cleanAddress) {
        // Geocode a new or changed delivery address.
        const response = await fetch(
          `/api/geocode?address=${encodeURIComponent(
            `${cleanAddress}, ${cleanCity}, India`
          )}`
        );

        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result.error || "Could not locate your delivery address."
          );
        }

        deliveryLat = result.latitude;
        deliveryLng = result.longitude;
      }

      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError || !user) {
        throw new Error("Your session has expired. Please log in again.");
      }

      const { error } = await supabase
        .from("profiles")
        .update({
          full_name: fullName.trim(),
          diet,
          allergens: allergenList,
          delivery_address: cleanAddress || null,
          delivery_lat: deliveryLat,
          delivery_lng: deliveryLng,
          city: cleanCity,
          budget: budget === "" ? null : Number(budget),
          updated_at: new Date().toISOString(),
        })
        .eq("id", user.id);

      if (error) throw error;

      setMessage(
        cleanAddress
          ? "Profile and delivery coordinates saved successfully."
          : "Profile updated successfully."
      );

      router.refresh();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Failed to update profile."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-10">
      <div className="mx-auto max-w-2xl rounded-2xl bg-white p-8 shadow">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-gray-900">
              Your Profile
            </h1>
            <p className="mt-1 text-sm text-gray-500">{email}</p>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
          >
            Log out
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-5">
          <div>
            <label className="mb-1 block text-sm font-medium text-gray-800">
              Full name
            </label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg border border-gray-300 p-3 text-gray-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-800">
              Dietary preference
            </label>
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white p-3 text-gray-900"
            >
              <option value="veg">Vegetarian</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-vegetarian</option>
              <option value="jain">Jain</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-800">
              Allergens
            </label>
            <input
              value={allergens}
              onChange={(e) => setAllergens(e.target.value)}
              placeholder="e.g. peanut, gluten, tree_nut"
              className="w-full rounded-lg border border-gray-300 p-3 text-gray-900"
            />
            <p className="mt-1 text-xs text-gray-500">
              Separate multiple allergens with commas.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-800">
              Delivery address
            </label>
            <textarea
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              rows={3}
              placeholder="Enter your complete delivery address"
              className="w-full rounded-lg border border-gray-300 p-3 text-gray-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-800">
              City
            </label>
            <select
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white p-3 text-gray-900"
            >
              <option value="">Select city</option>
              <option value="Bengaluru">Bengaluru</option>
              <option value="Mumbai">Mumbai</option>
              <option value="Delhi">Delhi</option>
              <option value="Hyderabad">Hyderabad</option>
              <option value="Chennai">Chennai</option>
              <option value="Pune">Pune</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-800">
              Maximum order budget (₹)
            </label>
            <input
              type="number"
              min="0"
              step="1"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="e.g. 500"
              className="w-full rounded-lg border border-gray-300 p-3 text-gray-900"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-orange-500 p-3 font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
          >
            {loading ? "Saving..." : "Save profile"}
          </button>

          {message && (
            <p role="status" className="text-center text-sm text-gray-700">
              {message}
            </p>
          )}
        </form>
      </div>
    </main>
  );
}
