import test from "node:test";
import assert from "node:assert/strict";
import {
  createEvalUserAndToken,
  EvalTokenConfigError,
  EvalTokenServiceError,
  EvalTokenValidationError,
  parseEvalTokenRequest,
  resolveEvalSupabaseConfig,
} from "../lib/eval/token-service.ts";
import { McpAuthenticationError } from "../lib/mcp/auth.ts";

test("parseEvalTokenRequest accepts valid payload and normalizes city/allergens", () => {
  const parsed = parseEvalTokenRequest({
    diet: "veg",
    allergens: [" Milk ", "peanuts", "milk"],
    city: "mumbai",
    budget: 500,
  });

  assert.deepEqual(parsed, {
    diet: "veg",
    allergens: ["milk", "peanuts"],
    city: "Mumbai",
    budget: 500,
  });
});

test("parseEvalTokenRequest rejects invalid diet, allergens, budget, and missing fields", () => {
  assert.throws(
    () =>
      parseEvalTokenRequest({
        diet: "vegan",
        allergens: [],
        city: "Mumbai",
        budget: 500,
      }),
    EvalTokenValidationError,
  );

  assert.throws(
    () =>
      parseEvalTokenRequest({
        diet: "veg",
        allergens: "milk",
        city: "Mumbai",
        budget: 500,
      }),
    EvalTokenValidationError,
  );

  assert.throws(
    () =>
      parseEvalTokenRequest({
        diet: "veg",
        allergens: ["kryptonite"],
        city: "Mumbai",
        budget: 500,
      }),
    EvalTokenValidationError,
  );

  assert.throws(
    () =>
      parseEvalTokenRequest({
        diet: "veg",
        allergens: [],
        city: "Mumbai",
        budget: 0,
      }),
    EvalTokenValidationError,
  );

  assert.throws(
    () =>
      parseEvalTokenRequest({
        diet: "veg",
        allergens: [],
        city: "Mumbai",
        budget: -100,
      }),
    EvalTokenValidationError,
  );

  assert.throws(
    () => parseEvalTokenRequest({ diet: "veg", allergens: [] }),
    EvalTokenValidationError,
  );
  assert.throws(() => parseEvalTokenRequest(null), EvalTokenValidationError);
});

test("resolveEvalSupabaseConfig fails closed with 503 when service-role key is missing", () => {
  assert.throws(
    () =>
      resolveEvalSupabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
      }),
    (err) => err instanceof EvalTokenConfigError && err.status === 503,
  );

  const cfg = resolveEvalSupabaseConfig({
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
  });
  assert.equal(cfg.serviceRoleKey, "service-role-key");
});

test("createEvalUserAndToken rolls back auth user if profile persistence fails", async () => {
  const deletedUsers = [];

  await assert.rejects(
    () =>
      createEvalUserAndToken({
        input: {
          diet: "jain",
          allergens: ["milk"],
          city: "Pune",
          budget: 400,
        },
        adminClient: {
          auth: {
            admin: {
              createUser: async () => ({
                data: { user: { id: "eval-user-1" } },
                error: null,
              }),
              deleteUser: async (id) => {
                deletedUsers.push(id);
                return { error: null };
              },
            },
          },
          from: () => ({
            upsert: async () => ({
              error: { message: "profile insert failed" },
            }),
          }),
        },
        anonClient: {
          auth: {
            signInWithPassword: async () => ({
              data: { session: null },
              error: null,
            }),
          },
        },
      }),
    (err) => err instanceof EvalTokenServiceError && err.status === 500,
  );

  assert.deepEqual(deletedUsers, ["eval-user-1"]);
});

test("createEvalUserAndToken handles duplicate user error safely", async () => {
  await assert.rejects(
    () =>
      createEvalUserAndToken({
        input: {
          diet: "veg",
          allergens: [],
          city: "Delhi",
          budget: 300,
        },
        adminClient: {
          auth: {
            admin: {
              createUser: async () => ({
                data: { user: null },
                error: { message: "User already exists" },
              }),
              deleteUser: async () => ({ error: null }),
            },
          },
          from: () => ({
            upsert: async () => ({ error: null }),
          }),
        },
        anonClient: {
          auth: {
            signInWithPassword: async () => ({
              data: { session: null },
              error: null,
            }),
          },
        },
      }),
    (err) => err instanceof EvalTokenServiceError && err.status === 409,
  );
});

test("createEvalUserAndToken persists profile, returns token, and satisfies MCP bearer format", async () => {
  let savedProfile = null;
  const result = await createEvalUserAndToken({
    input: {
      diet: "veg",
      allergens: ["milk", "peanuts"],
      city: "Mumbai",
      budget: 500,
    },
    adminClient: {
      auth: {
        admin: {
          createUser: async () => ({
            data: { user: { id: "eval-user-2" } },
            error: null,
          }),
          deleteUser: async () => ({ error: null }),
        },
      },
      from: (table) => {
        assert.equal(table, "profiles");
        return {
          upsert: async (values) => {
            savedProfile = values;
            return { error: null };
          },
        };
      },
    },
    anonClient: {
      auth: {
        signInWithPassword: async () => ({
          data: { session: { access_token: "mock-supabase-jwt-token" } },
          error: null,
        }),
      },
    },
  });

  assert.equal(result.token, "mock-supabase-jwt-token");
  assert.equal(savedProfile.id, "eval-user-2");
  assert.equal(savedProfile.diet, "veg");
  assert.deepEqual(savedProfile.allergens, ["milk", "peanuts"]);
  assert.equal(savedProfile.city, "Mumbai");
  assert.equal(savedProfile.budget, 500);

  // Verify Bearer header matches authenticateMcpRequest expectation
  const authHeader = `Bearer ${result.token}`;
  assert.match(authHeader, /^Bearer ([^\s]+)$/i);
  assert.equal(new McpAuthenticationError().name, "McpAuthenticationError");
});
