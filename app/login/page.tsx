"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SparklesIcon } from "@/components/genie/icons";
import { MirchiJin } from "@/components/genie/mirchi-jin";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setMessage("");

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    setLoading(false);

    if (error) {
      setMessage(error.message);
      return;
    }

    router.push("/");
    router.refresh();
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-ivory px-4 py-10">
      {/* Decorative terracotta & saffron backdrop */}
      <div
        className="pointer-events-none absolute -top-28 -left-28 h-96 w-96 rounded-full bg-saffron/20 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -bottom-28 -right-28 h-96 w-96 rounded-full bg-terracotta/20 blur-3xl"
        aria-hidden="true"
      />

      <div className="relative grid w-full max-w-4xl overflow-hidden rounded-3xl border border-forest/15 bg-surface shadow-xl md:grid-cols-[1.05fr_1fr]">
        {/* Brand showcase */}
        <div className="relative flex flex-col justify-between bg-gradient-to-br from-terracotta via-terracotta to-saffron p-8 text-surface">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-surface/20 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-surface">
              <SparklesIcon size={12} />
              Twiggy Genie
            </span>
            <h1 className="mt-5 font-display text-4xl font-bold leading-tight">
              Your food assistant is ready.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-surface/90">
              Find restaurants that fit your diet, allergens, and budget, with live menus and a clear order confirmation.
            </p>
          </div>

          <div className="mt-8 flex items-center justify-center">
            <MirchiJin
              mood="welcome"
              size="xl"
              animate
              label="Mirchi-Jin, the Twiggy Genie mascot"
            />
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleLogin} className="flex flex-col justify-center space-y-5 p-8 sm:p-10">
          <div>
            <h2 className="font-display text-2xl font-bold text-forest">
              Welcome back
            </h2>
            <p className="mt-1 text-sm text-forest/70">
              Log in to continue ordering with Mirchi-Jin.
            </p>
          </div>

          <div>
            <label
              htmlFor="login-email"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-forest/80"
            >
              Email
            </label>
            <input
              id="login-email"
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
              htmlFor="login-password"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-forest/80"
            >
              Password
            </label>
            <input
              id="login-password"
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Your password"
              className="w-full rounded-xl border border-forest/20 bg-ivory/60 px-3.5 py-3 text-sm text-forest placeholder:text-forest/45 focus:border-terracotta focus:bg-surface focus:outline-none focus:ring-2 focus:ring-saffron/40"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-saffron py-3 text-sm font-bold text-forest shadow-sm transition-transform hover:brightness-95 active:scale-[0.98] disabled:opacity-50"
          >
            {loading ? "Logging in..." : "Log in to Genie"}
          </button>

          {message && (
            <p
              role="alert"
              className="rounded-xl border border-terracotta/40 bg-terracotta/10 px-3.5 py-2 text-center text-xs font-medium text-terracotta"
            >
              {message}
            </p>
          )}

          <p className="text-center text-sm text-forest/75">
            New to Twiggy Genie?{" "}
            <Link href="/signup" className="font-bold text-terracotta hover:underline">
              Create an account
            </Link>
          </p>
        </form>
      </div>
    </main>
  );
}
