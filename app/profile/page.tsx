import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { isProfileComplete } from "@/lib/auth/profile-completion";
import { createClient } from "@/lib/supabase/server";
import ProfileForm from "./profile-form";

async function ProfileContent() {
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
      <main className="flex min-h-screen items-center justify-center bg-ivory p-8 text-center text-forest">
        <p>Could not load your profile. Please try again.</p>
      </main>
    );
  }

  return (
    <ProfileForm
      profile={profile}
      email={user.email ?? ""}
      isComplete={isProfileComplete(profile)}
    />
  );
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-ivory text-sm font-medium text-forest">
          Loading your profile...
        </main>
      }
    >
      <ProfileContent />
    </Suspense>
  );
}
