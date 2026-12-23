import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

export type McpAuthContext = {
  supabase: SupabaseClient;
  user: User;
};

export class McpAuthenticationError extends Error {
  constructor(message = "A valid Supabase bearer access token is required.") {
    super(message);
    this.name = "McpAuthenticationError";
  }
}

export async function authenticateMcpRequest(
  request: Request,
): Promise<McpAuthContext> {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer ([^\s]+)$/i);
  if (!match) throw new McpAuthenticationError();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("Supabase server configuration is unavailable.");
  }

  const token = match[1];
  const supabase = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) throw new McpAuthenticationError();

  return { supabase, user: data.user };
}
