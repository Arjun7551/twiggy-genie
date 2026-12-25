import { register } from "node:module";
register("./helpers/ts-resolve.mjs", import.meta.url);

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { HIGH_VALUE_CONFIRMATION_THRESHOLD, requiresHighValueConfirmation } = await import(
  "../lib/commerce/high-value-confirmation.ts"
);
const { placeOrderInput } = await import("../lib/mcp/schemas.ts");
const migration = readFileSync(
  new URL("../supabase/migrations/20260625000100_enforce_high_value_order_confirmation.sql", import.meta.url),
  "utf8",
);
const restRoute = readFileSync(new URL("../app/api/orders/place/route.ts", import.meta.url), "utf8");
const mcpTools = readFileSync(new URL("../lib/mcp/tools.ts", import.meta.url), "utf8");
const previewCard = readFileSync(new URL("../components/genie/commerce-cards.tsx", import.meta.url), "utf8");

test("high-value confirmation uses a strict ₹2,000 boundary", () => {
  assert.equal(HIGH_VALUE_CONFIRMATION_THRESHOLD, 2000);
  assert.equal(requiresHighValueConfirmation(0), false);
  assert.equal(requiresHighValueConfirmation(2000), false);
  assert.equal(requiresHighValueConfirmation(2000.01), true);
  assert.equal(requiresHighValueConfirmation(Number.NaN), false);
});

test("MCP place_order defaults acknowledgment to null and accepts only UUIDs", () => {
  assert.deepEqual(
    placeOrderInput.highValueConfirmationId.parse(undefined),
    null,
  );
  assert.equal(
    placeOrderInput.highValueConfirmationId.parse("11111111-2222-4333-8444-555555555555"),
    "11111111-2222-4333-8444-555555555555",
  );
  assert.throws(() => placeOrderInput.highValueConfirmationId.parse("true"));
});

test("database wrapper checks preview ownership and total before invoking atomic placement", () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.place_order_from_preview_confirmed\(\s*p_confirmation_id uuid,\s*p_high_value_confirmation_id uuid DEFAULT NULL/i);
  assert.match(migration, /WHERE p\.id = p_confirmation_id\s+AND p\.user_id = v_user_id/i);
  assert.match(migration, /v_total_amount > 2000\s+AND p_high_value_confirmation_id IS DISTINCT FROM p_confirmation_id/i);
  assert.match(migration, /RETURN public\.place_order_from_preview\(p_confirmation_id\)/i);
  assert.match(migration, /REVOKE ALL PRIVILEGES ON FUNCTION public\.place_order_from_preview\(uuid\) FROM PUBLIC, anon, authenticated, service_role, authenticator/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.place_order_from_preview_confirmed\(uuid, uuid\) TO authenticated/i);
});

test("REST and MCP callers pass explicit high-value confirmation to the guarded RPC", () => {
  assert.match(restRoute, /place_order_from_preview_confirmed/);
  assert.match(restRoute, /p_high_value_confirmation_id: highValueConfirmationId/);
  assert.match(mcpTools, /place_order_from_preview_confirmed/);
  assert.match(mcpTools, /p_high_value_confirmation_id: highValueConfirmationId/);
  assert.match(previewCard, /acknowledgedConfirmationId === preview\.confirmationId/);
  assert.match(previewCard, /onConfirm\(preview\.confirmationId, highValueAck \? preview\.confirmationId : null\)/);
});
