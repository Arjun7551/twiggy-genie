BEGIN;

-- Forward fix for databases that already ran the original
-- 20260623000100_enforce_profile_commerce_constraints migration. Keep the
-- installed commerce RPCs, triggers, ownership and ACLs intact: normalize
-- authoritative profile and dish allergen arrays before those RPCs read them.

CREATE OR REPLACE FUNCTION public.normalize_commerce_allergen(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT pg_catalog.lower(
    pg_catalog.regexp_replace(
      COALESCE(p_value, ''),
      U&'^[\0009\000A\000B\000C\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+|[\0009\000A\000B\000C\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+$',
      '',
      'g'
    )
  );
$function$;

CREATE OR REPLACE FUNCTION public.normalize_commerce_allergens(p_values text[])
RETURNS text[]
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT ARRAY(
    SELECT public.normalize_commerce_allergen(value)
    FROM pg_catalog.unnest(COALESCE(p_values, '{}'::text[]))
      WITH ORDINALITY AS source(value, position)
    WHERE public.normalize_commerce_allergen(value) <> ''
    ORDER BY position
  );
$function$;

CREATE OR REPLACE FUNCTION public.normalize_commerce_allergens_on_row()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
BEGIN
  NEW.allergens := public.normalize_commerce_allergens(NEW.allergens);
  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.normalize_commerce_allergen(text) OWNER TO postgres;
ALTER FUNCTION public.normalize_commerce_allergens(text[]) OWNER TO postgres;
ALTER FUNCTION public.normalize_commerce_allergens_on_row() OWNER TO postgres;

REVOKE ALL PRIVILEGES ON FUNCTION public.normalize_commerce_allergen(text) FROM PUBLIC, anon, authenticated, service_role, authenticator;
REVOKE ALL PRIVILEGES ON FUNCTION public.normalize_commerce_allergens(text[]) FROM PUBLIC, anon, authenticated, service_role, authenticator;
REVOKE ALL PRIVILEGES ON FUNCTION public.normalize_commerce_allergens_on_row() FROM PUBLIC, anon, authenticated, service_role, authenticator;

CREATE TRIGGER normalize_profile_allergens_on_write
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.normalize_commerce_allergens_on_row();

CREATE TRIGGER normalize_dish_allergens_on_write
BEFORE INSERT OR UPDATE ON public.dishes
FOR EACH ROW EXECUTE FUNCTION public.normalize_commerce_allergens_on_row();

-- Canonicalize existing rows too, so the already-installed btrim-based
-- add/update and preview/order checks see the same values immediately.
UPDATE public.profiles AS p
SET allergens = public.normalize_commerce_allergens(p.allergens)
WHERE p.allergens IS DISTINCT FROM public.normalize_commerce_allergens(p.allergens);

UPDATE public.dishes AS d
SET allergens = public.normalize_commerce_allergens(d.allergens)
WHERE d.allergens IS DISTINCT FROM public.normalize_commerce_allergens(d.allergens);

COMMIT;
