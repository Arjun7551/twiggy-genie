import type { Content, FunctionCall, FunctionDeclaration, Part } from "@google/genai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  applySearchConstraints,
  filterMenuResultForProfile,
  normalizeAllergens,
  sanitizeRestaurantResults,
  validateAddToCartConstraints,
  type DishConstraintRecord,
  type UserProfileConstraints,
} from "./constraints";
import { toGeminiFunctionDeclarations } from "./gemini";
import type { McpBridgeSession } from "./mcp-bridge";
import {
  emptyRestaurantSearchMessage,
  resolveSearchCity,
  restaurantSearchFailureMessage,
  unresolvedCityToolResult,
  type CityResolution,
} from "./city-resolution";
import { buildGenieSystemPrompt, formatCityResolutionInstruction } from "./system-prompt";
import { isAutonomousToolAllowed } from "./tool-policy";
import { collectCartRows } from "../commerce/cart-pagination";

export const MAX_HISTORY_MESSAGES = 20;
export const MAX_MESSAGE_CHARS = 2000;
export const MAX_TOOL_ITERATIONS = 6;
export const GEMINI_CALL_TIMEOUT_MS = 30_000;
export const MCP_TOOL_TIMEOUT_MS = 15_000;

export const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(MAX_MESSAGE_CHARS),
});

export const ChatRequestSchema = z
  .object({
    messages: z
      .array(ChatMessageSchema)
      .min(1, "At least one message is required.")
      .max(MAX_HISTORY_MESSAGES, `At most ${MAX_HISTORY_MESSAGES} messages are allowed per request.`),
  })
  .strict();

export type ChatMessageInput = z.infer<typeof ChatMessageSchema>;

export type ChatStreamEvent =
  | { type: "text_delta"; text: string }
  | { type: "tool_start"; callId: string; tool: string; summary: string }
  | {
      type: "tool_result";
      callId: string;
      tool: string;
      status: "ok" | "blocked" | "error";
      summary: string;
      data?: Record<string, unknown>;
    }
  | { type: "cart_updated" }
  | { type: "order_preview"; preview: Record<string, unknown> }
  | { type: "error"; message: string }
  | { type: "done" };

export type GeminiStreamChunk = {
  text?: string;
  functionCalls?: FunctionCall[];
  candidates?: Array<{
    content?: {
      parts?: Part[];
    };
  }>;
};

export type GeminiModelLike = {
  models: {
    generateContentStream(params: {
      model: string;
      contents: Content[];
      config?: {
        systemInstruction?: string;
        tools?: Array<{ functionDeclarations: FunctionDeclaration[] }>;
      };
    }): Promise<AsyncIterable<GeminiStreamChunk>>;
  };
};

export class ChatValidationError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = "ChatValidationError";
  }
}

export function parseChatRequestBody(body: unknown): {
  messages: ChatMessageInput[];
} {
  const parsed = ChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ChatValidationError(
      issue?.message || "Invalid chat request payload.",
    );
  }
  const last = parsed.data.messages.at(-1);
  if (!last || last.role !== "user") {
    throw new ChatValidationError("The latest message must be from the user.");
  }
  return parsed.data;
}

export function redactSensitiveText(text: string): string {
  return text
    .replace(/\b(password|passcode|api[_ -]?key|service[_ -]?role[_ -]?key)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{12,}\b/g, "[REDACTED_SUPABASE_KEY]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_KEY]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED_TOKEN]");
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function mapGeminiError(error: unknown): { code: string; message: string } {
  const raw = error instanceof Error ? error.message : "";
  if (/timed out/i.test(raw)) {
    return {
      code: "GEMINI_TIMEOUT",
      message: "Twiggy Genie took too long to respond. Please try again.",
    };
  }
  if (/503|UNAVAILABLE|high demand/i.test(raw)) {
    return {
      code: "GEMINI_UNAVAILABLE",
      message:
        "The AI model is temporarily busy due to high demand. Please try again in a moment.",
    };
  }
  if (/429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(raw)) {
    return {
      code: "GEMINI_RATE_LIMIT",
      message:
        "Twiggy Genie is temporarily busy (rate limit reached). Please wait a moment and try again.",
    };
  }
  if (/API key|API_KEY|401|403|PERMISSION_DENIED/i.test(raw)) {
    return {
      code: "GEMINI_AUTH_ERROR",
      message: "AI service configuration is unavailable right now.",
    };
  }
  return {
    code: "GEMINI_ERROR",
    message: "Something went wrong while generating a response. Please try again.",
  };
}

function logChatStage(
  requestId: string | undefined,
  stage: string,
  meta?: Record<string, unknown>,
) {
  if (!requestId) return;
  console.info(
    JSON.stringify({
      scope: "twiggy-chat",
      requestId,
      stage,
      ...meta,
    }),
  );
}

function summarizeToolStart(tool: string): string {
  switch (tool) {
    case "search_restaurants":
      return "Searching matching restaurants...";
    case "get_menu":
      return "Checking restaurant menu & dietary filters...";
    case "view_cart":
      return "Checking your cart...";
    case "add_to_cart":
      return "Validating dish & adding to cart...";
    case "preview_order":
      return "Calculating delivery ETA & order preview...";
    case "track_order":
      return "Checking live order status...";
    case "cancel_order":
      return "Processing order cancellation...";
    default:
      return `Running ${tool}...`;
  }
}

async function fetchDishAndCartSubtotal(
  supabase: SupabaseClient | undefined,
  userId: string | undefined,
  dishId: string,
): Promise<{ dish: DishConstraintRecord | null; currentCartSubtotal: number }> {
  if (!supabase || !userId) {
    return { dish: null, currentCartSubtotal: 0 };
  }

  const { data: dish, error: dishError } = await supabase
    .from("dishes")
    .select("id,name,price,veg_type,jain_friendly,allergens,restaurant_id")
    .eq("id", dishId)
    .maybeSingle();
  if (dishError) throw new Error("Dish constraints could not be verified.");

  let currentCartSubtotal = 0;
  const { data: cart, error: cartError } = await supabase
    .from("carts")
    .select("id")
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  if (cartError) throw new Error("Cart constraints could not be verified.");

  if (cart?.id) {
    const cartItems = await collectCartRows(async (cursor, pageSize) => {
      let query = supabase.from("cart_items").select("id,quantity,dishes(price)").eq("cart_id", cart.id)
        .order("id", { ascending: true }).limit(pageSize);
      if (cursor !== null) query = query.gt("id", cursor);
      const { data, error } = await query;
      return { rows: data ?? [], error };
    });

    for (const row of cartItems) {
      const linked = Array.isArray(row.dishes) ? row.dishes[0] : row.dishes;
      const price = Number((linked as { price?: unknown } | null)?.price ?? 0);
      const qty = Number(row.quantity ?? 0);
      if (Number.isFinite(price) && Number.isFinite(qty)) {
        currentCartSubtotal += price * qty;
      }
    }
  }

  return {
    dish: (dish as DishConstraintRecord | null) ?? null,
    currentCartSubtotal,
  };
}

function extractStructuredPayload(result: {
  content: unknown;
  structuredContent?: Record<string, unknown>;
}): Record<string, unknown> {
  if (result.structuredContent && typeof result.structuredContent === "object") {
    return result.structuredContent;
  }
  if (Array.isArray(result.content)) {
    const firstText = result.content.find(
      (part): part is { type: string; text: string } =>
        Boolean(part && typeof part === "object" && "text" in part && typeof (part as { text?: unknown }).text === "string"),
    );
    if (firstText) {
      try {
        const parsed = JSON.parse(firstText.text);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return {};
      }
    }
  }
  return {};
}

const TERMINAL_SEARCH_OUTCOMES = new Set([
  "empty",
  "timeout",
  "auth",
  "unavailable",
  "unsupported_city",
  "ambiguous_city",
  "missing_city",
]);

export function isTerminalSearchOutcome(outcome: unknown): boolean {
  return typeof outcome === "string" && TERMINAL_SEARCH_OUTCOMES.has(outcome);
}

function classifyToolFailure(
  toolName: string,
  message: string,
  city: string | null,
): { summary: string; responsePayload: Record<string, unknown> } {
  if (/timed out/i.test(message) && toolName === "search_restaurants") {
    const summary = restaurantSearchFailureMessage("timeout", city);
    return {
      summary,
      responsePayload: {
        outcome: "timeout",
        city,
        error: summary,
        guidance: "This request timed out. Do not describe it as zero matching restaurants.",
      },
    };
  }
  if (/timed out/i.test(message)) {
    return {
      summary: message,
      responsePayload: { outcome: "timeout", error: message },
    };
  }
  if (/unauthor|authentication failed|log in again|session expired|\b401\b/i.test(message)) {
    const summary = restaurantSearchFailureMessage("auth", city);
    return {
      summary,
      responsePayload: {
        outcome: "auth",
        error: summary,
        guidance: "Ask the user to sign in again. Do not describe this as a timeout or an empty search.",
      },
    };
  }
  if (toolName === "search_restaurants") {
    const summary = restaurantSearchFailureMessage("unavailable", city);
    return {
      summary,
      responsePayload: {
        outcome: "unavailable",
        city,
        error: summary,
        guidance: "This is a temporary failure. Do not describe it as a timeout or as zero restaurants.",
      },
    };
  }
  return {
    summary: message,
    responsePayload: { error: message },
  };
}

async function executeGuardedTool(params: {
  toolName: string;
  args: Record<string, unknown>;
  profile: UserProfileConstraints;
  latestUserText: string;
  cityDecision: CityResolution;
  userId?: string;
  supabase?: SupabaseClient;
  mcpSession: McpBridgeSession;
  toolTimeoutMs: number;
  projectedSubtotalDelta: number;
  onCartSubtotalIncrease: (delta: number) => void;
  onEvent: (event: ChatStreamEvent) => void;
}): Promise<{
  status: "ok" | "blocked" | "error";
  summary: string;
  responsePayload: Record<string, unknown>;
}> {
  const {
    toolName,
    args,
    profile,
    latestUserText,
    cityDecision,
    userId,
    supabase,
    mcpSession,
    toolTimeoutMs,
    projectedSubtotalDelta,
    onCartSubtotalIncrease,
    onEvent,
  } = params;

  if (!isAutonomousToolAllowed(toolName)) {
    const reason =
      toolName === "place_order"
        ? "Order placement requires explicit user confirmation and cannot be executed autonomously."
        : `Tool "${toolName}" is not permitted.`;
    return {
      status: "blocked",
      summary: reason,
      responsePayload: { error: reason },
    };
  }

  let effectiveArgs = args;
  if (toolName === "search_restaurants") {
    if (cityDecision.status !== "resolved") {
      return unresolvedCityToolResult(cityDecision);
    }
    effectiveArgs = applySearchConstraints(args, profile, cityDecision.city);
  }

  let pendingDishTotal = 0;
  if (toolName === "add_to_cart") {
    const dishId = typeof args.dishId === "string" ? args.dishId.trim() : "";
    const quantity =
      typeof args.quantity === "number" && Number.isInteger(args.quantity)
        ? args.quantity
        : 1;

    if (supabase && userId && dishId) {
      const { dish, currentCartSubtotal } = await fetchDishAndCartSubtotal(
        supabase,
        userId,
        dishId,
      );
      const check = validateAddToCartConstraints({
        dish,
        quantity,
        currentCartSubtotal: currentCartSubtotal + projectedSubtotalDelta,
        profile,
      });
      if (!check.allowed) {
        return {
          status: "blocked",
          summary: check.reason,
          responsePayload: { error: check.reason },
        };
      }
      pendingDishTotal = Number(dish?.price ?? 0) * quantity;
    }
  }

  try {
    const rawResult = await withTimeout(
      mcpSession.callTool(toolName, effectiveArgs),
      toolTimeoutMs,
      `Tool "${toolName}" timed out.`,
    );
    const structured = extractStructuredPayload(rawResult);

    if (toolName === "search_restaurants") {
      const sanitized = sanitizeRestaurantResults(structured);
      const count = Number(sanitized.count ?? 0);
      const city = typeof effectiveArgs.city === "string" ? effectiveArgs.city : null;
      if (count === 0) {
        const summary = emptyRestaurantSearchMessage(city ?? "that city", profile.diet, latestUserText);
        return {
          status: "ok",
          summary,
          responsePayload: {
            ...sanitized,
            outcome: "empty",
            city,
            guidance: `${summary} This is an empty result, not a timeout.`,
          },
        };
      }
      const summary = `Found ${count} restaurant${count === 1 ? "" : "s"}${city ? ` in ${city}` : ""}.`;
      return {
        status: "ok",
        summary,
        responsePayload: {
          ...sanitized,
          outcome: "ok",
          city,
          guidance: "Describe these matching restaurants. Do not say the search timed out or returned no results.",
        },
      };
    }

    if (toolName === "get_menu") {
      const allergenMap = new Map<string, string[]>();
      for (const row of Array.isArray(structured.dishes) ? structured.dishes : []) {
        if (row && typeof row === "object" && typeof (row as Record<string, unknown>).id === "string") {
          allergenMap.set((row as Record<string, unknown>).id as string, normalizeAllergens((row as Record<string, unknown>).allergens));
        }
      }
      const filtered = filterMenuResultForProfile(structured, allergenMap, profile);
      const count = Number(filtered.count ?? 0);
      return {
        status: "ok",
        summary: `Loaded ${count} compatible dish${count === 1 ? "" : "es"}.`,
        responsePayload: filtered,
      };
    }

    if (toolName === "add_to_cart") {
      if (pendingDishTotal > 0) {
        onCartSubtotalIncrease(pendingDishTotal);
      }
      onEvent({ type: "cart_updated" });
      return {
        status: "ok",
        summary:
          typeof structured.message === "string"
            ? structured.message
            : "Added item to cart.",
        responsePayload: structured,
      };
    }

    if (toolName === "preview_order") {
      onEvent({ type: "order_preview", preview: structured });
      return {
        status: "ok",
        summary: "Order preview ready for your confirmation.",
        responsePayload: structured,
      };
    }

    return {
      status: "ok",
      summary:
        typeof structured.message === "string"
          ? structured.message
          : `Completed ${toolName}.`,
      responsePayload: structured,
    };
  } catch (error) {
    const safeMessage = redactSensitiveText(
      error instanceof Error ? error.message : `Tool "${toolName}" failed.`,
    );
    const city = typeof effectiveArgs.city === "string" ? effectiveArgs.city : null;
    const classified = classifyToolFailure(toolName, safeMessage, city);
    return {
      status: "error",
      summary: classified.summary,
      responsePayload: classified.responsePayload,
    };
  }
}

export async function runGenieChatTurn(params: {
  messages: ChatMessageInput[];
  profile: UserProfileConstraints;
  userId?: string;
  requestId?: string;
  supabase?: SupabaseClient;
  mcpSession: McpBridgeSession;
  ai: GeminiModelLike;
  model: string;
  onEvent: (event: ChatStreamEvent) => void;
  maxIterations?: number;
  geminiTimeoutMs?: number;
  toolTimeoutMs?: number;
}): Promise<void> {
  const {
    messages,
    profile,
    userId,
    requestId,
    supabase,
    mcpSession,
    ai,
    model,
    onEvent,
    maxIterations = MAX_TOOL_ITERATIONS,
    geminiTimeoutMs = GEMINI_CALL_TIMEOUT_MS,
    toolTimeoutMs = MCP_TOOL_TIMEOUT_MS,
  } = params;

  const allowedTools = await mcpSession.listAllowedTools();
  const functionDeclarations = toGeminiFunctionDeclarations(allowedTools);
  const cityDecision = resolveSearchCity({ messages, profileCity: profile.city });
  const latestUserText = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
  const systemInstruction = `${buildGenieSystemPrompt(profile)}\n\n${formatCityResolutionInstruction(cityDecision)}`;

  const contents: Content[] = messages.map((msg) => ({
    role: msg.role === "assistant" ? "model" : "user",
    parts: [{ text: msg.content }],
  }));

  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    const iterStart = Date.now();
    logChatStage(requestId, "gemini_request_start", { iteration, model });
    let stream: AsyncIterable<GeminiStreamChunk>;
    try {
      stream = await withTimeout(
        ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction,
            tools:
              functionDeclarations.length > 0
                ? [{ functionDeclarations }]
                : undefined,
          },
        }),
        geminiTimeoutMs,
        "Gemini request timed out.",
      );
    } catch (error) {
      const mapped = mapGeminiError(error);
      logChatStage(requestId, "gemini_request_error", {
        iteration,
        model,
        code: mapped.code,
        durationMs: Date.now() - iterStart,
      });
      onEvent({
        type: "error",
        message: redactSensitiveText(mapped.message),
      });
      onEvent({ type: "done" });
      return;
    }

    const modelParts: Part[] = [];
    const pendingFunctionCalls: FunctionCall[] = [];

    try {
      for await (const chunk of stream) {
        const candidateParts = chunk.candidates?.[0]?.content?.parts;
        if (Array.isArray(candidateParts) && candidateParts.length > 0) {
          for (const part of candidateParts) {
            modelParts.push(part);
            if (typeof part.text === "string" && !part.thought) {
              onEvent({ type: "text_delta", text: part.text });
            }
          }
        } else if (chunk.text) {
          onEvent({ type: "text_delta", text: chunk.text });
          modelParts.push({ text: chunk.text });
        }
        if (Array.isArray(chunk.functionCalls) && chunk.functionCalls.length > 0) {
          pendingFunctionCalls.push(...chunk.functionCalls);
        }
      }
    } catch (error) {
      const mapped = mapGeminiError(error);
      logChatStage(requestId, "gemini_stream_error", {
        iteration,
        model,
        code: mapped.code,
        durationMs: Date.now() - iterStart,
      });
      onEvent({
        type: "error",
        message: redactSensitiveText(mapped.message),
      });
      onEvent({ type: "done" });
      return;
    }

    logChatStage(requestId, "gemini_response_complete", {
      iteration,
      durationMs: Date.now() - iterStart,
      toolCalls: pendingFunctionCalls.length,
    });

    if (pendingFunctionCalls.length === 0) {
      onEvent({ type: "done" });
      return;
    }

    contents.push({
      role: "model",
      parts:
        modelParts.length > 0
          ? modelParts
          : pendingFunctionCalls.map((fc) => ({ functionCall: fc })),
    });

    const responseParts: Part[] = [];
    let projectedSubtotalDelta = 0;
    for (let idx = 0; idx < pendingFunctionCalls.length; idx += 1) {
      const fc = pendingFunctionCalls[idx];
      const toolName = fc.name ?? "unknown";
      const callId = fc.id ?? `${toolName}-${iteration}-${idx}`;
      const args =
        fc.args && typeof fc.args === "object"
          ? (fc.args as Record<string, unknown>)
          : {};

      onEvent({
        type: "tool_start",
        callId,
        tool: toolName,
        summary: summarizeToolStart(toolName),
      });

      const outcome = await executeGuardedTool({
        toolName,
        args,
        profile,
        latestUserText,
        cityDecision,
        userId,
        supabase,
        mcpSession,
        toolTimeoutMs,
        projectedSubtotalDelta,
        onCartSubtotalIncrease: (delta) => {
          projectedSubtotalDelta += delta;
        },
        onEvent,
      });

      onEvent({
        type: "tool_result",
        callId,
        tool: toolName,
        status: outcome.status,
        summary: outcome.summary,
        data: outcome.responsePayload,
      });

      if (isTerminalSearchOutcome(outcome.responsePayload.outcome)) {
        onEvent({ type: "text_delta", text: outcome.summary });
        onEvent({ type: "done" });
        return;
      }

      responseParts.push({
        functionResponse: {
          name: toolName,
          response: outcome.responsePayload,
        },
      });
    }

    contents.push({
      role: "user",
      parts: responseParts,
    });
  }

  onEvent({
    type: "error",
    message:
      "I reached the maximum number of steps for this request. Please refine your request and try again.",
  });
  onEvent({ type: "done" });
}
