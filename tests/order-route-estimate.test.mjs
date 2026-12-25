import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const orderMigration = readFileSync(
  new URL("../supabase/migrations/20260622000100_cart_order_preview_integrity.sql", import.meta.url),
  "utf8",
);
const previewService = readFileSync(new URL("../lib/commerce/order-preview.ts", import.meta.url), "utf8");
const previewRoute = readFileSync(new URL("../app/api/orders/preview/route.ts", import.meta.url), "utf8");

function functionSql(name) {
  const start = orderMigration.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert.notEqual(start, -1);
  const end = orderMigration.indexOf("$function$;", start);
  assert.notEqual(end, -1);
  return orderMigration.slice(start, end + "$function$;".length);
}

test("normal application preview obtains Google Routes estimate on the server", () => {
  assert.match(previewService, /fetch\("https:\/\/routes\.googleapis\.com\/directions\/v2:computeRoutes"/);
  assert.match(previewService, /p_distance_km: estimate\.distanceKm/);
  assert.match(previewService, /p_travel_minutes: estimate\.travelMinutes/);
  assert.match(previewRoute, /createUserOrderPreview\(supabase, user\.id\)/);
});

test("fabricated RPC route values are bounded and affect route fields only, not price or eligibility", () => {
  const preview = functionSql("create_order_preview");
  assert.match(preview, /v_travel_minutes integer := COALESCE\(p_travel_minutes, 0\)/);
  assert.match(preview, /v_distance_km numeric := COALESCE\(p_distance_km, 0\)/);
  assert.match(preview, /v_travel_minutes > 1440/);
  assert.match(preview, /v_distance_km > 5000/);
  assert.match(preview, /v_subtotal \+ v_delivery_fee, v_profile\.delivery_address/);
  assert.match(preview, /v_distance_km, v_prep_minutes, v_travel_minutes, v_prep_minutes \+ v_travel_minutes/);
  assert.doesNotMatch(preview, /v_distance_km[^;\n]*(?:price|subtotal|delivery_fee)|v_travel_minutes[^;\n]*(?:price|subtotal|delivery_fee)/i);

  const placement = functionSql("place_order_from_preview");
  assert.match(placement, /v_preview\.total_amount IS DISTINCT FROM v_subtotal/);
  assert.match(placement, /v_preview\.eta_minutes/);
  assert.match(placement, /v_subtotal, 0, v_subtotal/);
});
