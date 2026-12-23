import test from "node:test";
import assert from "node:assert/strict";
import { mapOrderPreviewRpcResult } from "../lib/commerce/preview-contract.ts";

test("preview RPC result preserves the REST and MCP response fields", () => {
  const result = {
    message: "Order preview generated successfully.",
    confirmationId: "11111111-1111-4111-8111-111111111111",
    expiresAt: "2030-01-01T00:10:00.000Z",
    restaurant: "Cafe",
    items: [{ dishId: "D0001", dishName: "Dish", quantity: 2, unitPrice: 5, itemTotal: 10, prepMinutes: 8 }],
    subtotal: 10,
    deliveryFee: 0,
    totalAmount: 10,
    deliveryAddress: "Example address",
    city: "Example city",
    distanceKm: 2,
    prepMinutes: 8,
    travelMinutes: 5,
    etaMinutes: 13,
  };
  assert.deepEqual(mapOrderPreviewRpcResult(result), result);
});

test("preview RPC result rejects a missing confirmation or item snapshot", () => {
  assert.throws(() => mapOrderPreviewRpcResult({ items: [] }), /incomplete result/);
  assert.throws(() => mapOrderPreviewRpcResult(null), /invalid result/);
});
