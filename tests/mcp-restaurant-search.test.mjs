import test from "node:test";
import assert from "node:assert/strict";
import { collectKeysetRows, sortRestaurantResults } from "../lib/mcp/restaurant-search.ts";

test("restaurant keyset pagination returns all filtered matches beyond 100 rows", async () => {
  const source = Array.from({ length: 150 }, (_, index) => ({
    id: `R${String(index + 1).padStart(4, "0")}`,
    name: `Restaurant ${index + 1}`,
    city: index % 11 === 0 ? "Pune" : "Delhi",
    cuisine: index % 7 === 0 ? "South Indian" : "North Indian",
    rating: index % 5 === 0 ? null : (index % 5) + 1,
    price_band: (index % 4) + 1,
    is_open: index % 9 !== 0,
  }));
  const filters = { city: "Delhi", cuisine: "North Indian", minRating: 2, maxPriceBand: 4, openOnly: true };
  const expected = source.filter((row) => row.city === filters.city && row.cuisine === filters.cuisine && row.rating !== null && row.rating >= filters.minRating && row.price_band <= filters.maxPriceBand && row.is_open);
  const seen = [];

  const rows = await collectKeysetRows(async (cursor, pageSize) => {
    seen.push({ cursor, filters });
    const filteredPageSource = source
      .filter((row) => row.city === filters.city && row.cuisine === filters.cuisine && row.rating !== null && row.rating >= filters.minRating && row.price_band <= filters.maxPriceBand && row.is_open)
      .filter((row) => cursor === null || row.id > cursor)
      .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    return { rows: filteredPageSource.slice(0, pageSize), error: null };
  }, 25);

  assert.equal(rows.length, expected.length);
  assert.deepEqual(rows.map((row) => row.id), expected.map((row) => row.id).sort());
  assert.equal(new Set(rows.map((row) => row.id)).size, expected.length);
  assert.ok(seen.length > 1);
  assert.ok(seen.every((request) => request.filters === filters));
  assert.deepEqual(sortRestaurantResults(rows).map((row) => row.id), [...rows]
    .sort((a, b) => b.rating - a.rating || (a.id < b.id ? -1 : 1))
    .map((row) => row.id));
});

test("restaurant pagination rejects fetch errors and duplicate/non-advancing pages", async () => {
  await assert.rejects(() => collectKeysetRows(async () => ({ rows: [], error: new Error("failed") })), /pagination failed/);
  await assert.rejects(() => collectKeysetRows(async () => ({ rows: [{ id: "R1" }, { id: "R1" }], error: null }), 2), /did not advance consistently/);
});

test("restaurant result sorting is stable for tied and null ratings", () => {
  const rows = [
    { id: "R003", rating: 4 },
    { id: "R002", rating: null },
    { id: "R001", rating: 4 },
  ];
  assert.deepEqual(sortRestaurantResults(rows).map((row) => row.id), ["R002", "R001", "R003"]);
});
