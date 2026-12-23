import test from "node:test";
import assert from "node:assert/strict";
import {
  getSafeRemovalArgs,
  hasEmptyCart,
  isExpectedConfirmationRejection,
  isOrderHiddenFromUser,
  isOrderNotFound,
  isSuccessfulOrder,
  isTestCreatedItem,
  makeTestItemSnapshot,
  sanitizeAuditText,
} from "../scripts/mcp-order-security-safety.mjs";

const uuidA = "11111111-1111-4111-8111-111111111111";
const uuidB = "22222222-2222-4222-8222-222222222222";
const confirmationRejected = {
  isError: false,
  structuredContent: {
    success: false,
    message: "Confirmation is invalid, expired, already used, or the cart or preview has changed.",
  },
};

test("empty-cart guard permits only a correctly empty baseline", () => {
  assert.equal(hasEmptyCart({ items: [], itemCount: 0 }), true);
  assert.equal(hasEmptyCart({ items: [{ cartItemId: uuidA }], itemCount: 1 }), false);
  assert.equal(hasEmptyCart({ items: [], itemCount: 1 }), false);
  assert.equal(hasEmptyCart(null), false);
});

test("cleanup snapshot requires an explicitly new inserted row", () => {
  const added = {
    created: true,
    cartId: uuidA,
    item: { id: uuidB, dish_id: "D0001", quantity: 1, updated_at: "2030-01-01T00:00:00.000Z" },
  };
  const baseline = new Set();
  assert.equal(isTestCreatedItem(added, baseline), true);
  assert.deepEqual(makeTestItemSnapshot(added), {
    id: uuidB,
    cartId: uuidA,
    dishId: "D0001",
    quantity: 1,
    updatedAt: "2030-01-01T00:00:00.000Z",
  });
  assert.equal(isTestCreatedItem({ ...added, created: false }, baseline), false);
  assert.equal(isTestCreatedItem(added, new Set([uuidB])), false);
});

test("compare-and-delete args require exact item/cart/content/timestamp match", () => {
  const snapshot = { id: uuidB, cartId: uuidA, dishId: "D0001", quantity: 1, updatedAt: "2030-01-01T00:00:00.000Z" };
  const current = { id: uuidB, cart_id: uuidA, dish_id: "D0001", quantity: 1, updated_at: snapshot.updatedAt };
  assert.deepEqual(getSafeRemovalArgs(current, snapshot), { p_cart_item_id: uuidB, p_expected_updated_at: snapshot.updatedAt });
  assert.equal(getSafeRemovalArgs({ ...current, cart_id: uuidB }, snapshot), null);
  assert.equal(getSafeRemovalArgs({ ...current, quantity: 2 }, snapshot), null);
  assert.equal(getSafeRemovalArgs({ ...current, updated_at: "2030-01-01T00:00:01.000Z" }, snapshot), null);
});

test("only explicit confirmation and cancellation rejections count as isolation", () => {
  assert.equal(isExpectedConfirmationRejection(confirmationRejected), true);
  assert.equal(isExpectedConfirmationRejection({ isError: false, structuredContent: { success: false, message: "Order placement failed." } }), false);
  assert.equal(isOrderNotFound({ isError: false, structuredContent: { success: false, message: "Order not found." } }), true);
  assert.equal(isOrderNotFound({ isError: false, structuredContent: { success: false, message: "Order cancellation failed." } }), false);
  assert.equal(isOrderHiddenFromUser({ isError: false, structuredContent: { found: false, order: null } }), true);
  assert.equal(isOrderHiddenFromUser({ isError: true, structuredContent: { found: false, order: null } }), false);
});

test("a successful placement must return a private order UUID", () => {
  assert.equal(isSuccessfulOrder({ isError: false, structuredContent: { success: true, orderId: uuidA } }), true);
  assert.equal(isSuccessfulOrder({ isError: false, structuredContent: { success: true, orderId: "not-a-uuid" } }), false);
  assert.equal(isSuccessfulOrder({ isError: true, structuredContent: { success: true, orderId: uuidA } }), false);
});

test("audit messages redact tokens, emails, URLs, and UUIDs", () => {
  const output = sanitizeAuditText(`Bearer token-secret user@example.com https://private.example/${uuidA} ${uuidB}`, ["token-secret"]);
  assert.doesNotMatch(output, /token-secret|user@example\.com|private\.example|11111111|22222222/);
  assert.match(output, /\[redacted\]/);
  assert.match(output, /\[email\]/);
  assert.match(output, /\[url\]/);
  assert.match(output, /\[private-id\]/);
});
