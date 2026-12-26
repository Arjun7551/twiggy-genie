import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

export const ALLOWED_EVAL_DIETS = [
  "veg",
  "jain",
  "eggetarian",
  "nonveg",
] as const;

export const ALLOWED_EVAL_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export const SUPPORTED_EVAL_ALLERGENS = new Set([
  "peanut",
  "peanuts",
  "milk",
  "dairy",
  "gluten",
  "shellfish",
  "tree_nut",
  "tree_nuts",
  "soy",
  "egg",
  "eggs",
  "sesame",
  "fish",
  "wheat",
  "mustard",
]);

const CITY_BY_LOWER = new Map(
  ALLOWED_EVAL_CITIES.map((city) => [city.toLowerCase(), city]),
);

const EvalTokenRequestSchema = z
  .object({
    diet: z.enum(ALLOWED_EVAL_DIETS),
    allergens: z.array(z.string().trim().min(1).max(40)).max(20),
    city: z.string().trim().min(1).max(60),
    budget: z.number().finite().positive().max(100_000),
  })
  .strict();

export type EvalTokenInput = {
  diet: (typeof ALLOWED_EVAL_DIETS)[number];
  allergens: string[];
  city: (typeof ALLOWED_EVAL_CITIES)[number];
  budget: number;
};

export class EvalTokenValidationError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = "EvalTokenValidationError";
  }
}

export class EvalTokenConfigError extends Error {
  readonly status = 503;

  constructor(message: string) {
    super(message);
    this.name = "EvalTokenConfigError";
  }
}

export class EvalTokenServiceError extends Error {
  readonly status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = "EvalTokenServiceError";
    this.status = status;
  }
}

export function parseEvalTokenRequest(body: unknown): EvalTokenInput {
  const parsed = EvalTokenRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new EvalTokenValidationError(
      issue?.message || "Invalid evaluation token request payload.",
    );
  }

  const canonicalCity = CITY_BY_LOWER.get(parsed.data.city.toLowerCase());
  if (!canonicalCity) {
    throw new EvalTokenValidationError(
      `Unsupported city. Allowed cities: ${ALLOWED_EVAL_CITIES.join(", ")}.`,
    );
  }

  const normalizedAllergens: string[] = [];
  const seen = new Set<string>();
  for (const raw of parsed.data.allergens) {
    const normalized = raw.trim().toLowerCase();
    if (!SUPPORTED_EVAL_ALLERGENS.has(normalized)) {
      throw new EvalTokenValidationError(
        `Unsupported allergen "${raw}".`,
      );
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      normalizedAllergens.push(normalized);
    }
  }

  return {
    diet: parsed.data.diet,
    allergens: normalizedAllergens,
    city: canonicalCity,
    budget: parsed.data.budget,
  };
}

export function resolveEvalSupabaseConfig(
  env: Record<string, string | undefined> = process.env,
): { url: string; anonKey: string; serviceRoleKey: string } {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceRoleKey =
    env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    env.SUPABASE_SECRET_KEY?.trim();

  if (!url || !anonKey) {
    throw new EvalTokenConfigError(
      "Supabase URL or anon key is not configured on the server.",
    );
  }

  if (!serviceRoleKey) {
    throw new EvalTokenConfigError(
      "Evaluation token service is not configured. Set SUPABASE_SERVICE_ROLE_KEY on the server.",
    );
  }

  return { url, anonKey, serviceRoleKey };
}

export type EvalAdminClientLike = {
  auth: {
    admin: {
      createUser(params: {
        email: string;
        password: string;
        email_confirm: boolean;
        user_metadata?: Record<string, unknown>;
      }): Promise<{ data: { user: { id: string } | null }; error: { message?: string } | null }>;
      deleteUser(userId: string): Promise<{ error: unknown }>;
    };
  };
  from(table: string): {
    upsert(
      values: Record<string, unknown>,
      options?: { onConflict?: string },
    ): Promise<{ error: { message?: string } | null }>;
  };
};

export type EvalAnonClientLike = {
  auth: {
    signInWithPassword(params: {
      email: string;
      password: string;
    }): Promise<{
      data: { session: { access_token?: string } | null };
      error: { message?: string } | null;
    }>;
  };
};

export async function createEvalUserAndToken(params: {
  input: EvalTokenInput;
  adminClient: EvalAdminClientLike;
  anonClient: EvalAnonClientLike;
}): Promise<{ token: string }> {
  const { input, adminClient, anonClient } = params;
  const email = `eval-${crypto.randomUUID()}@eval.twiggygenie.local`;
  const password = crypto.randomBytes(24).toString("base64url");

  const { data: created, error: createError } =
    await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: "Eval User" },
    });

  if (createError || !created.user?.id) {
    const isDuplicate = /already|exists|duplicate/i.test(
      createError?.message ?? "",
    );
    throw new EvalTokenServiceError(
      isDuplicate
        ? "Evaluation user already exists. Please retry."
        : "Could not create evaluation user.",
      isDuplicate ? 409 : 500,
    );
  }

  const userId = created.user.id;

  try {
    const { error: profileError } = await adminClient.from("profiles").upsert(
      {
        id: userId,
        full_name: "Eval User",
        diet: input.diet,
        allergens: input.allergens,
        city: input.city,
        budget: input.budget,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );

    if (profileError) {
      throw new EvalTokenServiceError(
        "Could not persist evaluation user profile.",
        500,
      );
    }

    const { data: signedIn, error: signInError } =
      await anonClient.auth.signInWithPassword({ email, password });

    const token = signedIn.session?.access_token?.trim();
    if (signInError || !token) {
      throw new EvalTokenServiceError(
        "Could not issue evaluation access token.",
        500,
      );
    }

    return { token };
  } catch (error) {
    await adminClient.auth.admin.deleteUser(userId).catch(() => undefined);
    throw error;
  }
}

export function createEvalSupabaseClients(
  env: Record<string, string | undefined> = process.env,
): { adminClient: EvalAdminClientLike; anonClient: EvalAnonClientLike } {
  const { url, anonKey, serviceRoleKey } = resolveEvalSupabaseConfig(env);

  const adminClient = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  }) as unknown as EvalAdminClientLike;

  const anonClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  }) as unknown as EvalAnonClientLike;

  return { adminClient, anonClient };
}
