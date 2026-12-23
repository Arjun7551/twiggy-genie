import nextEnv from "@next/env";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { getSafeRemovalArgs, isTestCreatedItem } from "./mcp-smoke-safety.mjs";

if (process.env.NODE_ENV === "production") {
  throw new Error("This local smoke test is disabled in production.");
}

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());
const endpoint = new URL(process.env.TWIGGY_MCP_URL || "http://127.0.0.1:3000/mcp");
if (!["localhost", "127.0.0.1", "::1"].includes(endpoint.hostname)) {
  throw new Error("This helper only sends credentials to a localhost MCP endpoint.");
}

let input = "";
for await (const chunk of process.stdin) input += chunk;
const credentials = JSON.parse(input);
if (typeof credentials.email !== "string" || typeof credentials.password !== "string") {
  throw new Error("Email and password were not supplied to the local helper.");
}
const allowOrderTest = credentials.allowOrderTest === true;
delete credentials.allowOrderTest;

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!supabaseUrl || !anonKey) throw new Error("Supabase public client configuration is missing.");

const supabase = createSupabaseClient(supabaseUrl, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const { data, error } = await supabase.auth.signInWithPassword(credentials);
credentials.password = "";
if (error || !data.session?.access_token) {
  throw new Error("Supabase sign-in failed. Check the account credentials and project configuration.");
}
let accessToken = data.session.access_token;

async function check(name, action) {
  try {
    await action();
    console.log(`${name}: passed`);
    return true;
  } catch (error) {
    console.error(`${name}: failed (${safeMessage(error)})`);
    return false;
  }
}

function safeMessage(error) {
  const message = error instanceof Error ? error.message : "request failed";
  return message
    .replaceAll(accessToken, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/https?:\/\/[^\s)]+/gi, "[url]")
    .slice(0, 240);
}

function safeToolError(result) {
  const details = result.content
    ?.filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n") || "No textual error details were returned.";
  return details
    .replaceAll(accessToken, "[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/https?:\/\/[^\s)]+/gi, "[url]");
}

let createdOrderId;
let testCartId;
let testCartItemId;
let testItemSnapshot;
let testConfirmationId;
let orderWasPlaced = false;

const client = new Client({ name: "twiggy-genie-local-smoke", version: "1.0.0" });
const transport = new StreamableHTTPClientTransport(endpoint, {
  requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
});
try {
  if (!(await check("MCP initialize", () => client.connect(transport)))) throw new Error("MCP initialization failed.");
  const listed = await client.listTools();
  const names = listed.tools.map((tool) => tool.name).sort();
  const expected = ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"].sort();
  if (JSON.stringify(names) !== JSON.stringify(expected)) {
    throw new Error(`Expected eight tools; received ${names.length}: ${names.join(", ")}`);
  }
  console.log("tools/list: passed (exactly eight expected tools)");
  const result = await client.callTool({ name: "view_cart", arguments: {} });
  if (result.isError || !result.structuredContent) throw new Error("Authenticated view_cart call failed.");
  console.log("view_cart: passed");

  const noAuth = await fetch(endpoint, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "smoke-unauth", method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } }),
  });
  if (noAuth.status !== 401) throw new Error("Unauthenticated MCP request was not rejected with HTTP 401.");
  console.log("unauthenticated request: passed (HTTP 401)");
  const invalidAuth = await fetch(endpoint, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer invalid-smoke-token" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "smoke-invalid", method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } }),
  });
  if (invalidAuth.status !== 401) throw new Error("Invalid bearer token was not rejected with HTTP 401.");
  console.log("invalid bearer: passed (HTTP 401)");

  const badInput = await client.callTool({ name: "get_menu", arguments: { restaurantId: " " } });
  if (!badInput.isError) throw new Error("get_menu accepted an invalid restaurant ID.");
  console.log("invalid tool input: passed (invalid restaurant ID rejected)");

  const search = await client.callTool({ name: "search_restaurants", arguments: { openOnly: true } });
  if (search.isError || !search.structuredContent) throw new Error("search_restaurants failed.");
  const restaurants = search.structuredContent.restaurants;
  if (!Array.isArray(restaurants) || restaurants.length === 0) throw new Error("No open restaurants were returned by the dataset.");
  console.log("search_restaurants: passed");
  console.log(`search_restaurants diagnostics: count=${restaurants.length}; restaurants=${restaurants.map((restaurant) => `${restaurant.id}(open=${restaurant.is_open})`).join(", ")}`);

  const cart = result.structuredContent;
  const existingDishIds = new Set(cart.items.map((item) => item.dishId));
  const cartRestaurantIds = new Set(cart.items.map((item) => item.dish?.restaurant_id).filter(Boolean));
  console.log(`setup: existing cart has ${cart.itemCount} item(s); selecting a different dish from the same restaurant where required`);

  let chosen;
  let menuResult;
  const menuFailures = [];
  for (const restaurant of restaurants) {
    if (cartRestaurantIds.size > 0 && !cartRestaurantIds.has(restaurant.id)) continue;
    const candidate = await client.callTool({ name: "get_menu", arguments: { restaurantId: restaurant.id } });
    if (!candidate.isError && candidate.structuredContent?.dishes?.some((dish) => !existingDishIds.has(dish.id))) {
      chosen = restaurant;
      menuResult = candidate;
      break;
    }
    const detail = candidate.content?.filter((part) => part.type === "text").map((part) => part.text).join(" ") || (candidate.isError ? "tool returned an error" : "no structured dishes returned");
    menuFailures.push(`${restaurant.id}: ${safeMessage(new Error(detail))}`);
  }
  if (!chosen || !menuResult) {
    console.error(`get_menu diagnostics: attempted=${menuFailures.length}; failures=${menuFailures.join(" | ")}`);
    throw new Error("No open restaurant with a dish was found; see sanitized get_menu diagnostics above.");
  }
  console.log("get_menu: passed");

  const dish = menuResult.structuredContent.dishes.find((menuDish) => !existingDishIds.has(menuDish.id));
  if (!dish) throw new Error("No dish outside the baseline cart was found; no cart changes were made.");
  const added = await client.callTool({ name: "add_to_cart", arguments: { dishId: dish.id, quantity: 1 } });
  if (added.isError || !added.structuredContent?.cartId) {
    console.error(`add_to_cart sanitized MCP error: ${safeToolError(added)}`);
    throw new Error("add_to_cart failed; see sanitized MCP error above.");
  }
  if (!isTestCreatedItem(added.structuredContent, new Set(cart.items.map((item) => item.cartItemId)))) {
    console.error("cleanup cart item: NOT SAFE; add_to_cart did not confirm insertion of a new row, so no item was deleted.");
    process.exitCode = 1;
    throw new Error("add_to_cart updated or ambiguously returned a row; stopping before preview.");
  }
  testCartId = added.structuredContent.cartId;
  testCartItemId = added.structuredContent.item.id;
  testItemSnapshot = {
    id: testCartItemId,
    cartId: testCartId,
    dishId: added.structuredContent.item.dish_id,
    quantity: added.structuredContent.item.quantity,
    updatedAt: added.structuredContent.item.updated_at,
  };
  console.log("add_to_cart: passed");

  const preview = await client.callTool({ name: "preview_order", arguments: {} });
  const previewData = preview.structuredContent;
  if (preview.isError || !previewData || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(previewData.confirmationId) || !Number.isFinite(Date.parse(previewData.expiresAt)) || Date.parse(previewData.expiresAt) <= Date.now()) {
    throw new Error("preview_order did not return a valid, unexpired confirmation.");
  }
  testConfirmationId = previewData.confirmationId;
  console.log("preview_order: passed (confirmation and expiry valid)");

  if (allowOrderTest) {
    const placed = await client.callTool({ name: "place_order", arguments: { confirmationId: previewData.confirmationId } });
    if (placed.isError || !placed.structuredContent?.orderId) throw new Error("place_order failed for the test preview.");
    createdOrderId = placed.structuredContent.orderId;
    orderWasPlaced = true;
    console.log("place_order: passed (created test order)");
    try {
      const tracked = await client.callTool({ name: "track_order", arguments: { orderId: createdOrderId } });
      if (tracked.isError || !tracked.structuredContent?.found) throw new Error("track_order failed for the test-created order.");
      console.log("track_order: passed (test-created order)");
    } finally {
      const cancelled = await client.callTool({ name: "cancel_order", arguments: { orderId: createdOrderId, reason: "Local MCP smoke test cleanup" } });
      if (cancelled.isError || cancelled.structuredContent?.success !== true) throw new Error("cancel_order failed for the test-created order; manual cleanup may be needed.");
      console.log("cancel_order: passed (test-created order cancelled)");
      createdOrderId = undefined;
    }
  } else {
    console.log("place_order, track_order, cancel_order: skipped (order test not explicitly enabled)");
  }
} catch (error) {
  console.error(`Smoke test failed (${safeMessage(error)})`);
  process.exitCode = 1;
} finally {
  if (testConfirmationId && !orderWasPlaced) {
    console.log("cleanup preview: deferred (unused confirmation is owner-scoped and expires automatically)");
  }
  if (testCartItemId && testCartId) {
    if (orderWasPlaced) {
      console.log("cleanup cart item: skipped (the test order checked out this cart; preserving its order history)");
    } else {
      const { data: current, error: readError } = await supabase.from("cart_items").select("id,cart_id,dish_id,quantity,updated_at").eq("id", testCartItemId).eq("cart_id", testCartId).maybeSingle();
      const removalArgs = getSafeRemovalArgs(current, testItemSnapshot);
      if (readError || !removalArgs) {
        console.error(`cleanup cart item: failed (${safeMessage(readError || new Error("test item changed or disappeared; preserving it"))})`);
        process.exitCode = 1;
      } else {
        const { data: removed, error } = await supabase.rpc("remove_cart_item", removalArgs);
        if (error || !removed) {
          console.error(`cleanup cart item: failed (${safeMessage(error || new Error("test item changed during cleanup; preserving it"))})`);
          process.exitCode = 1;
        } else {
          console.log("cleanup cart item: passed (RPC removed only the unchanged row inserted by this run)");
        }
      }
    }
  }
  accessToken = undefined;
  await client.close().catch(() => undefined);
}
