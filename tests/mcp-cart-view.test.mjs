import { register } from "node:module";
register("./helpers/ts-resolve.mjs", import.meta.url);

import test from "node:test";
import assert from "node:assert/strict";
import { getSafeRemovalArgs, isTestCreatedItem, isUnmodifiedTestItem } from "../scripts/mcp-smoke-safety.mjs";

const { buildCartView, collectCartRows } = await import("../lib/mcp/cart-view.ts");
const { buildCartResponse } = await import("../lib/commerce/cart-read.ts");
const { collectCartRows: collectApiCartRows } = await import("../lib/commerce/cart-pagination.ts");

test("cart pagination and aggregation include all rows beyond the first 100", async () => {
  const rows = Array.from({ length: 137 }, (_, i) => ({
    id: `item-${String(i).padStart(3, "0")}`,
    dish_id: `dish-${i}`,
    quantity: (i % 3) + 1,
    dishes: { id: `dish-${i}`, name: `Dish ${i}`, price: 10, restaurant_id: "R001", veg_type: "veg", rating: 4 },
  }));
  const requestedCursors = [];
  const allRows = await collectCartRows(async (cursor, pageSize) => {
    requestedCursors.push(cursor);
    const start = cursor === null ? 0 : Number(cursor.slice("item-".length)) + 1;
    const page = rows.slice(start, start + pageSize);
    return { rows: page, error: null };
  }, 100);
  const result = buildCartView("cart-a", allRows);
  assert.deepEqual(requestedCursors, [null, "item-099"]);
  assert.equal(result.items.length, 137);
  assert.equal(result.itemCount, rows.reduce((sum, row) => sum + row.quantity, 0));
  assert.equal(result.subtotal, rows.reduce((sum, row) => sum + row.quantity * 10, 0));
});

test("REST cart pagination and totals include rows beyond Supabase's first page", async () => {
  const rows = Array.from({ length: 137 }, (_, index) => ({
    id: `item-${String(index).padStart(3, "0")}`,
    dish_id: `D${String(index).padStart(4, "0")}`,
    quantity: 1 + (index % 2),
  }));
  const cursors = [];
  const allItems = await collectApiCartRows(async (cursor, pageSize) => {
    cursors.push(cursor);
    const start = cursor === null ? 0 : rows.findIndex((row) => row.id === cursor) + 1;
    return { rows: rows.slice(start, start + pageSize), error: null };
  });
  const dishes = new Map(rows.map((row) => [row.dish_id, {
    id: row.dish_id,
    name: `Dish ${row.dish_id}`,
    restaurant_id: "R001",
    price: 10,
    veg_type: "veg",
    rating: 4,
  }]));
  const result = buildCartResponse("cart-1", allItems, dishes);
  assert.deepEqual(cursors, [null, "item-099"]);
  assert.equal(result.items.length, 137);
  assert.equal(result.itemCount, rows.reduce((sum, row) => sum + row.quantity, 0));
  assert.equal(result.subtotal, rows.reduce((sum, row) => sum + row.quantity * 10, 0));
});

test("REST cart response rejects a missing dish instead of returning partial totals", () => {
  assert.throws(
    () => buildCartResponse("cart-1", [{ id: "item-1", dish_id: "D0001", quantity: 1 }], new Map()),
    /invalid or unavailable/,
  );
});

test("cart aggregation rejects a missing dish rather than returning partial totals", () => {
  assert.throws(() => buildCartView("cart-a", [{ id: "item-1", dish_id: "dish-1", quantity: 1, dishes: null }]), /invalid or unavailable/);
});

test("cleanup is denied when add_to_cart updated an existing row", () => {
  const baseline = new Set(["existing-item"]);
  assert.equal(isTestCreatedItem({ created: false, cartId: "cart-a", item: { id: "existing-item", updated_at: "t1" } }, baseline), false);
});

test("cleanup is denied when the row changed after the test insert", () => {
  const testItem = { id: "test-item", cartId: "cart-a", dishId: "dish-a", quantity: 1, updatedAt: "t1" };
  assert.equal(isTestCreatedItem({ created: true, cartId: "cart-a", item: { id: "test-item", updated_at: "t1" } }, new Set()), true);
  assert.equal(isUnmodifiedTestItem({ id: "test-item", cart_id: "cart-a", dish_id: "dish-a", quantity: 2, updated_at: "t2" }, testItem), false);
  assert.equal(getSafeRemovalArgs({ id: "test-item", cart_id: "cart-a", dish_id: "dish-a", quantity: 2, updated_at: "t2" }, testItem), null);
});

test("safe cleanup passes exact item identity and expected timestamp to the RPC", () => {
  const testItem = { id: "test-item", cartId: "cart-a", dishId: "dish-a", quantity: 1, updatedAt: "t1" };
  assert.deepEqual(getSafeRemovalArgs({ id: "test-item", cart_id: "cart-a", dish_id: "dish-a", quantity: 1, updated_at: "t1" }, testItem), {
    p_cart_item_id: "test-item",
    p_expected_updated_at: "t1",
  });
});
