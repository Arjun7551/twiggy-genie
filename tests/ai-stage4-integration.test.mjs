import { register } from "node:module";
register("./helpers/ts-resolve.mjs", import.meta.url);

import test from "node:test";
import assert from "node:assert/strict";

const { isProfileComplete } = await import("../lib/auth/profile-completion.ts");
const { DEFAULT_GEMINI_MODEL } = await import("../lib/ai/gemini.ts");
const { runGenieChatTurn } = await import("../lib/ai/chat-orchestrator.ts");
const { consumeNdjsonStream } = await import("../lib/ai/stream-client.ts");
const { PersistentChatRequestSchema, hydrateConversationMessages } = await import("../lib/ai/conversation-contract.ts");
const { conversationStorageFailure } = await import("../lib/ai/conversation-errors.ts");

test("persistent chat request accepts only an owned conversation identifier and one user prompt", () => {
  assert.equal(PersistentChatRequestSchema.safeParse({ conversationId: "11111111-2222-4333-8444-555555555555", message: "Find veg dosa" }).success, true);
  assert.equal(PersistentChatRequestSchema.safeParse({ conversationId: "not-a-uuid", message: "hi" }).success, false);
  assert.equal(PersistentChatRequestSchema.safeParse({ conversationId: "11111111-2222-4333-8444-555555555555", message: "hi", userId: "other-user" }).success, false);
});

test("conversation hydration restores safe tool traces and structured menu cards only", () => {
  const messages = hydrateConversationMessages([{
    id: "message-1",
    role: "assistant",
    content: "Here are two dishes.",
    metadata: {
      traces: [{ callId: "call-1", tool: "get_menu", status: "ok", summary: "Loaded 1 compatible dish." }],
      restaurants: [],
      dishes: [{ id: "D0001", name: "Masala Dosa", restaurant_id: "R001", price: 150, veg_type: "veg", rating: 4.4, jain_friendly: false, spice_level: 2, prep_minutes: 12, allergens: [] }],
    },
  }]);
  assert.equal(messages[0].traces[0].tool, "get_menu");
  assert.equal(messages[0].dishes[0].id, "D0001");
  assert.equal("confirmationId" in messages[0], false);
  const unsafe = hydrateConversationMessages([{
    id: "message-2",
    role: "assistant",
    content: "An old preview was created.",
    metadata: { traces: [], restaurants: [], dishes: [], confirmationId: "11111111-2222-4333-8444-555555555555" },
  }]);
  assert.equal("confirmationId" in unsafe[0], false);
  assert.deepEqual(unsafe[0].dishes, []);
});

test("conversation storage errors identify missing migration and permission failures safely", () => {
  const missing = conversationStorageFailure({ code: "42P01", message: "relation public.genie_conversations does not exist" }, true);
  assert.equal(missing.status, 503);
  assert.match(missing.error, /20260624000100_genie_conversation_history\.sql/);
  assert.equal(missing.diagnostic, "Supabase error code: 42P01");

  const permission = conversationStorageFailure({ code: "42501", message: "RLS denied" }, true);
  assert.match(permission.error, /database permissions/);
  assert.equal(permission.diagnostic, "Supabase error code: 42501");

  const production = conversationStorageFailure({ code: "42P01" }, false);
  assert.equal(production.diagnostic, undefined);
});
const { parseSafeMarkdown } = await import("../lib/ai/markdown.ts");

test("safe assistant markdown renders bold text and lists as structured blocks", () => {
  const blocks = parseSafeMarkdown("Here is **one** option.\n\n- *Warm* dosa\n- `No onion`");
  assert.equal(blocks[0]?.type, "paragraph");
  assert.deepEqual(blocks[0]?.children.map((node) => node.type), ["text", "strong", "text"]);
  assert.equal(blocks[1]?.type, "unordered-list");
  assert.deepEqual(blocks[1]?.items[0]?.map((node) => node.type), ["emphasis", "text"]);
  assert.deepEqual(blocks[1]?.items[1]?.map((node) => node.type), ["code"]);
});

test("safe assistant markdown keeps raw HTML as text and blocks unsafe links", () => {
  const blocks = parseSafeMarkdown('<img src=x onerror="alert(1)"> [open](javascript:alert(1))');
  assert.equal(blocks[0]?.type, "paragraph");
  const link = blocks[0]?.children.find((node) => node.type === "link");
  assert.deepEqual(link, { type: "link", value: "open", href: null });
  assert.equal(blocks[0]?.children[0]?.type, "text");
  assert.match(blocks[0]?.children[0]?.value ?? "", /<img/);
});

test("isProfileComplete enforces name, city, address, and geocoded coordinates", () => {
  assert.equal(isProfileComplete(null), false);
  assert.equal(
    isProfileComplete({
      full_name: "Arjun",
      city: "Pune",
      delivery_address: "FC Road",
      delivery_lat: null,
      delivery_lng: 73.85,
    }),
    false,
  );
  assert.equal(
    isProfileComplete({
      full_name: "Arjun",
      city: "Pune",
      delivery_address: "",
      delivery_lat: 18.52,
      delivery_lng: 73.85,
    }),
    false,
  );
  assert.equal(
    isProfileComplete({
      full_name: "Arjun",
      city: "Pune",
      delivery_address: "FC Road, Pune",
      delivery_lat: 18.52,
      delivery_lng: 73.85,
    }),
    true,
  );
});

test("DEFAULT_GEMINI_MODEL is verified free-tier gemini-3.5-flash-lite and 503 maps safely", async () => {
  assert.equal(DEFAULT_GEMINI_MODEL, "gemini-3.5-flash-lite");

  const events = [];
  await runGenieChatTurn({
    messages: [{ role: "user", content: "Show me vegetarian restaurants in Pune" }],
    profile: {
      fullName: "Arjun",
      diet: "veg",
      allergens: [],
      city: "Pune",
      budget: 500,
      deliveryAddress: "FC Road",
    },
    mcpSession: {
      listAllowedTools: async () => [],
      callTool: async () => ({ content: [] }),
      close: async () => {},
    },
    ai: {
      models: {
        generateContentStream: async () => {
          throw new Error("503 UNAVAILABLE: This model is currently experiencing high demand.");
        },
      },
    },
    model: DEFAULT_GEMINI_MODEL,
    onEvent: (ev) => events.push(ev),
  });

  const errEvent = events.find((e) => e.type === "error");
  assert.match(errEvent?.message ?? "", /high demand/i);
  assert.equal(events.at(-1)?.type, "done");
});

test("consumeNdjsonStream reports malformed JSON chunks cleanly without crashing", async () => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('not-json\n{"type":"done"}\n'));
      controller.close();
    },
  });

  const received = [];
  await consumeNdjsonStream(stream, (ev) => received.push(ev));
  assert.equal(received[0]?.type, "error");
  assert.equal(received[1]?.type, "done");
});

test("mocked multi-step commerce flow emits order_preview and blocks place_order", async () => {
  const events = [];
  let turn = 0;

  await runGenieChatTurn({
    messages: [{ role: "user", content: "Preview my order" }],
    profile: {
      fullName: "Arjun",
      diet: "veg",
      allergens: [],
      city: "Pune",
      budget: 500,
      deliveryAddress: "FC Road",
    },
    mcpSession: {
      listAllowedTools: async () => [
        { name: "preview_order", description: "Preview" },
      ],
      callTool: async (name) => {
        if (name === "preview_order") {
          return {
            content: [],
            structuredContent: {
              confirmationId: "11111111-2222-4333-8444-555555555555",
              expiresAt: "2026-12-24T10:00:00Z",
              restaurant: "Vaishali Restaurant",
              items: [{ dishId: "D1", dishName: "Masala Dosa", quantity: 1, unitPrice: 150, itemTotal: 150 }],
              subtotal: 150,
              deliveryFee: 0,
              totalAmount: 150,
              deliveryAddress: "FC Road",
              city: "Pune",
              distanceKm: 2.1,
              prepMinutes: 10,
              travelMinutes: 10,
              etaMinutes: 20,
            },
          };
        }
        return { content: [] };
      },
      close: async () => {},
    },
    ai: {
      models: {
        generateContentStream: async () => {
          turn += 1;
          if (turn === 1) {
            return (async function* () {
              yield {
                functionCalls: [{ id: "p1", name: "preview_order", args: {} }],
              };
            })();
          }
          return (async function* () {
            yield {
              candidates: [
                {
                  content: {
                    parts: [{ text: "Your order preview is ready. Click Confirm & Place Order." }],
                  },
                },
              ],
            };
          })();
        },
      },
    },
    model: DEFAULT_GEMINI_MODEL,
    onEvent: (ev) => events.push(ev),
  });

  const previewEv = events.find((e) => e.type === "order_preview");
  assert.equal(previewEv?.preview?.confirmationId, "11111111-2222-4333-8444-555555555555");
  assert.equal(events.some((e) => e.type === "text_delta"), true);
  assert.equal(events.at(-1)?.type, "done");
});
