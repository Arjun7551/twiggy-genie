const MISSING_CONVERSATION_TABLE_CODES = new Set(["42P01", "PGRST205"]);

export type ConversationStorageFailure = {
  status: 503;
  error: string;
  diagnostic?: string;
};

export function conversationStorageFailure(
  cause: unknown,
  isDevelopment = process.env.NODE_ENV !== "production",
): ConversationStorageFailure {
  const code =
    cause && typeof cause === "object" && "code" in cause && typeof cause.code === "string"
      ? cause.code
      : null;

  let error = "Conversation storage is unavailable. Please try again later.";
  if (code && MISSING_CONVERSATION_TABLE_CODES.has(code)) {
    error = "Conversation storage is not configured. Apply supabase/migrations/20260624000100_genie_conversation_history.sql, then retry.";
  } else if (code === "42501") {
    error = "Conversation storage is blocked by database permissions. Verify the conversation table grants and RLS policies.";
  }

  return {
    status: 503,
    error,
    ...(isDevelopment && code ? { diagnostic: `Supabase error code: ${code}` } : {}),
  };
}
