
import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ProfileForm from "./profile-form";

async function ProfileContent() {
  // Defer request-specific work until an actual request.
  await io();

  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  if (error || !profile) {
    return (
      <main className="min-h-screen p-8 text-center">
        <p>Could not load your profile. Please try again.</p>
      </main>
    );
  }

  return (
    <ProfileForm
      profile={profile}
      email={user.email ?? ""}
    />
  );
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center">
          Loading your profile...
        </main>
      }
    >
      <ProfileContent />
    </Suspense>
  );
}
