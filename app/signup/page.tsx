"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SparklesIcon } from "@/components/genie/icons";
import { MirchiJin } from "@/components/genie/mirchi-jin";
import { createClient } from "@/lib/supabase/client";

export default function SignupPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function handleSignup(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    const supabase = createClient();

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/`,
      },
    });

    setLoading(false);

    if (error) {
      setMessage(error.message);
      return;
    }

    if (data.session) {
      router.push("/profile");
      router.refresh();
    } else {
      setMessage(
        "Account created! Check your email to verify your account, then log in.",
      );
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-ivory px-4 py-10">
      <div
        className="pointer-events-none absolute -top-28 -right-28 h-96 w-96 rounded-full bg-saffron/20 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-28 -left-28 h-96 w-96 rounded-full bg-terracotta/20 blur-3xl"
        aria-hidden="true"
      />

      <div className="relative grid w-full max-w-4xl overflow-hidden rounded-3xl border border-forest/15 bg-surface shadow-xl md:grid-cols-[1.05fr_1fr]">
        <div className="relative flex flex-col justify-between bg-gradient-to-br from-saffron via-terracotta to-terracotta p-8 text-surface">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface/20 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-surface">
              <SparklesIcon size={12} />
              Twiggy Genie
            </span>
            <h1 className="mt-5 font-display text-4xl font-bold leading-tight">
              Smarter cravings start here.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-surface/90">
              Save your food preferences once. Mirchi-Jin will use them as you explore.
            </p>
          </div>

          <div className="mt-8 flex items-center justify-center">
            <MirchiJin
              mood="celebrate"
              size="xl"
              animate
              label="Mirchi-Jin celebrating your signup"
            />
          </div>
        </div>

        <form onSubmit={handleSignup} className="flex flex-col justify-center space-y-4 p-8 sm:p-10">
          <div>
            <h2 className="font-display text-2xl font-bold text-forest">
              Create your account
            </h2>
            <p className="mt-1 text-sm text-forest/70">
              Sign up to start ordering with Twiggy Genie.
            </p>
          </div>

          <div>
            <label
              htmlFor="signup-name"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-forest/80"
            >
              Full name
            </label>
            <input
              id="signup-name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your full name"
              className="w-full rounded-xl border border-forest/20 bg-ivory/60 px-3.5 py-3 text-sm text-forest placeholder:text-forest/45 focus:border-terracotta focus:bg-surface focus:outline-none focus:ring-2 focus:ring-saffron/40"
            />
          </div>

          <div>
            <label
              htmlFor="signup-email"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-forest/80"
            >
              Email
            </label>
            <input
              id="signup-email"
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-forest/20 bg-ivory/60 px-3.5 py-3 text-sm text-forest placeholder:text-forest/45 focus:border-terracotta focus:bg-surface focus:outline-none focus:ring-2 focus:ring-saffron/40"
            />
          </div>

          <div>
            <label
              htmlFor="signup-password"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-forest/80"
            >
              Password
            </label>
            <input
              id="signup-password"
              required
              type="password"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              className="w-full rounded-xl border border-forest/20 bg-ivory/60 px-3.5 py-3 text-sm text-forest placeholder:text-forest/45 focus:border-terracotta focus:bg-surface focus:outline-none focus:ring-2 focus:ring-saffron/40"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-saffron py-3 text-sm font-bold text-forest shadow-sm transition-transform hover:brightness-95 active:scale-[0.98] disabled:opacity-50"
          >
            {loading ? "Creating account..." : "Sign up"}
          </button>

          {message && (
            <p
              role="status"
              className="rounded-xl border border-forest/20 bg-sage/60 px-3.5 py-2 text-center text-xs font-medium text-forest"
            >
              {message}
            </p>
          )}

          <p className="text-center text-sm text-forest/75">
            Already have an account?{" "}
            <Link href="/login" className="font-bold text-terracotta hover:underline">
              Log in
            </Link>
          </p>
        </form>
      </div>
    </main>
  );
}
