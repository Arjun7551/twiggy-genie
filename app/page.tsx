import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { GenieWorkspace } from "@/components/genie/genie-workspace";
import type { UserProfileSummary } from "@/components/genie/types";
import { normalizeAllergens } from "@/lib/ai/constraints";
import { isProfileComplete } from "@/lib/auth/profile-completion";
import { loadUserActiveOrders } from "@/lib/commerce/active-orders";
import { createClient } from "@/lib/supabase/server";

async function HomeContent() {
  await io();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profileRow } = await supabase
    .from("profiles")
    .select(
      "full_name,diet,allergens,city,budget,delivery_address,delivery_lat,delivery_lng",
    )
    .eq("id", user.id)
    .maybeSingle();

  if (!isProfileComplete(profileRow)) {
    redirect("/profile");
  }

  const profile: UserProfileSummary = {
    fullName: profileRow?.full_name ?? null,
    email: user.email ?? "",
    diet: profileRow?.diet ?? "veg",
    allergens: normalizeAllergens(profileRow?.allergens),
    city: profileRow?.city ?? null,
    budget:
      profileRow?.budget !== null && profileRow?.budget !== undefined
        ? Number(profileRow.budget)
        : null,
    hasAddress: Boolean(profileRow?.delivery_address?.trim()),
  };

  const initialActiveOrders = await loadUserActiveOrders(supabase, user.id);

  return (
    <GenieWorkspace
      key={user.id}
      profile={profile}
      initialActiveOrders={initialActiveOrders}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-ivory text-sm font-medium text-forest">
          Loading Twiggy Genie...
        </main>
      }
    >
      <HomeContent />
    </Suspense>
  );
}
