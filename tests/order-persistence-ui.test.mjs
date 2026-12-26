import { register } from "node:module";
register("./helpers/ts-resolve.mjs", import.meta.url);

import test from "node:test";
import assert from "node:assert/strict";

const {
  getCartEmptyPresentation,
  getOrderTimelineState,
  isActiveOrderStatus,
  isTerminalOrderStatus,
  ORDER_TIMELINE_STAGES,
} = await import("../lib/commerce/order-ui.ts");
const { loadUserActiveOrders } = await import(
  "../lib/commerce/active-orders.ts"
);

function createMockOrdersSupabase(rowsByUser) {
  return {
    from(table) {
      assert.equal(table, "orders");
      return {
        select() {
          return {
            eq(col, userId) {
              assert.equal(col, "user_id");
              return {
                order() {
                  return {
                    limit: async () => ({
                      data: rowsByUser[userId] ?? [],
                      error: null,
                    }),
                  };
                },
              };
            },
          };
        },
      };
    },
  };
}

test("active orders are restored across reload/re-login and exclude terminal states", async () => {
  const db = createMockOrdersSupabase({
    "user-a": [
      { id: "ord-1", status: "PREPARING", total_amount: 420, eta_minutes: 25, created_at: "2026-12-26T10:00:00Z" },
      { id: "ord-2", status: "accepted", total_amount: 300, eta_minutes: 20, created_at: "2026-12-26T09:50:00Z" },
      { id: "ord-3", status: "DELIVERED", total_amount: 200, eta_minutes: 15, created_at: "2026-12-26T08:00:00Z" },
      { id: "ord-4", status: "cancelled", total_amount: 180, eta_minutes: 15, created_at: "2026-12-26T07:00:00Z" },
    ],
    "user-b": [
      { id: "ord-b1", status: "PLACED", total_amount: 550, eta_minutes: 30, created_at: "2026-12-26T10:05:00Z" },
    ],
  });

  const userAOrders = await loadUserActiveOrders(db, "user-a");
  assert.deepEqual(
    userAOrders.map((o) => o.id),
    ["ord-1", "ord-2"],
  );

  const userBOrders = await loadUserActiveOrders(db, "user-b");
  assert.deepEqual(
    userBOrders.map((o) => o.id),
    ["ord-b1"],
  );
  assert.equal(userAOrders.some((o) => o.id === "ord-b1"), false);
});

test("cart empty-state presentation hides empty-cart promo when active order exists", () => {
  assert.equal(
    getCartEmptyPresentation({
      itemCount: 0,
      hasActiveOrder: true,
      cartLoading: false,
      cartError: null,
    }),
    "active_order_only",
  );

  assert.equal(
    getCartEmptyPresentation({
      itemCount: 0,
      hasActiveOrder: false,
      cartLoading: false,
      cartError: null,
    }),
    "empty_cart",
  );

  assert.equal(
    getCartEmptyPresentation({
      itemCount: 2,
      hasActiveOrder: true,
      cartLoading: false,
      cartError: null,
    }),
    "items",
  );
});

test("all five backend statuses map to the expected timeline stages and highlight completed steps", () => {
  assert.deepEqual(
    ORDER_TIMELINE_STAGES.map((s) => s.label),
    ["Placed", "Confirmed", "Preparing", "Out", "Delivered"],
  );

  const expectations = [
    ["PLACED", 0, "Placed"],
    ["accepted", 1, "Confirmed"],
    ["PREPARING", 2, "Preparing"],
    ["out_for_delivery", 3, "Out for delivery"],
    ["DELIVERED", 4, "Delivered"],
  ];

  for (const [status, expectedIdx, expectedBadge] of expectations) {
    const state = getOrderTimelineState(status);
    assert.equal(state.activeIndex, expectedIdx);
    assert.equal(state.badgeLabel, expectedBadge);
    assert.equal(state.isCancelled, false);
    const highlighted = state.stages
      .filter((_, idx) => state.activeIndex >= 0 && idx <= state.activeIndex)
      .map((s) => s.label);
    assert.equal(highlighted.length, expectedIdx + 1);
  }

  const cancelled = getOrderTimelineState("CANCELLED");
  assert.equal(cancelled.isCancelled, true);
  assert.equal(cancelled.activeIndex, -1);
  assert.equal(cancelled.badgeLabel, "Cancelled");
  assert.equal(isActiveOrderStatus("DELIVERED"), false);
  assert.equal(isActiveOrderStatus("CANCELLED"), false);
  assert.equal(isTerminalOrderStatus("DELIVERED"), true);
  assert.equal(isTerminalOrderStatus("CANCELLED"), true);
});
