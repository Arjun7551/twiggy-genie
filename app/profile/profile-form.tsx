"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FlameIcon, LeafIcon, MapPinIcon, UserIcon, WalletIcon } from "@/components/genie/icons";
import { MirchiJin } from "@/components/genie/mirchi-jin";
import { isProfileComplete } from "@/lib/auth/profile-completion";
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

const DIET_OPTIONS = [
  { value: "veg", label: "Vegetarian" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-veg" },
  { value: "jain", label: "Jain" },
];

const COMMON_ALLERGENS = ["peanut", "dairy", "gluten", "shellfish", "tree_nut", "soy"];

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export default function ProfileForm({
  profile,
  email,
  isComplete,
}: {
  profile: Profile;
  email: string;
  isComplete: boolean;
}) {
  const router = useRouter();

  const [fullName, setFullName] = useState(profile.full_name ?? "");
  const [diet, setDiet] = useState(profile.diet || "veg");
  const [allergens, setAllergens] = useState(profile.allergens?.join(", ") ?? "");
  const [address, setAddress] = useState(profile.delivery_address ?? "");
  const [city, setCity] = useState(profile.city ?? "");
  const [budget, setBudget] = useState(profile.budget?.toString() ?? "");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  const selectedAllergenSet = new Set(
    allergens
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );

  function toggleAllergen(item: string) {
    const next = new Set(selectedAllergenSet);
    if (next.has(item)) {
      next.delete(item);
    } else {
      next.add(item);
    }
    setAllergens([...next].join(", "));
  }

  async function handleSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setMessage("");
    setIsError(false);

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
      const cleanName = fullName.trim();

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
        const response = await fetch(
          `/api/geocode?address=${encodeURIComponent(
            `${cleanAddress}, ${cleanCity}, India`,
          )}`,
        );
        const result = await response.json();
        if (!response.ok) {
          throw new Error(
            result.error || "Could not locate your delivery address.",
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
          full_name: cleanName,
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

      const completedNow = isProfileComplete({
        full_name: cleanName,
        city: cleanCity,
        delivery_address: cleanAddress,
        delivery_lat: deliveryLat,
        delivery_lng: deliveryLng,
      });

      if (completedNow) {
        router.push("/");
        router.refresh();
        return;
      }

      setMessage("Profile updated. Add your delivery address and city to unlock Genie.");
      router.refresh();
    } catch (error) {
      setIsError(true);
      setMessage(
        error instanceof Error ? error.message : "Failed to update profile.",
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
    <main className="min-h-screen bg-ivory px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-2xl overflow-hidden rounded-3xl border border-forest/15 bg-surface shadow-lg">
        {/* Header banner */}
          <div className="relative flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-terracotta to-saffron px-6 py-5 text-surface sm:px-8">
          <div className="flex items-center gap-3">
            <MirchiJin mood="welcome" size="lg" animate className="hidden shrink-0 drop-shadow-[0_10px_14px_rgba(23,60,53,0.25)] sm:block" />
            <MirchiJin mood="welcome" size="md" animate className="shrink-0 drop-shadow-md sm:hidden" />
            <div>
              <h1 className="font-display text-2xl font-bold">
                {isComplete ? "Your Food Profile" : "Complete Your Profile"}
              </h1>
              <p className="text-xs text-surface/90">{email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isComplete && (
              <Link
                href="/"
                className="rounded-full bg-surface px-3.5 py-1.5 text-xs font-bold text-forest shadow-sm hover:bg-ivory"
              >
                Back to Genie
              </Link>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-full bg-surface/20 px-3.5 py-1.5 text-xs font-semibold text-surface hover:bg-surface/30"
            >
              Log out
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-6 p-6 sm:p-8">
          {!isComplete && (
            <div className="rounded-2xl border border-saffron/60 bg-saffron/15 px-4 py-3 text-xs text-forest">
              Save your name, city, and delivery address so Mirchi-Jin can calculate delivery ETAs and previews.
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-name"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-forest/80"
              >
              <UserIcon size={14} className="text-terracotta" />
                Full name
              </label>
              <input
                id="profile-name"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-xl border border-forest/20 bg-ivory/60 px-3.5 py-2.5 text-sm text-forest focus:border-terracotta focus:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40"
              />
            </div>

            <div>
              <label
                htmlFor="profile-city"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-forest/80"
              >
              <MapPinIcon size={14} className="text-terracotta" />
                City
              </label>
              <select
                id="profile-city"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-forest/20 bg-ivory/60 px-3.5 py-2.5 text-sm text-forest focus:border-terracotta focus:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40"
              >
                <option value="">Select city</option>
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-forest/80">
              <span className="flex items-center gap-1.5"><LeafIcon size={14} className="text-terracotta" /> Dietary preference</span>
            </span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {DIET_OPTIONS.map((option) => {
                const active = diet === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setDiet(option.value)}
                    aria-pressed={active}
                    className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all ${
                      active
                        ? "border-forest bg-sage text-forest shadow-sm"
                        : "border-forest/15 bg-ivory/50 text-forest/75 hover:border-saffron"
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-allergens"
              className="mb-2 block text-xs font-semibold uppercase tracking-wide text-forest/80"
            >
              <span className="flex items-center gap-1.5"><FlameIcon size={14} className="text-terracotta" /> Allergens to avoid</span>
            </label>
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {COMMON_ALLERGENS.map((item) => {
                const active = selectedAllergenSet.has(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleAllergen(item)}
                    aria-pressed={active}
                    className={`rounded-full border px-3 py-1 text-xs font-medium capitalize transition-colors ${
                      active
                        ? "border-terracotta bg-terracotta/15 text-terracotta"
                        : "border-forest/15 bg-ivory text-forest/75 hover:border-terracotta/50"
                    }`}
                  >
                    {item.replace("_", " ")}
                  </button>
                );
              })}
            </div>
            <input
              id="profile-allergens"
              value={allergens}
              onChange={(e) => setAllergens(e.target.value)}
              placeholder="e.g. peanut, gluten, tree_nut"
              className="w-full rounded-xl border border-forest/20 bg-ivory/60 px-3.5 py-2.5 text-sm text-forest focus:border-terracotta focus:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40"
            />
          </div>

          <div>
            <label
              htmlFor="profile-address"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-forest/80"
            >
              <MapPinIcon size={14} className="text-terracotta" />
              <span>Delivery address</span>
            </label>
            <textarea
              id="profile-address"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              rows={2}
              placeholder="Enter your complete delivery address"
              className="w-full rounded-xl border border-forest/20 bg-ivory/60 px-3.5 py-2.5 text-sm text-forest focus:border-terracotta focus:bg-surface focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="profile-budget"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-forest/80"
            >
              <WalletIcon size={14} className="text-terracotta" />
              Maximum order budget (₹)
            </label>
            <input
              id="profile-budget"
              type="number"
              min="0"
              step="1"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="Optional, e.g. 500"
              className="w-full rounded-xl border border-forest/20 bg-ivory/60 px-3.5 py-2.5 font-mono text-sm text-forest focus:border-terracotta focus:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-terracotta/40"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-saffron py-3 text-sm font-bold text-forest shadow-sm transition-transform hover:brightness-95 active:scale-[0.98] disabled:opacity-50"
          >
            {loading ? "Saving & locating address..." : "Save & Open Twiggy Genie"}
          </button>

          {message && (
            <p
              role="status"
              className={`rounded-xl border px-3.5 py-2 text-center text-xs font-medium ${
                isError
                  ? "border-terracotta/40 bg-terracotta/10 text-terracotta"
                  : "border-forest/20 bg-sage/60 text-forest"
              }`}
            >
              {message}
            </p>
          )}
        </form>
      </div>
    </main>
  );
}
