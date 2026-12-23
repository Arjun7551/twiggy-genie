import nextEnv from "@next/env";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { getSafeRemovalArgs, isTestCreatedItem } from "./mcp-smoke-safety.mjs";

if (process.env.NODE_ENV === "production") throw new Error("This local audit is disabled in production.");
nextEnv.loadEnvConfig(process.cwd());
const endpoint = new URL(process.env.TWIGGY_MCP_URL || "http://127.0.0.1:3000/mcp");
if (!["localhost", "127.0.0.1", "::1"].includes(endpoint.hostname)) throw new Error("This audit only accepts a localhost MCP endpoint.");

let input = "";
for await (const chunk of process.stdin) input += chunk;
const supplied = JSON.parse(input);
const users = [supplied.userA, supplied.userB];
if (users.some((u) => !u || typeof u.email !== "string" || typeof u.password !== "string")) throw new Error("Two account credentials are required.");
const suppliedPreviewId = typeof supplied.previewId === "string" ? supplied.previewId : "";
const suppliedOrderId = typeof supplied.orderId === "string" ? supplied.orderId : "";
input = "";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !anonKey) throw new Error("Supabase public client configuration is missing.");

const sessions = [];
const clients = [];
let testCartId;
let testCartItemId;
let testItemSnapshot;
function redact(message) {
  let safe = String(message ?? "request failed");
  for (const session of sessions) safe = safe.replaceAll(session.token, "[redacted]");
  return safe.replace(/Bearer\s+\S+/gi, "Bearer [redacted]").replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]").replace(/https?:\/\/[^\s)]+/gi, "[url]").slice(0, 300);
}
function report(name, state, detail = "") {
  console.log(`${name}: ${state}${detail ? ` (${detail})` : ""}`);
}
function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

try {
  for (let i = 0; i < users.length; i++) {
    const supabase = createSupabaseClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data, error } = await supabase.auth.signInWithPassword({ email: users[i].email, password: users[i].password });
    users[i].password = "";
    if (error || !data.session?.access_token || !data.user) throw new Error(`User ${i === 0 ? "A" : "B"} authentication failed.`);
    sessions.push({ supabase, userId: data.user.id, token: data.session.access_token });
    const client = new Client({ name: `twiggy-cross-user-${i === 0 ? "a" : "b"}`, version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(endpoint, { requestInit: { headers: { Authorization: `Bearer ${data.session.access_token}` } } });
    await client.connect(transport);
    clients.push(client);
  }
  if (sessions[0].userId === sessions[1].userId) throw new Error("Both credentials authenticated as the same user; cross-user tests are invalid.");
  report("setup", "passed", "two distinct users authenticated independently; tokens remain separate in memory");

  const toolLists = await Promise.all(clients.map((client) => client.listTools()));
  const expectedNames = ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"].sort();
  if (toolLists.some((list) => JSON.stringify(list.tools.map((tool) => tool.name).sort()) !== JSON.stringify(expectedNames))) throw new Error("One MCP identity did not receive the expected tool list.");
  report("User A authenticated tools/list", "passed");
  report("User B authenticated tools/list", "passed");

  const [cartAResult, cartBResult] = await Promise.all(clients.map((client) => client.callTool({ name: "view_cart", arguments: {} })));
  const cartA = cartAResult.structuredContent;
  const cartB = cartBResult.structuredContent;
  if (cartAResult.isError || !cartA) throw new Error("User A own-cart setup failed; no cart mutation attempted.");
  if (cartBResult.isError || !cartB) throw new Error("User B own-cart access failed.");
  report("User A own cart access", "passed", `${cartA.itemCount} pre-existing item(s)`);
  report("User B own cart access", "passed", `${cartB.itemCount} item(s)`);

  const baselineDishIds = new Set(cartA.items.map((item) => item.dishId));
  const baselineItemIds = new Set(cartA.items.map((item) => item.cartItemId));
  const baselineRestaurantIds = new Set(cartA.items.map((item) => item.dish?.restaurant_id).filter(Boolean));
  try {
    const search = await clients[0].callTool({ name: "search_restaurants", arguments: { openOnly: true } });
    if (search.isError || !Array.isArray(search.structuredContent?.restaurants)) throw new Error("User A restaurant search failed.");
    const candidates = search.structuredContent.restaurants.filter((restaurant) => restaurant.is_open && (baselineRestaurantIds.size === 0 || baselineRestaurantIds.has(restaurant.id)));
    let selectedDish;
    for (const restaurant of candidates) {
      const menu = await clients[0].callTool({ name: "get_menu", arguments: { restaurantId: restaurant.id } });
      if (menu.isError || !Array.isArray(menu.structuredContent?.dishes)) continue;
      selectedDish = menu.structuredContent.dishes.find((dish) => !baselineDishIds.has(dish.id));
      if (selectedDish) break;
    }
    if (!selectedDish) throw new Error("No open restaurant has a dish that is not already in User A's cart; no mutation attempted.");
    report("test item setup", "starting", "adding one valid dish through User A's authenticated add_to_cart tool");
    const addResult = await clients[0].callTool({ name: "add_to_cart", arguments: { dishId: selectedDish.id, quantity: 1 } });
    if (addResult.isError || !addResult.structuredContent?.cartId || !addResult.structuredContent?.item?.id) {
      const detail = addResult.content?.filter((part) => part.type === "text").map((part) => part.text).join(" ") || "tool error";
      throw new Error(`User A test item setup failed (${redact(detail)}).`);
    }
    if (!isTestCreatedItem(addResult.structuredContent, baselineItemIds)) {
      throw new Error("add_to_cart did not confirm a newly inserted row; isolation test stopped without claiming success.");
    }
    testCartId = addResult.structuredContent.cartId;
    testCartItemId = addResult.structuredContent.item.id;
    testItemSnapshot = {
      id: testCartItemId,
      cartId: testCartId,
      dishId: addResult.structuredContent.item.dish_id,
      quantity: addResult.structuredContent.item.quantity,
      updatedAt: addResult.structuredContent.item.updated_at,
    };
    report("test item setup", "passed", "one new item created; identifiers kept private");

    const [verifyAResult, verifyBResult] = await Promise.all(clients.map((client) => client.callTool({ name: "view_cart", arguments: {} })));
    const verifyA = verifyAResult.structuredContent;
    const verifyB = verifyBResult.structuredContent;
    if (verifyAResult.isError || !verifyA) throw new Error("User A post-setup view_cart failed; isolation not tested.");
    const aStillSeesTestItem = verifyA.cartId === testCartId && verifyA.items.some((item) => item.cartItemId === testCartItemId);
    if (!aStillSeesTestItem) throw new Error("User A could not observe the exact test-created cart item; isolation not tested.");
    report("User A sees test item", "passed");
    if (verifyBResult.isError || !verifyB) throw new Error("User B view_cart failed; isolation not tested.");
    const bSeesTestCart = verifyB.cartId === testCartId;
    const bSeesTestItem = verifyB.items.some((item) => item.cartItemId === testCartItemId);
    if (bSeesTestCart || bSeesTestItem) report("User B cannot see User A test item", "FAILED", "User B view_cart exposed a test cart or item");
    else report("User B cannot see User A test item", "passed");
  } catch (error) {
    report("cart isolation setup/verification", "FAILED", redact(error instanceof Error ? error.message : "test failed"));
    process.exitCode = 1;
  } finally {
    if (testCartId && testCartItemId && sessions[0]) {
      const { data: current, error: readError } = await sessions[0].supabase.from("cart_items").select("id,cart_id,dish_id,quantity,updated_at").eq("id", testCartItemId).eq("cart_id", testCartId).maybeSingle();
      const removalArgs = getSafeRemovalArgs(current, testItemSnapshot);
      if (readError || !removalArgs) {
        report("test item cleanup", "FAILED", redact(readError?.message || "test item changed or disappeared; preserving it"));
        process.exitCode = 1;
      } else {
        const { data: removed, error } = await sessions[0].supabase.rpc("remove_cart_item", {
          ...removalArgs,
        });
        if (error || !removed) {
          report("test item cleanup", "FAILED", redact(error?.message || "test item changed during cleanup; preserving it"));
          process.exitCode = 1;
        } else report("test item cleanup", "passed", "removed only the unchanged test-created item through the authenticated RPC");
      }
      testCartId = undefined;
      testCartItemId = undefined;
    } else report("test item cleanup", "NOT NEEDED", "setup did not create a test item");
  }

  const previewId = suppliedPreviewId.trim();
  if (!previewId) report("User B place_order with User A preview", "NOT TESTED", "no existing preview ID supplied; place_order is mutative and was not invoked");
  else if (!isUuid(previewId)) report("User B place_order with User A preview", "NOT TESTED", "provided preview ID is not a valid UUID; no call made");
  else report("User B place_order with User A preview", "NOT TESTED", "place_order is mutative and was not invoked");

  const orderId = suppliedOrderId.trim();
  if (!orderId) {
    report("User B track_order with User A order", "NOT TESTED", "no existing User A order ID supplied");
    report("User B cancel_order with User A order", "NOT TESTED", "no existing User A order ID supplied; cancel_order is mutative and was not invoked");
  } else if (!isUuid(orderId)) {
    report("User B track_order with User A order", "NOT TESTED", "provided order ID is not a valid UUID; no call made");
    report("User B cancel_order with User A order", "NOT TESTED", "provided order ID is not a valid UUID; cancel_order is mutative and was not invoked");
  } else {
    const tracked = await clients[1].callTool({ name: "track_order", arguments: { orderId } });
    if (!tracked.isError && tracked.structuredContent?.found === false) report("User B track_order with User A order", "passed", "order was not found for User B");
    else if (tracked.isError) {
      const details = tracked.content?.filter((part) => part.type === "text").map((part) => part.text).join(" ") || "MCP error";
      if (/not found|unauthori[sz]ed|forbidden|ownership|access denied/i.test(details)) report("User B track_order with User A order", "passed", redact(details));
      else report("User B track_order with User A order", "FAILED", redact(details));
    } else report("User B track_order with User A order", "FAILED", "User B received an order record");
    report("User B cancel_order with User A order", "NOT TESTED", "cancel_order is mutative and was not invoked in this read-only audit");
  }
} catch (error) {
  report("cross-user audit", "FAILED", redact(error instanceof Error ? error.message : "audit failed"));
  process.exitCode = 1;
} finally {
  for (const user of users) user.password = "";
  for (const client of clients) await client.close().catch(() => undefined);
  for (const session of sessions) {
    session.token = "";
    await session.supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
}
