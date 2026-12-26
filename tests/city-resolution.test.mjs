import { register } from "node:module";
register("./helpers/ts-resolve.mjs", import.meta.url);

import test from "node:test";
import assert from "node:assert/strict";

const {
  applySearchConstraints,
} = await import("../lib/ai/constraints.ts");
const {
  canonicalCityName,
  emptyRestaurantSearchMessage,
  genieComposerPlaceholder,
  resolveSearchCity,
  restaurantSearchFailureMessage,
} = await import("../lib/ai/city-resolution.ts");
const { runGenieChatTurn } = await import("../lib/ai/chat-orchestrator.ts");

const puneProfile = {
  fullName: "Asha",
  diet: "veg",
  allergens: ["peanut"],
  city: "Pune",
  budget: 500,
  deliveryAddress: "FC Road, Pune",
};

function searchTurn(messages, profile, callTool, toolTimeoutMs = 1000) {
  const events = [];
  const calls = [];
  return runGenieChatTurn({
    messages,
    profile,
    maxIterations: 2,
    toolTimeoutMs,
    mcpSession: {
      listAllowedTools: async () => [{ name: "search_restaurants", description: "Search" }],
      callTool: async (name, args) => {
        calls.push({ name, args });
        return callTool(name, args);
      },
      close: async () => {},
    },
    ai: {
      models: {
        generateContentStream: async () => (async function* () {
          yield { functionCalls: [{ name: "search_restaurants", args: { city: profile.city } }] };
        })(),
      },
    },
    model: "gemini-3.8-flash",
    onEvent: (event) => events.push(event),
  }).then(() => ({ events, calls }));
}

test("profile city is the default and an explicit city replaces it", () => {
  assert.equal(resolveSearchCity({
    messages: [{ role: "user", content: "Find vegetarian restaurants" }],
    profileCity: "Pune",
  }).city, "Pune");

  const mumbai = resolveSearchCity({
    messages: [{ role: "user", content: "Find vegetarian restaurants in Mumbai" }],
    profileCity: "Pune",
  });
  assert.equal(mumbai.city, "Mumbai");
  assert.equal(mumbai.source, "request");

  assert.equal(resolveSearchCity({
    messages: [{ role: "user", content: "Find restaurants in Delhi" }],
    profileCity: "Mumbai",
  }).city, "Delhi");

  assert.equal(canonicalCityName("bombay"), "Mumbai");
  assert.equal(canonicalCityName("bangalore"), "Bengaluru");
  assert.equal(resolveSearchCity({
    messages: [{ role: "user", content: "Find restaurants near me" }],
    profileCity: "Pune",
  }).source, "saved_location");

  const constrained = applySearchConstraints(
    { city: "Pune", cuisine: "North Indian" },
    puneProfile,
    "Mumbai",
  );
  assert.equal(constrained.city, "Mumbai");
  assert.equal(constrained.vegType, "veg");
  assert.equal(constrained.cuisine, "North Indian");
});

test("conversation city persists until the user names a different city", () => {
  const followUp = resolveSearchCity({
    messages: [
      { role: "user", content: "Find vegetarian restaurants in Mumbai" },
      { role: "assistant", content: "I looked in Pune." },
      { role: "user", content: "Show only the open ones" },
    ],
    profileCity: "Pune",
  });
  assert.equal(followUp.city, "Mumbai");
  assert.equal(followUp.source, "conversation");

  assert.equal(resolveSearchCity({
    messages: [
      { role: "user", content: "Find vegetarian restaurants in Mumbai" },
      { role: "user", content: "Now find restaurants in Delhi" },
    ],
    profileCity: "Pune",
  }).city, "Delhi");
});

test("ambiguous and unsupported cities are not replaced by the profile city", () => {
  const ambiguous = resolveSearchCity({
    messages: [{ role: "user", content: "Find restaurants in Mumbai and Delhi" }],
    profileCity: "Pune",
  });
  assert.equal(ambiguous.status, "ambiguous");
  assert.deepEqual(ambiguous.cities, ["Mumbai", "Delhi"]);

  const unsupported = resolveSearchCity({
    messages: [{ role: "user", content: "Find vegetarian restaurants in Jaipur" }],
    profileCity: "Pune",
  });
  assert.equal(unsupported.status, "unsupported");
  assert.equal(unsupported.city, "Jaipur");

  assert.equal(resolveSearchCity({
    messages: [{ role: "user", content: "Not Pune, try Mumbai" }],
    profileCity: "Pune",
  }).city, "Mumbai");
});

test("empty results, timeouts, and placeholders stay distinct", () => {
  const empty = emptyRestaurantSearchMessage("Mumbai", "veg", "Find vegetarian restaurants in Mumbai");
  assert.equal(empty, "I couldn't find matching vegetarian restaurants in Mumbai. Try changing your cuisine or filters.");
  assert.doesNotMatch(empty, /timed out/i);
  const timeout = restaurantSearchFailureMessage("timeout", "Mumbai");
  assert.equal(timeout, "The restaurant search in Mumbai took too long. Please try again.");
  assert.match(restaurantSearchFailureMessage("auth", "Mumbai"), /sign in again/i);

  assert.equal(genieComposerPlaceholder("Pune"), "Ask Mirchi-Jin... (e.g. 'vegetarian restaurants in Pune')");
  assert.equal(genieComposerPlaceholder("Mumbai"), "Ask Mirchi-Jin... (e.g. 'vegetarian restaurants in Mumbai')");
  assert.equal(genieComposerPlaceholder("delhi"), "Ask Mirchi-Jin... (e.g. 'vegetarian restaurants in Delhi')");
  assert.equal(genieComposerPlaceholder("Jaipur"), "Ask Mirchi-Jin... (e.g. 'vegetarian restaurants in Jaipur')");
  assert.equal(genieComposerPlaceholder(null), "Ask Mirchi-Jin... (e.g. 'vegetarian restaurants near you')");
  assert.equal(genieComposerPlaceholder("  "), "Ask Mirchi-Jin... (e.g. 'vegetarian restaurants near you')");
});

test("orchestrator searches the explicit city and does not call a timeout an empty result", async () => {
  const found = await searchTurn(
    [{ role: "user", content: "Find vegetarian restaurants in Mumbai" }],
    puneProfile,
    async () => ({
      content: [],
      structuredContent: {
        restaurants: [{ id: "R1", name: "Coast", city: "Mumbai", cuisine: "Indian", rating: 4.4, price_band: 2, is_open: true }],
        count: 1,
      },
    }),
  );
  assert.equal(found.calls[0].args.city, "Mumbai");
  assert.equal(found.calls[0].args.vegType, "veg");
  const foundResult = found.events.find((event) => event.type === "tool_result");
  assert.equal(foundResult.data.outcome, "ok");
  assert.match(foundResult.summary, /Mumbai/);
  assert.equal(found.events.some((event) => /timed out/i.test(event.summary ?? event.message ?? event.text ?? "")), false);

  const followUp = await searchTurn(
    [
      { role: "user", content: "Find vegetarian restaurants in Mumbai" },
      { role: "assistant", content: "Here are a few places." },
      { role: "user", content: "Show only the open ones" },
    ],
    puneProfile,
    async () => ({ content: [], structuredContent: { restaurants: [], count: 0 } }),
  );
  assert.equal(followUp.calls[0].args.city, "Mumbai");
  const emptyResult = followUp.events.find((event) => event.type === "tool_result");
  assert.equal(emptyResult.status, "ok");
  assert.equal(emptyResult.data.outcome, "empty");
  assert.equal(emptyResult.summary, "I couldn't find matching vegetarian restaurants in Mumbai. Try changing your cuisine or filters.");

  const timedOut = await searchTurn(
    [{ role: "user", content: "Find vegetarian restaurants in Mumbai" }],
    puneProfile,
    () => new Promise(() => {}),
    30,
  );
  assert.equal(timedOut.calls[0].args.city, "Mumbai");
  const timeoutResult = timedOut.events.find((event) => event.type === "tool_result");
  assert.equal(timeoutResult.status, "error");
  assert.equal(timeoutResult.data.outcome, "timeout");
  assert.equal(timeoutResult.summary, "The restaurant search in Mumbai took too long. Please try again.");
  assert.equal(timedOut.events.some((event) => event.type === "text_delta" && event.text === timeoutResult.summary), true);

  const unavailable = await searchTurn(
    [{ role: "user", content: "Find vegetarian restaurants in Mumbai" }],
    puneProfile,
    async () => {
      throw new Error("Restaurant search pagination failed.");
    },
  );
  const unavailableResult = unavailable.events.find((event) => event.type === "tool_result");
  assert.equal(unavailableResult.data.outcome, "unavailable");
  assert.match(unavailableResult.summary, /temporarily unavailable/i);
  assert.doesNotMatch(unavailableResult.summary, /timed out|couldn't find/i);

  const unauthenticated = await searchTurn(
    [{ role: "user", content: "Find vegetarian restaurants in Mumbai" }],
    puneProfile,
    async () => {
      throw new Error("MCP authentication failed. Please log in again.");
    },
  );
  const authResult = unauthenticated.events.find((event) => event.type === "tool_result");
  assert.equal(authResult.data.outcome, "auth");
  assert.match(authResult.summary, /sign in again/i);

  const jaipur = await searchTurn(
    [{ role: "user", content: "Find vegetarian restaurants in Jaipur" }],
    puneProfile,
    async () => ({ content: [], structuredContent: { restaurants: [], count: 0 } }),
  );
  assert.equal(jaipur.calls.length, 0);
  const jaipurResult = jaipur.events.find((event) => event.type === "tool_result");
  assert.equal(jaipurResult.data.outcome, "unsupported_city");
  assert.match(jaipurResult.summary, /Jaipur/);
  assert.doesNotMatch(jaipurResult.summary, /Pune|timed out/i);
});
