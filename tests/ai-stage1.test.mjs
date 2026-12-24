import test from "node:test";
import assert from "node:assert/strict";
import {
  assertToolCallAllowed,
  filterAutonomousTools,
  isAutonomousToolAllowed,
  ToolPolicyError,
  validateConfirmationId,
} from "../lib/ai/tool-policy.ts";
import {
  DEFAULT_GEMINI_MODEL,
  GeminiConfigError,
  resolveGeminiConfig,
  toGeminiFunctionDeclarations,
} from "../lib/ai/gemini.ts";
import {
  McpBridgeError,
  openMcpBridge,
} from "../lib/ai/mcp-bridge.ts";
import {
  ChatAuthError,
  requireAuthenticatedUserToken,
} from "../lib/ai/auth.ts";

test("tool policy hides place_order from autonomous tools and blocks execution", () => {
  const allEightTools = [
    { name: "search_restaurants" },
    { name: "get_menu" },
    { name: "view_cart" },
    { name: "add_to_cart" },
    { name: "preview_order" },
    { name: "place_order" },
    { name: "track_order" },
    { name: "cancel_order" },
  ];

  const filtered = filterAutonomousTools(allEightTools);
  assert.equal(filtered.length, 7);
  assert.equal(filtered.some((tool) => tool.name === "place_order"), false);
  assert.equal(isAutonomousToolAllowed("place_order"), false);
  assert.equal(isAutonomousToolAllowed("unknown_tool"), false);
  assert.equal(isAutonomousToolAllowed("preview_order"), true);

  assert.throws(
    () => assertToolCallAllowed("place_order"),
    (error) => error instanceof ToolPolicyError && error.status === 403,
  );
  assert.throws(
    () => assertToolCallAllowed("unknown_tool"),
    (error) => error instanceof ToolPolicyError && error.status === 403,
  );
});

test("confirmation ID validation accepts UUIDs and rejects invalid values", () => {
  const validId = "11111111-2222-4333-8444-555555555555";
  assert.equal(validateConfirmationId(` ${validId} `), validId);
  assert.throws(() => validateConfirmationId(""), ToolPolicyError);
  assert.throws(() => validateConfirmationId("not-a-uuid"), ToolPolicyError);
  assert.throws(() => validateConfirmationId(null), ToolPolicyError);
});

test("Gemini config enforces server-side free-tier Gemini Developer API", () => {
  assert.throws(
    () => resolveGeminiConfig({}),
    (error) => error instanceof GeminiConfigError && /GEMINI_API_KEY/.test(error.message),
  );
  assert.throws(
    () => resolveGeminiConfig({ GEMINI_API_KEY: "test-key", GOOGLE_GENAI_USE_VERTEXAI: "true" }),
    (error) => error instanceof GeminiConfigError && /Vertex AI/.test(error.message),
  );
  assert.throws(
    () => resolveGeminiConfig({ GEMINI_API_KEY: "test-key", GEMINI_MODEL: "gemini-3.1-pro" }),
    (error) => error instanceof GeminiConfigError && /allowlist/.test(error.message),
  );

  const resolved = resolveGeminiConfig({ GEMINI_API_KEY: "test-key" });
  assert.equal(resolved.model, DEFAULT_GEMINI_MODEL);

  const declarations = toGeminiFunctionDeclarations([
    { name: "search_restaurants", description: "Search", inputSchema: { $schema: "http://json-schema.org/draft-07/schema#", type: "object" } },
    { name: "place_order", description: "Place" },
  ]);
  assert.equal(declarations.length, 1);
  assert.equal(declarations[0].name, "search_restaurants");
});

test("requireAuthenticatedUserToken rejects missing user or token and returns valid session", async () => {
  await assert.rejects(
    () =>
      requireAuthenticatedUserToken({
        auth: {
          getUser: async () => ({ data: { user: null }, error: null }),
          getSession: async () => ({ data: { session: null }, error: null }),
        },
      }),
    (error) => error instanceof ChatAuthError && error.status === 401,
  );

  await assert.rejects(
    () =>
      requireAuthenticatedUserToken({
        auth: {
          getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }),
          getSession: async () => ({ data: { session: null }, error: null }),
        },
      }),
    (error) => error instanceof ChatAuthError && error.status === 401,
  );

  const result = await requireAuthenticatedUserToken({
    auth: {
      getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }),
      getSession: async () => ({ data: { session: { access_token: "jwt-123" } }, error: null }),
    },
  });
  assert.equal(result.user.id, "user-1");
  assert.equal(result.accessToken, "jwt-123");
});

test("MCP bridge enforces bearer token, handles connection failures, and blocks place_order", async () => {
  await assert.rejects(
    () => openMcpBridge({ mcpUrl: "http://localhost:3000/mcp", accessToken: "   " }),
    (error) => error instanceof McpBridgeError && error.status === 401,
  );

  await assert.rejects(
    () =>
      openMcpBridge({
        mcpUrl: "http://localhost:3000/mcp",
        accessToken: "secret-jwt-token",
        createTransport: () => ({}),
        createClient: () => ({
          connect: async () => {
            throw new Error("ECONNREFUSED secret-jwt-token");
          },
          listTools: async () => ({ tools: [] }),
          callTool: async () => ({ content: [] }),
          close: async () => {},
        }),
      }),
    (error) =>
      error instanceof McpBridgeError &&
      error.status === 502 &&
      !error.message.includes("secret-jwt-token"),
  );

  let calledTools = [];
  const session = await openMcpBridge({
    mcpUrl: "http://localhost:3000/mcp",
    accessToken: "user-jwt",
    createTransport: () => ({}),
    createClient: () => ({
      connect: async () => {},
      listTools: async () => ({
        tools: [{ name: "search_restaurants" }, { name: "place_order" }],
      }),
      callTool: async ({ name }) => {
        calledTools.push(name);
        return { content: [{ type: "text", text: "{}" }], structuredContent: { count: 0 } };
      },
      close: async () => {},
    }),
  });

  const tools = await session.listAllowedTools();
  assert.deepEqual(
    tools.map((t) => t.name),
    ["search_restaurants"],
  );

  await assert.rejects(
    () => session.callTool("place_order", { confirmationId: "11111111-2222-4333-8444-555555555555" }),
    (error) => error instanceof McpBridgeError && error.status === 403,
  );
  assert.deepEqual(calledTools, []);

  const result = await session.callTool("search_restaurants", { city: "Bengaluru" });
  assert.deepEqual(calledTools, ["search_restaurants"]);
  assert.deepEqual(result.structuredContent, { count: 0 });
  await session.close();
});
