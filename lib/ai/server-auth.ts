import { createClient } from "@/lib/supabase/server";
import { requireAuthenticatedUserToken } from "@/lib/ai/auth";

export async function getAuthenticatedChatContext() {
  const supabase = await createClient();
  const { user, accessToken } = await requireAuthenticatedUserToken(supabase);
  return { supabase, user, accessToken };
}
