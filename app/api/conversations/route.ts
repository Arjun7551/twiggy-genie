import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { conversationStorageFailure } from "@/lib/ai/conversation-errors";

function storageFailureResponse(operation: "load" | "create", cause: unknown) {
  const failure = conversationStorageFailure(cause);
  if (failure.diagnostic) {
    console.error(`Conversation ${operation} failed (${failure.diagnostic}).`);
  }
  return NextResponse.json(failure, { status: failure.status, headers: { "Cache-Control": "no-store" } });
}

export async function GET() {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Please log in to view conversation history." }, { status: 401 });
    }
    const { data: conversation, error: conversationError } = await supabase
      .from("genie_conversations")
      .select("id,created_at,updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (conversationError) throw conversationError;
    if (!conversation) {
      return NextResponse.json({ conversation: null, messages: [] }, { headers: { "Cache-Control": "no-store" } });
    }
    const { data: recentMessages, error: messagesError } = await supabase
      .from("genie_messages")
      .select("id,role,content,metadata,created_at")
      .eq("conversation_id", conversation.id)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(100);
    if (messagesError) throw messagesError;
    return NextResponse.json({ conversation, messages: (recentMessages ?? []).reverse() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return storageFailureResponse("load", error);
  }
}

export async function POST() {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Please log in to start a conversation." }, { status: 401 });
    }
    const { data: conversation, error } = await supabase
      .from("genie_conversations")
      .insert({ user_id: user.id })
      .select("id,created_at,updated_at")
      .single();
    if (error || !conversation) throw error ?? new Error("Conversation was not created.");
    return NextResponse.json({ conversation, messages: [] }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return storageFailureResponse("create", error);
  }
}
