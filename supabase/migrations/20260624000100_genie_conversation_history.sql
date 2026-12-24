BEGIN;

CREATE TABLE public.genie_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT genie_conversations_id_user_unique UNIQUE (id, user_id),
  CONSTRAINT genie_conversations_title_length CHECK (title IS NULL OR pg_catalog.char_length(title) <= 200)
);

CREATE INDEX genie_conversations_user_updated_idx
  ON public.genie_conversations (user_id, updated_at DESC, id DESC);

CREATE TABLE public.genie_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.genie_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL CHECK (pg_catalog.char_length(content) BETWEEN 1 AND 20000),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (pg_catalog.jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT genie_messages_conversation_user_fk
    FOREIGN KEY (conversation_id, user_id)
    REFERENCES public.genie_conversations(id, user_id) ON DELETE CASCADE
);

CREATE INDEX genie_messages_conversation_created_idx
  ON public.genie_messages (conversation_id, created_at, id);

ALTER TABLE public.genie_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.genie_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.genie_conversations FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.genie_messages FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT ON TABLE public.genie_conversations TO authenticated;
GRANT SELECT, INSERT ON TABLE public.genie_messages TO authenticated;

CREATE POLICY genie_conversations_select_own
  ON public.genie_conversations FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY genie_conversations_insert_own
  ON public.genie_conversations FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY genie_messages_select_own
  ON public.genie_messages FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.genie_conversations AS c
      WHERE c.id = genie_messages.conversation_id AND c.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY genie_messages_insert_own
  ON public.genie_messages FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.genie_conversations AS c
      WHERE c.id = genie_messages.conversation_id AND c.user_id = (SELECT auth.uid())
    )
  );

CREATE OR REPLACE FUNCTION public.touch_genie_conversation_after_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
BEGIN
  IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
  END IF;
  UPDATE public.genie_conversations AS c
  SET updated_at = pg_catalog.clock_timestamp()
  WHERE c.id = NEW.conversation_id AND c.user_id = NEW.user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found.' USING ERRCODE = 'P0002';
  END IF;
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.touch_genie_conversation_after_message() OWNER TO postgres;
REVOKE ALL PRIVILEGES ON FUNCTION public.touch_genie_conversation_after_message() FROM PUBLIC, anon, authenticated, service_role, authenticator;

CREATE TRIGGER touch_genie_conversation_after_message
AFTER INSERT ON public.genie_messages
FOR EACH ROW EXECUTE FUNCTION public.touch_genie_conversation_after_message();

COMMIT;
