export type StreamEvent =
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

export async function consumeNdjsonStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        return;
      }

      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          onEvent(JSON.parse(trimmed) as StreamEvent);
        } catch {
          onEvent({
            type: "error",
            message: "Received an unreadable response chunk.",
          });
        }
      }
    }

    buffer += decoder.decode();
    const trailing = buffer.trim();
    if (trailing) {
      try {
        onEvent(JSON.parse(trailing) as StreamEvent);
      } catch {
        onEvent({
          type: "error",
          message: "Received an incomplete response.",
        });
      }
    }
  } finally {
    reader.releaseLock();
  }
}
