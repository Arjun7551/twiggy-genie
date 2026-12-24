import { NextRequest, NextResponse } from "next/server";
import {
  MAX_HISTORY_MESSAGES,
  MAX_MESSAGE_CHARS,
  redactSensitiveText,
  runGenieChatTurn,
  type ChatStreamEvent,
} from "@/lib/ai/chat-orchestrator";
import { normalizeAllergens, type UserProfileConstraints } from "@/lib/ai/constraints";
import { PersistentChatRequestSchema } from "@/lib/ai/conversation-contract";
import { createGeminiClient, GeminiConfigError } from "@/lib/ai/gemini";
import { McpBridgeError, openMcpBridge } from "@/lib/ai/mcp-bridge";
import { ChatAuthError } from "@/lib/ai/auth";
import { getAuthenticatedChatContext } from "@/lib/ai/server-auth";

type SavedMetadata = {
  traces: Array<{ callId: string; tool: string; status: "ok" | "blocked" | "error"; summary: string }>;
  restaurants: Array<Record<string, unknown>>;
  dishes: Array<Record<string, unknown>>;
  isError?: boolean;
};

function toSavedMetadata(events: ChatStreamEvent[]): SavedMetadata {
  const traces: SavedMetadata["traces"] = [];
  let restaurants: SavedMetadata["restaurants"] = [];
  let dishes: SavedMetadata["dishes"] = [];
  let isError = false;
  for (const event of events) {
    if (event.type === "error") isError = true;
    if (event.type !== "tool_result") continue;
    traces.push({ callId: event.callId, tool: event.tool, status: event.status, summary: event.summary.slice(0, 500) });
    if (event.status === "ok" && event.tool === "search_restaurants" && Array.isArray(event.data?.restaurants)) {
      restaurants = event.data.restaurants.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object")).slice(0, 20);
    }
    if (event.status === "ok" && event.tool === "get_menu" && Array.isArray(event.data?.dishes)) {
      dishes = event.data.dishes.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object")).slice(0, 30);
    }
  }
  return { traces: traces.slice(-30), restaurants, dishes, ...(isError ? { isError: true } : {}) };
}

export async function POST(request: NextRequest) {
  const requestId = crypto.randomUUID().slice(0, 8);
  try {
    const { supabase, user, accessToken } = await getAuthenticatedChatContext();
    const body = await request.json().catch(() => null);
    const parsed = PersistentChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid chat request." }, { status: 400 });
    }
    const { conversationId, message } = parsed.data;
    const safeMessage = redactSensitiveText(message);

    const { data: conversation, error: conversationError } = await supabase
      .from("genie_conversations")
      .select("id")
      .eq("id", conversationId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (conversationError) throw conversationError;
    if (!conversation) return NextResponse.json({ error: "Conversation not found." }, { status: 404 });

    const { data: profileRow, error: profileError } = await supabase
      .from("profiles")
      .select("full_name,diet,allergens,city,budget,delivery_address")
      .eq("id", user.id)
      .single();
    if (profileError || !profileRow) {
      return NextResponse.json({ error: "Could not load your profile preferences." }, { status: 400 });
    }
    const profile: UserProfileConstraints = {
      fullName: profileRow.full_name ?? null,
      diet: profileRow.diet ?? "veg",
      allergens: normalizeAllergens(profileRow.allergens),
      city: profileRow.city ?? null,
      budget: profileRow.budget === null || profileRow.budget === undefined ? null : Number(profileRow.budget),
      deliveryAddress: profileRow.delivery_address ?? null,
    };

    const { data: priorRows, error: historyError } = await supabase
      .from("genie_messages")
      .select("role,content")
      .eq("conversation_id", conversationId)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(MAX_HISTORY_MESSAGES - 1);
    if (historyError) throw historyError;

    const { error: userMessageError } = await supabase.from("genie_messages").insert({
      conversation_id: conversationId,
      user_id: user.id,
      role: "user",
      content: safeMessage.slice(0, MAX_MESSAGE_CHARS),
      metadata: {},
    });
    if (userMessageError) throw userMessageError;

    const history = (priorRows ?? []).reverse().map((row) => ({ role: row.role as "user" | "assistant", content: row.content }));
    let setupError: string | null = null;
    let ai: ReturnType<typeof createGeminiClient>["ai"] | null = null;
    let model = "";
    let mcpSession: Awaited<ReturnType<typeof openMcpBridge>> | null = null;
    try {
      const client = createGeminiClient();
      ai = client.ai;
      model = client.model;
      mcpSession = await openMcpBridge({ mcpUrl: new URL("/mcp", request.url).toString(), accessToken });
    } catch (error) {
      setupError = error instanceof McpBridgeError || error instanceof GeminiConfigError
        ? error.message
        : "Twiggy Genie could not connect to its services. Please try again.";
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const collected: ChatStreamEvent[] = [];
        let assistantContent = "";
        const emit = (event: ChatStreamEvent) => {
          collected.push(event);
          if (event.type === "text_delta") assistantContent += event.text;
          if (event.type === "error" && !assistantContent) assistantContent = event.message;
          if (event.type !== "done") controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };
        try {
          if (setupError || !ai || !mcpSession) {
            const safeMessage = redactSensitiveText(setupError ?? "Twiggy Genie is temporarily unavailable.");
            assistantContent = safeMessage;
            emit({ type: "error", message: safeMessage });
          } else {
            await runGenieChatTurn({
              messages: [...history, { role: "user", content: safeMessage }],
              profile,
              userId: user.id,
              requestId,
              supabase,
              mcpSession,
              ai,
              model,
              onEvent: emit,
            });
          }
        } catch (error) {
          const safeMessage = redactSensitiveText(error instanceof Error ? error.message : "Chat stream encountered an unexpected error.");
          emit({ type: "error", message: safeMessage });
          assistantContent ||= safeMessage;
        } finally {
          await mcpSession?.close().catch(() => undefined);
          try {
            const { error: assistantMessageError } = await supabase.from("genie_messages").insert({
              conversation_id: conversationId,
              user_id: user.id,
              role: "assistant",
              content: assistantContent.trim().slice(0, 20_000) || "I could not complete that response. Please try again.",
              metadata: toSavedMetadata(collected),
            });
            if (assistantMessageError) throw assistantMessageError;
          } catch {
            controller.enqueue(encoder.encode(`${JSON.stringify({ type: "error", message: "Your prompt was saved, but this reply could not be saved to conversation history." })}\n`));
          }
          controller.enqueue(encoder.encode('{"type":"done"}\n'));
          controller.close();
        }
      },
      async cancel() {
        await mcpSession?.close().catch(() => undefined);
      },
    });
    return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ChatAuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("Chat route error:", error);
    return NextResponse.json({ error: "Unable to process chat request." }, { status: 500 });
  }
}
