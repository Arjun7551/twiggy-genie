import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  new URL("../supabase/migrations/20260626000100_normalize_commerce_allergens_forward.sql", import.meta.url),
  "utf8",
);

test("forward migration normalizes both authoritative allergen columns on writes and backfills rows", () => {
  assert.match(migration, /CREATE TRIGGER normalize_profile_allergens_on_write\s+BEFORE INSERT OR UPDATE ON public\.profiles/i);
  assert.match(migration, /CREATE TRIGGER normalize_dish_allergens_on_write\s+BEFORE INSERT OR UPDATE ON public\.dishes/i);
  assert.match(migration, /UPDATE public\.profiles AS p[\s\S]*?SET allergens = public\.normalize_commerce_allergens\(p\.allergens\)/i);
  assert.match(migration, /UPDATE public\.dishes AS d[\s\S]*?SET allergens = public\.normalize_commerce_allergens\(d\.allergens\)/i);
  assert.match(migration, /NEW\.allergens := public\.normalize_commerce_allergens\(NEW\.allergens\)/i);
});

test("forward migration leaves commerce RPC definitions, triggers, and ACLs intact", () => {
  assert.doesNotMatch(migration, /CREATE OR REPLACE FUNCTION public\.(add_cart_item|set_cart_item_quantity|enforce_profile_constraints_on_commerce_write)\(/i);
  assert.doesNotMatch(migration, /DROP TRIGGER|ALTER FUNCTION public\.(add_cart_item|set_cart_item_quantity|enforce_profile_constraints_on_commerce_write)/i);
  assert.doesNotMatch(migration, /GRANT|REVOKE[^;]*ON FUNCTION public\.(add_cart_item|set_cart_item_quantity|enforce_profile_constraints_on_commerce_write)/i);
  assert.match(migration, /SECURITY DEFINER\s+SET search_path = pg_catalog/i);
  assert.match(migration, /REVOKE ALL PRIVILEGES ON FUNCTION public\.normalize_commerce_allergen\(text\) FROM PUBLIC, anon, authenticated, service_role, authenticator/i);
});
