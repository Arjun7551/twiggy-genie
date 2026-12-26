"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { genieComposerPlaceholder } from "@/lib/ai/city-resolution";
import { hydrateConversationMessages } from "@/lib/ai/conversation-contract";
import { filterDishesForProfile } from "@/lib/ai/constraints";
import { consumeNdjsonStream } from "@/lib/ai/stream-client";
import {
  DishCard,
  OrderPreviewCard,
  RestaurantCard,
} from "./commerce-cards";
import {
  FlameIcon,
  LeafIcon,
  SendIcon,
  SparklesIcon,
  UtensilsIcon,
} from "./icons";
import { MirchiJin } from "./mirchi-jin";
import { ToolTraceList } from "./tool-trace";
import { AssistantMarkdown } from "./assistant-markdown";
import type {
  ChatUiMessage,
  DishCardData,
  OrderPreviewData,
  RestaurantCardData,
  ToolTraceItem,
  UserProfileSummary,
} from "./types";

const STARTER_PROMPTS = [
  {
    text: "Find top-rated open restaurants near me",
    icon: UtensilsIcon,
    accent: "text-terracotta bg-terracotta/15",
  },
  {
    text: "Show me options under ₹300 that fit my diet",
    icon: LeafIcon,
    accent: "text-forest bg-sage",
  },
  {
    text: "Something spicy and comforting for dinner",
    icon: FlameIcon,
    accent: "text-saffron bg-saffron/20",
  },
  {
    text: "Surprise me with a great meal",
    icon: SparklesIcon,
    accent: "text-terracotta bg-saffron/20",
  },
];

function conversationApiError(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object") return fallback;
  const response = data as { error?: unknown; diagnostic?: unknown };
  const message = typeof response.error === "string" ? response.error : fallback;
  return typeof response.diagnostic === "string" && response.diagnostic.length > 0
    ? `${message} (${response.diagnostic})`
    : message;
}

export function ChatPanel({
  profile,
  addingDishId,
  placingOrder,
  placeError,
  onAddDish,
  onCartUpdated,
  onPreviewReceived,
  onConfirmOrder,
}: {
  profile: UserProfileSummary;
  addingDishId: string | null;
  placingOrder: boolean;
  placeError: string | null;
  onAddDish: (dish: DishCardData) => Promise<void>;
  onCartUpdated: () => void;
  onPreviewReceived: (preview: OrderPreviewData) => void;
  onConfirmOrder: (confirmationId: string, highValueConfirmationId: string | null) => void;
}) {
  const [messages, setMessages] = useState<ChatUiMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversationLoading, setConversationLoading] = useState(true);
  const [conversationError, setConversationError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const sendLockRef = useRef(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const nextIdRef = useRef(0);

  const loadConversation = useCallback(async () => {
    try {
      const response = await fetch("/api/conversations", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(conversationApiError(data, "Could not load conversation history."));
      setConversationId(typeof data.conversation?.id === "string" ? data.conversation.id : null);
      setMessages(hydrateConversationMessages(Array.isArray(data.messages) ? data.messages : []) as ChatUiMessage[]);
    } catch (error) {
      setConversationError(error instanceof Error ? error.message : "Your conversation history could not be loaded. Please retry.");
    } finally {
      setConversationLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadConversation(), 0);
    return () => window.clearTimeout(timer);
  }, [loadConversation]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming]);

  async function sendMessage(textToSend: string) {
    const trimmed = textToSend.trim();
    if (!trimmed || isStreaming || sendLockRef.current || conversationLoading || conversationError) return;
    sendLockRef.current = true;

    let activeConversationId = conversationId;
    if (!activeConversationId) {
      try {
        const createResponse = await fetch("/api/conversations", { method: "POST" });
        const created = await createResponse.json();
        if (!createResponse.ok || typeof created.conversation?.id !== "string") {
          throw new Error(conversationApiError(created, "Could not start a conversation."));
        }
        activeConversationId = created.conversation.id;
        setConversationId(activeConversationId);
      } catch (error) {
        setBannerError(error instanceof Error ? error.message : "Could not start a conversation.");
        return;
      }
    }

    setBannerError(null);
    nextIdRef.current += 1;
    const userMessage: ChatUiMessage = {
      id: `user-${nextIdRef.current}`,
      role: "user",
      content: trimmed,
    };
    nextIdRef.current += 1;
    const assistantId = `assistant-${nextIdRef.current}`;
    const assistantPlaceholder: ChatUiMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      traces: [],
      restaurants: [],
      dishes: [],
      isStreaming: true,
    };

    setMessages((prev) => [...prev, userMessage, assistantPlaceholder]);
    setInput("");
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: activeConversationId, message: trimmed }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errBody = await response.json().catch(() => null);
        throw new Error(
          errBody?.error || "Could not reach Twiggy Genie. Please try again.",
        );
      }

      await consumeNdjsonStream(
        response.body,
        (event) => {
          if (event.type === "text_delta") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: m.content + event.text }
                  : m,
              ),
            );
          } else if (event.type === "tool_start") {
            const newTrace: ToolTraceItem = {
              callId: event.callId,
              tool: event.tool,
              status: "running",
              summary: event.summary,
            };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, traces: [...(m.traces ?? []), newTrace] }
                  : m,
              ),
            );
          } else if (event.type === "tool_result") {
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;

                const updatedTraces = (m.traces ?? []).map((t) =>
                  t.callId === event.callId
                    ? {
                        ...t,
                        status: event.status,
                        summary: event.summary,
                        data: event.data,
                      }
                    : t,
                );

                let restaurants = m.restaurants ?? [];
                let dishes = m.dishes ?? [];

                if (
                  event.status === "ok" &&
                  event.tool === "search_restaurants" &&
                  Array.isArray(event.data?.restaurants)
                ) {
                  restaurants = (
                    event.data.restaurants as RestaurantCardData[]
                  ).slice(0, 6);
                }

                if (
                  event.status === "ok" &&
                  event.tool === "get_menu" &&
                  Array.isArray(event.data?.dishes)
                ) {
                  dishes = (event.data.dishes as DishCardData[]).slice(0, 8);
                }

                return { ...m, traces: updatedTraces, restaurants, dishes };
              }),
            );
          } else if (event.type === "cart_updated") {
            onCartUpdated();
          } else if (event.type === "order_preview") {
            const preview = event.preview as OrderPreviewData;
            onPreviewReceived(preview);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, preview } : m,
              ),
            );
          } else if (event.type === "error") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: m.content || event.message,
                      isError: true,
                      isStreaming: false,
                    }
                  : m,
              ),
            );
          } else if (event.type === "done") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, isStreaming: false } : m,
              ),
            );
          }
        },
        controller.signal,
      );

      // Ensure streaming flag clears even if stream closed without explicit done.
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId ? { ...m, isStreaming: false } : m,
        ),
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: m.content || "Stopped generating response.",
                  isStreaming: false,
                }
              : m,
          ),
        );
      } else {
        const msg =
          error instanceof Error
            ? error.message
            : "Something went wrong. Please try again.";
        setBannerError(msg);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: msg, isError: true, isStreaming: false }
              : m,
          ),
        );
      }
    } finally {
      sendLockRef.current = false;
      setIsStreaming(false);
      abortRef.current = null;
    }
  }

  async function startNewConversation() {
    if (isStreaming || conversationLoading) return;
    setConversationLoading(true);
    setConversationError(null);
    try {
      const response = await fetch("/api/conversations", { method: "POST" });
      const data = await response.json();
      if (!response.ok || typeof data.conversation?.id !== "string") {
        throw new Error(conversationApiError(data, "Could not start a new conversation."));
      }
      setConversationId(data.conversation.id);
      setMessages([]);
      setBannerError(null);
      nextIdRef.current = 0;
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : "Could not start a new conversation.");
    } finally {
      setConversationLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  }

  return (
    <section
      aria-label="Twiggy Genie Conversation"
      className="flex h-full min-h-[560px] flex-col overflow-hidden rounded-3xl border border-forest/15 bg-surface shadow-md"
    >
      <header className="flex items-center justify-between border-b border-forest/10 bg-ivory/50 px-4 py-2.5 sm:px-6">
        <span className="text-xs font-semibold text-forest/65">
          {conversationLoading ? "Loading conversation..." : "Your Genie conversation"}
        </span>
        <button
          type="button"
          onClick={() => void startNewConversation()}
          disabled={conversationLoading || isStreaming}
          className="rounded-full border border-forest/15 bg-surface px-3 py-1.5 text-xs font-semibold text-forest transition-colors hover:border-terracotta hover:text-terracotta disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
        >
          New chat
        </button>
      </header>
      {/* Message thread */}
      <div
        className="flex-1 overflow-y-auto px-4 py-5 sm:px-6"
        aria-live="polite"
      >
        {conversationLoading ? (
          <div role="status" className="flex min-h-48 items-center justify-center gap-3 text-sm font-medium text-forest/70">
            <MirchiJin mood="thinking" size="md" animate />
            Restoring your conversation...
          </div>
        ) : conversationError ? (
          <div role="alert" className="mx-auto mt-10 max-w-md rounded-2xl border border-terracotta/30 bg-terracotta/10 p-5 text-center text-sm text-forest">
            <p>{conversationError}</p>
            {/log in|session expired/i.test(conversationError) && <Link href="/login" className="mt-2 inline-block font-bold text-terracotta underline">Log in again</Link>}
            <button type="button" onClick={() => { setConversationLoading(true); setConversationError(null); void loadConversation(); }} className="mt-3 rounded-xl bg-saffron px-4 py-2 text-xs font-bold text-forest">Retry</button>
          </div>
        ) : messages.length === 0 ? (
          <div className="space-y-6">
            {/* Vibrant editorial hero card inspired by food-culture art direction */}
            <div className="relative overflow-hidden rounded-3xl border border-terracotta/25 bg-gradient-to-br from-ivory via-saffron/15 to-terracotta/20 p-6 sm:p-8">
              {/* Decorative wave accents */}
              <div
                className="pointer-events-none absolute -bottom-10 -left-10 h-36 w-52 rounded-full bg-terracotta/25 blur-xl"
                aria-hidden="true"
              />
              <div
                className="pointer-events-none absolute -top-10 right-6 h-40 w-40 rounded-full bg-saffron/25 blur-xl"
                aria-hidden="true"
              />

              <div className="relative grid items-center gap-6 sm:grid-cols-[1.2fr_0.8fr]">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-terracotta px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-surface shadow-sm">
                    <SparklesIcon size={11} />
                    Mirchi-Jin Live
                  </span>

                  <h1 className="mt-4 font-display text-4xl font-extrabold leading-[1.05] tracking-tight text-forest sm:text-5xl">
                    Cravings,{" "}
                    <span className="text-terracotta">sorted!</span>
                  </h1>

                  <p className="mt-3 text-sm leading-relaxed text-forest/85">
                    Hi{profile.fullName ? ` ${profile.fullName}` : ""}! I&apos;m{" "}
                    <strong className="font-bold text-forest">Mirchi-Jin</strong>
                    , your personal food genie in{" "}
                    <strong className="font-bold text-forest">
                      {profile.city || "your city"}
                    </strong>
                    . I&apos;ll filter menus for{" "}
                    <span className="font-semibold capitalize text-forest">
                      {profile.diet}
                    </span>
                    {profile.allergens.length > 0
                      ? ` and avoid ${profile.allergens.join(", ")}`
                      : ""}
                    .
                  </p>
                </div>

                <div className="flex justify-center">
                  <MirchiJin
                    mood="welcome"
                    size="xl"
                    animate
                    label="Mirchi-Jin, the red chilli genie mascot"
                  />
                </div>
              </div>
            </div>

            {/* Starter prompts */}
            <div className="grid gap-2.5 sm:grid-cols-2">
              {STARTER_PROMPTS.map(({ text, icon: Icon, accent }) => (
                <button
                  key={text}
                  type="button"
                  onClick={() => void sendMessage(text)}
                  className="flex items-center gap-3 rounded-2xl border border-forest/15 bg-ivory/80 p-3.5 text-left text-xs font-semibold text-forest transition-all hover:-translate-y-0.5 hover:border-terracotta hover:bg-surface hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                >
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${accent}`}
                  >
                    <Icon size={16} />
                  </span>
                  <span className="leading-snug">{text}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {messages.map((msg) => {
              if (msg.role === "user") {
                return (
                  <div key={msg.id} className="genie-enter flex justify-end">
                    <div className="max-w-[82%] rounded-2xl rounded-br-sm border border-terracotta/30 bg-terracotta/15 px-4 py-3 text-sm font-medium leading-relaxed text-forest shadow-sm">
                      {msg.content}
                    </div>
                  </div>
                );
              }
              const visibleDishes = filterDishesForProfile(msg.dishes ?? [], profile);

              return (
                <div
                  key={msg.id}
                  className="genie-enter flex items-start gap-3"
                >
                  <div className="mt-0.5 shrink-0 rounded-full border border-saffron/40 bg-ivory p-1 shadow-sm">
                    <MirchiJin
                      mood={msg.isStreaming ? "thinking" : "clarify"}
                      size="sm"
                    />
                  </div>

                  <div
                    className={`min-w-0 flex-1 rounded-2xl rounded-tl-sm border p-4 shadow-sm ${
                      msg.isError
                        ? "border-terracotta bg-terracotta/10 text-forest"
                        : "border-forest/15 bg-ivory/50 text-forest"
                    }`}
                  >
                    {msg.traces && msg.traces.length > 0 && (
                      <ToolTraceList traces={msg.traces} />
                    )}

                    {msg.content ? (
                      <AssistantMarkdown content={msg.content} />
                    ) : msg.isStreaming ? (
                      <p className="text-xs font-semibold text-terracotta">
                        Mirchi-Jin is checking restaurants and menus...
                      </p>
                    ) : null}

                    {msg.restaurants && msg.restaurants.length > 0 && (
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        {msg.restaurants.map((rest) => (
                          <RestaurantCard
                            key={rest.id}
                            restaurant={rest}
                            onSelect={(r) =>
                              void sendMessage(
                                `Show me the menu for ${r.name} (${r.id})`,
                              )
                            }
                          />
                        ))}
                      </div>
                    )}

                    {visibleDishes.length > 0 && (
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        {visibleDishes.map((dish) => (
                          <DishCard
                            key={dish.id}
                            dish={dish}
                            adding={addingDishId === dish.id}
                            disabled={isStreaming}
                            onAdd={(dishToAdd) => void onAddDish(dishToAdd)}
                          />
                        ))}
                      </div>
                    )}

                    {msg.preview && (
                      <div className="mt-4 max-w-md">
                        <OrderPreviewCard
                          preview={msg.preview}
                          onConfirm={onConfirmOrder}
                          placing={placingOrder}
                          error={placeError}
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={scrollEndRef} />
          </div>
        )}
      </div>

      {/* Error banner */}
      {bannerError && (
        <div
          role="alert"
          className="mx-4 mb-2 flex items-center justify-between rounded-xl border border-terracotta bg-terracotta/15 px-3.5 py-2 text-xs font-medium text-forest sm:mx-6"
        >
          <span>
            {bannerError}
            {/log in|sign in|session expired/i.test(bannerError) ? (
              <>
                {" "}
                <Link href="/login" className="font-bold text-terracotta underline">
                  Sign in
                </Link>
              </>
            ) : null}
          </span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="ml-3 font-bold text-terracotta hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="border-t border-forest/10 bg-ivory/80 p-3.5 sm:px-5"
      >
        <div className="flex items-end gap-2.5 rounded-2xl border border-forest/20 bg-surface p-2 shadow-sm focus-within:border-terracotta focus-within:ring-2 focus-within:ring-saffron/40">
          <label htmlFor="genie-chat-input" className="sr-only">
            Ask Twiggy Genie what you want to eat
          </label>
          <textarea
            id="genie-chat-input"
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isStreaming || conversationLoading || Boolean(conversationError)}
            placeholder={genieComposerPlaceholder(profile.city)}
            className="max-h-32 flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-forest placeholder:text-forest/45 focus:outline-none disabled:opacity-60"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="shrink-0 rounded-xl bg-terracotta px-4 py-2 text-xs font-bold text-surface transition-opacity hover:opacity-90"
            >
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim() || conversationLoading || Boolean(conversationError)}
              aria-label="Send message"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-saffron px-4 py-2 text-xs font-bold text-forest shadow-sm transition-transform hover:brightness-95 active:scale-[0.97] disabled:opacity-45"
            >
              <span>Send</span>
              <SendIcon size={13} />
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
