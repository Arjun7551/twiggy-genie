import { register } from "node:module";
register("./helpers/ts-resolve.mjs", import.meta.url);

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { isDishCompatibleWithDiet, validateAddToCartConstraints } = await import("../lib/ai/constraints.ts");
const migration = readFileSync(
  new URL("../supabase/migrations/20260623000100_enforce_profile_commerce_constraints.sql", import.meta.url),
  "utf8",
);

function functionSql(name) {
  const start = migration.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert.notEqual(start, -1, `migration contains ${name}`);
  const end = migration.indexOf("$function$;", start);
  assert.notEqual(end, -1, `${name} has a complete function body`);
  return migration.slice(start, end + "$function$;".length);
}

test("diet behavior defaults blank values to vegetarian and supports each known diet", () => {
  const dish = (veg_type, jain_friendly = false) => ({ veg_type, jain_friendly });
  const whitespaceOnly = [
    "\t",
    "\n",
    "\r\n",
    "\v",
    "\f",
    "\u00a0",
    "\u1680",
    "\u2000",
    "\u200a",
    "\u2028",
    "\u2029",
    "\u202f",
    "\u205f",
    "\u3000",
    "\ufeff",
  ];

  for (const diet of [undefined, null, "", "   ", ...whitespaceOnly]) {
    assert.equal(isDishCompatibleWithDiet(dish("veg"), diet), true);
    assert.equal(isDishCompatibleWithDiet(dish("egg"), diet), false);
  }

  assert.equal(isDishCompatibleWithDiet(dish("veg"), "veg"), true);
  assert.equal(isDishCompatibleWithDiet(dish("egg"), "veg"), false);
  assert.equal(isDishCompatibleWithDiet(dish("nonveg"), "veg"), false);

  assert.equal(isDishCompatibleWithDiet(dish("veg"), "eggetarian"), true);
  assert.equal(isDishCompatibleWithDiet(dish("egg"), "eggetarian"), true);
  assert.equal(isDishCompatibleWithDiet(dish("nonveg"), "eggetarian"), false);

  assert.equal(isDishCompatibleWithDiet(dish("veg", true), "jain"), true);
  assert.equal(isDishCompatibleWithDiet(dish("veg", false), "jain"), false);
  assert.equal(isDishCompatibleWithDiet(dish("egg", true), "jain"), false);

  for (const classification of ["veg", "egg", "nonveg"]) {
    assert.equal(isDishCompatibleWithDiet(dish(classification), "nonveg"), true);
  }
});

test("unknown diets and null or unknown dish classifications fail closed", () => {
  for (const diet of ["unknown", "", null]) {
    assert.equal(isDishCompatibleWithDiet({ veg_type: "mystery", jain_friendly: null }, diet), false);
  }
  for (const classification of [null, "", "\t\n", "\u00a0", "\ufeff", "mystery"]) {
    for (const diet of ["veg", "eggetarian", "jain", "nonveg"]) {
      assert.equal(isDishCompatibleWithDiet({ veg_type: classification, jain_friendly: true }, diet), false);
    }
  }
  assert.equal(isDishCompatibleWithDiet({ veg_type: "non-veg", jain_friendly: false }, "non-veg"), true);
  assert.equal(isDishCompatibleWithDiet({ veg_type: " n-o-n-v-e-g ", jain_friendly: false }, " n-o-n-v-e-g "), true);
});

test("cart mutation and preview/order checks share the same SQL diet predicate", () => {
  const helper = functionSql("profile_diet_allows_dish");
  assert.match(helper, /COALESCE\([\s\S]*?NULLIF[\s\S]*?'veg'/i);
  assert.match(helper, /normalized\.diet IN \('veg', 'eggetarian', 'jain', 'nonveg'\)/i);
  assert.match(helper, /normalized\.veg_type IN \('veg', 'egg', 'nonveg'\)/i);
  assert.match(helper, /WHEN 'jain' THEN normalized\.veg_type = 'veg' AND COALESCE\(p_jain_friendly, false\)/i);
  const trimPatterns = [...helper.matchAll(/U&'([^']+)'/g)].map((match) => match[1]);
  assert.equal(trimPatterns.length, 2);
  assert.equal(trimPatterns[0], trimPatterns[1], "diet and dish type use the same ECMAScript trim whitespace set");
  for (const escape of ["\\0009", "\\000A", "\\000B", "\\000C", "\\000D", "\\00A0", "\\1680", "\\2000-\\200A", "\\2028", "\\2029", "\\202F", "\\205F", "\\3000", "\\FEFF"]) {
    assert.ok(trimPatterns[0].includes(escape), `SQL trim set includes ${escape}`);
  }
  assert.match(helper, /replace\(pg_catalog\.lower\(diet_text\), '-', ''\)/i);
  assert.match(helper, /replace\(pg_catalog\.lower\(veg_type_text\), '-', ''\)/i);

  for (const name of ["add_cart_item", "set_cart_item_quantity", "enforce_profile_constraints_on_commerce_write"]) {
    assert.match(functionSql(name), /public\.profile_diet_allows_dish\(/i, `${name} calls shared diet validation`);
  }
});

test("cart mutation functions require the authenticated user's profile", () => {
  for (const name of ["add_cart_item", "set_cart_item_quantity"]) {
    const body = functionSql(name);
    assert.match(body, /WHERE p\.id = v_user_id\s+FOR SHARE;\s+IF NOT FOUND THEN\s+RAISE EXCEPTION 'Profile not found\.'/i);
  }
  assert.match(functionSql("enforce_profile_constraints_on_commerce_write"), /IF NOT FOUND THEN\s+RAISE EXCEPTION 'Profile not found\.'/i);
});

test("preview and order checks apply diet, allergens, and budget to all current cart rows", () => {
  const trigger = functionSql("enforce_profile_constraints_on_commerce_write");
  assert.match(trigger, /FROM public\.cart_items AS ci\s+JOIN public\.dishes AS d ON d\.id = ci\.dish_id\s+WHERE ci\.cart_id = v_cart_id\s+AND NOT public\.profile_diet_allows_dish/i);
  assert.match(trigger, /FROM public\.cart_items AS ci[\s\S]*?unnest\(COALESCE\(d\.allergens/i);
  assert.match(trigger, /v_profile\.budget IS NOT NULL AND v_subtotal > v_profile\.budget/i);
  assert.match(migration, /CREATE TRIGGER enforce_profile_constraints_on_preview\s+BEFORE INSERT ON public\.order_previews/i);
  assert.match(migration, /CREATE TRIGGER enforce_profile_constraints_on_order\s+BEFORE INSERT ON public\.orders/i);

  const allergenResult = validateAddToCartConstraints({
    dish: { id: "D-1", name: "Peanut dish", price: 100, veg_type: "veg", allergens: ["peanut"] },
    quantity: 1,
    currentCartSubtotal: 0,
    profile: { diet: "veg", allergens: ["peanut"], budget: 500 },
  });
  assert.equal(allergenResult.allowed, false);

  const budgetResult = validateAddToCartConstraints({
    dish: { id: "D-2", name: "Veg dish", price: 250, veg_type: "veg", allergens: [] },
    quantity: 1,
    currentCartSubtotal: 300,
    profile: { diet: "veg", allergens: [], budget: 500 },
  });
  assert.equal(budgetResult.allowed, false);
});
