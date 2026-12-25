import { register } from "node:module";
register("./helpers/ts-resolve.mjs", import.meta.url);

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { normalizeAllergens } = await import("../lib/ai/constraints.ts");
const migration = readFileSync(
  new URL("../supabase/migrations/20260623000100_enforce_profile_commerce_constraints.sql", import.meta.url),
  "utf8",
);
const mcpTools = readFileSync(new URL("../lib/mcp/tools.ts", import.meta.url), "utf8");
const restRestaurantSearch = readFileSync(new URL("../app/api/restaurants/route.ts", import.meta.url), "utf8");
const restMenu = readFileSync(new URL("../app/api/restaurants/[id]/menu/route.ts", import.meta.url), "utf8");
const restCartItems = readFileSync(new URL("../app/api/cart/items/route.ts", import.meta.url), "utf8");
const orderPreview = readFileSync(new URL("../lib/commerce/order-preview.ts", import.meta.url), "utf8");

const jsTrimWhitespace = [
  " ", "\t", "\n", "\r", "\v", "\f", "\u00a0", "\u1680",
  "\u2000", "\u2001", "\u2002", "\u2003", "\u2004", "\u2005",
  "\u2006", "\u2007", "\u2008", "\u2009", "\u200a", "\u2028",
  "\u2029", "\u202f", "\u205f", "\u3000", "\ufeff",
];

function functionSql(name) {
  const start = migration.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert.notEqual(start, -1, `migration contains ${name}`);
  const end = migration.indexOf("$function$;", start);
  assert.notEqual(end, -1, `${name} has a complete function body`);
  return migration.slice(start, end + "$function$;".length);
}

test("JavaScript allergen normalization trims ECMAScript whitespace and lowercases", () => {
  const values = jsTrimWhitespace.map((space) => `${space}PeAnUt${space}`);
  assert.deepEqual(normalizeAllergens(values), values.map(() => "peanut"));
  assert.deepEqual(normalizeAllergens([" ", "\t\n\r", "unknown label"]), ["unknown label"]);
});

test("SQL allergen normalization uses the same trim set and case-insensitive semantics", () => {
  const helper = functionSql("normalize_commerce_allergen");
  const pattern = helper.match(/U&'([^']+)'/)?.[1];
  assert.ok(pattern);
  const dietPatterns = [...functionSql("profile_diet_allows_dish").matchAll(/U&'([^']+)'/g)].map((match) => match[1]);
  assert.ok(dietPatterns.includes(pattern), "allergen and diet SQL share ECMAScript trim whitespace");
  for (const escape of [
    "\\0009", "\\000A", "\\000B", "\\000C", "\\000D", "\\0020", "\\00A0",
    "\\1680", "\\2000-\\200A", "\\2028", "\\2029", "\\202F", "\\205F",
    "\\3000", "\\FEFF",
  ]) {
    assert.ok(pattern.includes(escape), `SQL trim set includes ${escape}`);
  }
  assert.match(helper, /pg_catalog\.lower\(/i);
  assert.match(helper, /COALESCE\(p_value, ''\)/i);
  assert.match(helper, /IMMUTABLE\s+PARALLEL SAFE\s+SET search_path = pg_catalog/i);
});

test("REST and MCP display filters use JavaScript normalization and commerce writes use guarded SQL", () => {
  assert.match(restRestaurantSearch, /normalizeAllergens\(profileRow\.allergens\)/);
  assert.match(restMenu, /normalizeAllergens\(data\.allergens\)/);
  assert.match(mcpTools, /normalizeAllergens\(data\.allergens\)/);
  assert.match(restCartItems, /addDishToUserCart/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.add_cart_item\(/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.set_cart_item_quantity\(/);
  assert.match(orderPreview, /create_order_preview/);
  assert.match(migration, /enforce_profile_constraints_on_commerce_write\(\)[\s\S]*?normalize_commerce_allergen\(/);
});

test("cart add/update and preview/order trigger use the shared SQL allergen normalizer", () => {
  for (const name of ["add_cart_item", "set_cart_item_quantity", "enforce_profile_constraints_on_commerce_write"]) {
    assert.match(functionSql(name), /public\.normalize_commerce_allergen\(/i, `${name} uses the shared normalization`);
  }
  assert.match(migration, /CREATE TRIGGER enforce_profile_constraints_on_preview\s+BEFORE INSERT ON public\.order_previews/i);
  assert.match(migration, /CREATE TRIGGER enforce_profile_constraints_on_order\s+BEFORE INSERT ON public\.orders/i);
  assert.match(migration, /REVOKE ALL PRIVILEGES ON FUNCTION public\.normalize_commerce_allergen\(text\) FROM PUBLIC, anon, authenticated, service_role, authenticator/i);
});
