import type { User } from "@supabase/supabase-js";

export class ChatAuthError extends Error {
  readonly status: number;

  constructor(
    message = "Please log in to chat with Twiggy Genie.",
    status: number = 401,
  ) {
    super(message);
    this.name = "ChatAuthError";
    this.status = status;
  }
}

export type SupabaseAuthLike = {
  auth: {
    getUser(): Promise<{ data: { user: User | null }; error: unknown }>;
    getSession(): Promise<{
      data: { session: { access_token?: string } | null };
      error: unknown;
    }>;
  };
};

export async function requireAuthenticatedUserToken(
  supabase: SupabaseAuthLike,
): Promise<{ user: User; accessToken: string }> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new ChatAuthError();
  }

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  const accessToken = session?.access_token?.trim();
  if (sessionError || !accessToken) {
    throw new ChatAuthError("Your session has expired. Please log in again.", 401);
  }

  return { user, accessToken };
}
