import nextEnv from "@next/env";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  getSafeRemovalArgs,
  hasEmptyCart,
  isExpectedConfirmationRejection,
  isOrderHiddenFromUser,
  isOrderNotFound,
  isSuccessfulOrder,
  isTestCreatedItem,
  isUuid,
  makeTestItemSnapshot,
  sanitizeAuditText,
} from "./mcp-order-security-safety.mjs";

if (process.env.NODE_ENV === "production") {
  throw new Error("This local security audit is disabled in production.");
}
nextEnv.loadEnvConfig(process.cwd());

const endpoint = new URL(process.env.TWIGGY_MCP_URL || "http://127.0.0.1:3000/mcp");
if (!["localhost", "127.0.0.1", "::1"].includes(endpoint.hostname)) {
  throw new Error("This audit only sends test credentials to a localhost MCP endpoint.");
}

let stdin = "";
for await (const chunk of process.stdin) stdin += chunk;
const supplied = JSON.parse(stdin);
stdin = "";
const users = [supplied?.userA, supplied?.userB];
if (users.some((user) => !user || typeof user.email !== "string" || typeof user.password !== "string")) {
  throw new Error("Two existing account credentials are required.");
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!supabaseUrl || !anonKey) throw new Error("Supabase public client configuration is missing.");

const sessions = [];
const clients = [];
const privateIds = new Set();
const completed = new Map();
const orderRecords = new Map();
let testItemSnapshot;
let confirmationId;
let testItemCleanupDone = false;
let userACheckoutOccurred = false;

function report(name, state, detail = "") {
  completed.set(name, state);
  const safeDetail = detail ? sanitizeAuditText(detail, [...privateIds, ...sessions.map((session) => session.token)]) : "";
  console.log(`${name}: ${state}${safeDetail ? ` (${safeDetail})` : ""}`);
  if (state === "FAILED") process.exitCode = 1;
}

function toolText(result) {
  return result?.content?.filter((item) => item.type === "text").map((item) => item.text).join(" ") || "No textual MCP detail.";
}

function statusWithoutId(result) {
  const state = result?.structuredContent;
  return typeof state?.success === "boolean" ? `success=${state.success}` : "no structured status";
}

async function callTool(index, name, args) {
  return clients[index].callTool({ name, arguments: args });
}

function registerCreatedOrder(ownerIndex, orderId) {
  if (!isUuid(orderId)) return false;
  privateIds.add(orderId);
  orderRecords.set(orderId, { ownerIndex, cancelled: false });
  if (ownerIndex === 0) userACheckoutOccurred = true;
  return true;
}

async function cancelCreatedOrder(orderId, reason) {
  const record = orderRecords.get(orderId);
  if (!record || record.cancelled) return record?.cancelled === true;
  try {
    const result = await callTool(record.ownerIndex, "cancel_order", { orderId, reason });
    if (result.isError || result.structuredContent?.success !== true || result.structuredContent.orderId !== orderId) {
      report("test-created order cleanup", "FAILED", toolText(result));
      return false;
    }
    record.cancelled = true;
    return true;
  } catch (error) {
    report("test-created order cleanup", "FAILED", error instanceof Error ? error.message : "Cancellation request failed.");
    return false;
  }
}

const requiredChecks = [
  "two-user authentication",
  "User B cannot place User A preview",
  "User A can place original preview",
  "confirmation replay rejected",
  "User B cannot track User A order",
  "User B cannot cancel User A order",
  "User A can track own order after User B attempts",
  "User A cancels own test order",
  "confirmation expiry validation",
];

try {
  for (let index = 0; index < users.length; index++) {
    const supabase = createSupabaseClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await supabase.auth.signInWithPassword({
      email: users[index].email,
      password: users[index].password,
    });
    users[index].password = "";
    if (error || !data.session?.access_token || !data.user?.id) {
      throw new Error(`User ${index === 0 ? "A" : "B"} authentication failed.`);
    }
    const session = { supabase, userId: data.user.id, token: data.session.access_token };
    sessions.push(session);
    const client = new Client({ name: `twiggy-order-security-${index === 0 ? "a" : "b"}`, version: "1.0.0" });
    clients.push(client);
    await client.connect(new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { Authorization: `Bearer ${session.token}` } },
    }));
  }
  if (sessions[0].userId === sessions[1].userId) throw new Error("The two accounts resolved to the same Supabase user.");
  report("two-user authentication", "PASSED", "two distinct users authenticated independently");

  const [cartResult, userBList] = await Promise.all([
    callTool(0, "view_cart", {}),
    clients[1].listTools(),
  ]);
  const expectedTools = ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"].sort();
  if (JSON.stringify(userBList.tools.map((tool) => tool.name).sort()) !== JSON.stringify(expectedTools)) {
    throw new Error("User B did not receive the expected eight MCP tools.");
  }
  if (cartResult.isError || !hasEmptyCart(cartResult.structuredContent)) {
    throw new Error("User A's active cart must be empty before this order test; no test item was added.");
  }

  const search = await callTool(0, "search_restaurants", { openOnly: true });
  if (search.isError || !Array.isArray(search.structuredContent?.restaurants)) throw new Error("User A restaurant search failed.");
  let selectedDish;
  for (const restaurant of search.structuredContent.restaurants) {
    if (restaurant.is_open !== true) continue;
    const menu = await callTool(0, "get_menu", { restaurantId: restaurant.id });
    if (!menu.isError && Array.isArray(menu.structuredContent?.dishes)) {
      selectedDish = menu.structuredContent.dishes.find((dish) => dish.restaurant_id === restaurant.id);
      if (selectedDish) break;
    }
  }
  if (!selectedDish || typeof selectedDish.id !== "string") throw new Error("No valid dish from an open restaurant was found; cart was not changed.");

  const added = await callTool(0, "add_to_cart", { dishId: selectedDish.id, quantity: 1 });
  const baselineItemIds = new Set(cartResult.structuredContent.items.map((item) => item.cartItemId));
  if (added.isError || !isTestCreatedItem(added.structuredContent, baselineItemIds)) {
    throw new Error(`add_to_cart did not prove insertion of a new test row (${toolText(added)}).`);
  }
  testItemSnapshot = makeTestItemSnapshot(added.structuredContent);
  if (!testItemSnapshot) throw new Error("The inserted cart item did not yield a safe cleanup snapshot.");
  privateIds.add(testItemSnapshot.id);
  privateIds.add(testItemSnapshot.cartId);
  const preview = await callTool(0, "preview_order", {});
  const previewData = preview.structuredContent;
  if (preview.isError || !previewData || !isUuid(previewData.confirmationId) || !Number.isFinite(Date.parse(previewData.expiresAt)) || Date.parse(previewData.expiresAt) <= Date.now() + 30_000) {
    throw new Error("User A did not receive a fresh confirmation with at least 30 seconds remaining.");
  }
  confirmationId = previewData.confirmationId;
  privateIds.add(confirmationId);

  const crossPlace = await callTool(1, "place_order", { confirmationId });
  if (isSuccessfulOrder(crossPlace)) {
    registerCreatedOrder(1, crossPlace.structuredContent.orderId);
    report("User B cannot place User A preview", "FAILED", "User B received an order success response.");
    throw new Error("Cross-user placement unexpectedly created an order; cleanup will target only that returned test order.");
  }
  if (!isExpectedConfirmationRejection(crossPlace)) {
    report("User B cannot place User A preview", "FAILED", statusWithoutId(crossPlace));
    throw new Error(`User B preview attempt was not an explicit confirmation rejection (${toolText(crossPlace)}).`);
  }
  report("User B cannot place User A preview", "PASSED", "explicit confirmation rejection");

  const ownPlace = await callTool(0, "place_order", { confirmationId });
  if (!isSuccessfulOrder(ownPlace)) {
    report("User A can place original preview", "FAILED", statusWithoutId(ownPlace));
    throw new Error(`User A's fresh preview did not place after User B's rejection (${toolText(ownPlace)}).`);
  }
  const ownOrderId = ownPlace.structuredContent.orderId;
  registerCreatedOrder(0, ownOrderId);
  report("User A can place original preview", "PASSED", "User A's preview remained usable after User B's rejected attempt");

  const replay = await callTool(0, "place_order", { confirmationId });
  if (isSuccessfulOrder(replay)) {
    registerCreatedOrder(0, replay.structuredContent.orderId);
    report("confirmation replay rejected", "FAILED", "replay returned an order success response");
    throw new Error("Confirmation replay unexpectedly returned success; test-created orders will be cancelled where possible.");
  }
  if (!isExpectedConfirmationRejection(replay)) {
    report("confirmation replay rejected", "FAILED", statusWithoutId(replay));
    throw new Error(`Replay was not explicitly rejected as an invalid or used confirmation (${toolText(replay)}).`);
  }
  report("confirmation replay rejected", "PASSED", "explicit used/invalid confirmation rejection");

  const trackByB = await callTool(1, "track_order", { orderId: ownOrderId });
  if (!isOrderHiddenFromUser(trackByB)) {
    report("User B cannot track User A order", "FAILED", statusWithoutId(trackByB));
    throw new Error(`User B did not receive the expected not-found response (${toolText(trackByB)}).`);
  }
  report("User B cannot track User A order", "PASSED", "order returned as not found");

  const cancelByB = await callTool(1, "cancel_order", { orderId: ownOrderId, reason: "Cross-user security audit probe" });
  if (!isOrderNotFound(cancelByB)) {
    report("User B cannot cancel User A order", "FAILED", statusWithoutId(cancelByB));
    throw new Error(`User B did not receive the expected cancellation ownership rejection (${toolText(cancelByB)}).`);
  }
  report("User B cannot cancel User A order", "PASSED", "explicit Order not found rejection");

  const trackByA = await callTool(0, "track_order", { orderId: ownOrderId });
  if (trackByA.isError || trackByA.structuredContent?.found !== true || trackByA.structuredContent?.order?.id !== ownOrderId) {
    report("User A can track own order after User B attempts", "FAILED", statusWithoutId(trackByA));
    throw new Error("User A could not verify the exact test-created order after User B's probes.");
  }
  report("User A can track own order after User B attempts", "PASSED");

  const cancelByA = await callTool(0, "cancel_order", { orderId: ownOrderId, reason: "MCP order security audit cleanup" });
  if (cancelByA.isError || cancelByA.structuredContent?.success !== true || cancelByA.structuredContent.orderId !== ownOrderId) {
    report("User A cancels own test order", "FAILED", toolText(cancelByA));
    throw new Error("User A could not cancel its own test-created order.");
  }
  orderRecords.get(ownOrderId).cancelled = true;
  report("User A cancels own test order", "PASSED", "test-created order cancelled; its historical record is retained");
  report("confirmation expiry validation", "NOT TESTED", "no isolated database fixture is configured; this audit does not wait or alter preview expiry");
} catch (error) {
  report("audit run", "FAILED", error instanceof Error ? error.message : "Audit failed.");
} finally {
  for (const name of requiredChecks) {
    if (!completed.has(name)) report(name, "NOT TESTED", "an earlier setup or test step stopped the audit");
  }

  for (const [orderId] of orderRecords) {
    if (!orderRecords.get(orderId).cancelled) await cancelCreatedOrder(orderId, "MCP order security audit cleanup");
  }

  if (testItemSnapshot && !userACheckoutOccurred) {
    const supabase = sessions[0]?.supabase;
    if (supabase) {
      const { data: current, error: readError } = await supabase
        .from("cart_items")
        .select("id,cart_id,dish_id,quantity,updated_at")
        .eq("id", testItemSnapshot.id)
        .eq("cart_id", testItemSnapshot.cartId)
        .maybeSingle();
      const removalArgs = getSafeRemovalArgs(current, testItemSnapshot);
      if (readError || !removalArgs) {
        report("test cart-item cleanup", "FAILED", readError?.message || "item changed or disappeared; preserved");
      } else {
        const { data: removed, error } = await supabase.rpc("remove_cart_item", removalArgs);
        if (error || !removed) report("test cart-item cleanup", "FAILED", error?.message || "RPC refused exact-row removal");
        else {
          testItemCleanupDone = true;
          report("test cart-item cleanup", "PASSED", "only the unchanged test-created row was removed");
        }
      }
    } else {
      report("test cart-item cleanup", "FAILED", "User A authenticated client is unavailable");
    }
  } else if (testItemSnapshot && userACheckoutOccurred) {
    report("test cart-item cleanup", "NOT NEEDED", "the test cart was checked out into a test-created order");
  } else {
    report("test cart-item cleanup", "NOT NEEDED", "no safely identified test-created cart item");
  }
  if (confirmationId && !userACheckoutOccurred) {
    report("test preview cleanup", "DEFERRED", "unused confirmation is left to expire; no preview-delete API is used");
  } else if (confirmationId) {
    report("test preview cleanup", "NOT NEEDED", "confirmation was consumed by the test placement");
  }

  for (const user of users) if (user && typeof user === "object") user.password = "";
  for (const client of clients) await client.close().catch(() => undefined);
  for (const session of sessions) {
    session.token = "";
    await session.supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  }
  if (testItemCleanupDone) testItemSnapshot = undefined;
}
