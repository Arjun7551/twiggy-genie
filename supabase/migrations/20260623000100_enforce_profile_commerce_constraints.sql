BEGIN;

-- Enforce profile diet, allergen, and budget constraints inside the cart
-- mutation RPCs and again at preview/order insertion. This covers old cart
-- contents and profile changes made after an item was added.
-- Lock order: advisory lock -> cart -> cart_items -> dishes -> restaurants -> profile.

-- Keep database enforcement aligned with the application: blank or NULL diet
-- means vegetarian, and unknown diets or dish classifications are rejected.
CREATE OR REPLACE FUNCTION public.profile_diet_allows_dish(
  p_diet text,
  p_veg_type text,
  p_jain_friendly boolean
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  WITH normalized AS (
    SELECT
      COALESCE(
        NULLIF(pg_catalog.replace(pg_catalog.lower(diet_text), '-', ''), ''),
        'veg'
      ) AS diet,
      pg_catalog.replace(pg_catalog.lower(veg_type_text), '-', '') AS veg_type
    FROM (
      SELECT
        pg_catalog.regexp_replace(
          COALESCE(p_diet, ''),
          U&'^[\0009\000A\000B\000C\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+|[\0009\000A\000B\000C\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+$',
          '',
          'g'
        ) AS diet_text,
        pg_catalog.regexp_replace(
          COALESCE(p_veg_type, ''),
          U&'^[\0009\000A\000B\000C\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+|[\0009\000A\000B\000C\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+$',
          '',
          'g'
        ) AS veg_type_text
    ) AS trimmed
  )
  SELECT normalized.diet IN ('veg', 'eggetarian', 'jain', 'nonveg')
     AND normalized.veg_type IN ('veg', 'egg', 'nonveg')
     AND CASE normalized.diet
       WHEN 'veg' THEN normalized.veg_type = 'veg'
       WHEN 'eggetarian' THEN normalized.veg_type IN ('veg', 'egg')
       WHEN 'jain' THEN normalized.veg_type = 'veg' AND COALESCE(p_jain_friendly, false)
       WHEN 'nonveg' THEN normalized.veg_type IN ('veg', 'egg', 'nonveg')
       ELSE false
     END
  FROM normalized;
$function$;

ALTER FUNCTION public.profile_diet_allows_dish(text, text, boolean) OWNER TO postgres;
REVOKE ALL PRIVILEGES ON FUNCTION public.profile_diet_allows_dish(text, text, boolean) FROM PUBLIC, anon, authenticated, service_role, authenticator;

-- Match JavaScript String.trim().toLowerCase() for allergen values. Keep
-- unknown labels intact after normalization so they still participate in an
-- exact comparison instead of being silently discarded.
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

ALTER FUNCTION public.normalize_commerce_allergen(text) OWNER TO postgres;
REVOKE ALL PRIVILEGES ON FUNCTION public.normalize_commerce_allergen(text) FROM PUBLIC, anon, authenticated, service_role, authenticator;

CREATE OR REPLACE FUNCTION public.add_cart_item(
  p_dish_id text,
  p_quantity integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_cart_id uuid;
  v_dish public.dishes%ROWTYPE;
  v_restaurant public.restaurants%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_item public.cart_items%ROWTYPE;
  v_created boolean := false;
  v_new_quantity integer;
  v_existing_restaurant_id text;
  v_existing_count bigint;
  v_existing_dish_count bigint;
  v_current_subtotal numeric := 0;
  v_projected_subtotal numeric := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_dish_id IS NULL OR pg_catalog.btrim(p_dish_id) = '' THEN
    RAISE EXCEPTION 'Valid dishId and quantity (1-20) are required.' USING ERRCODE = '22023';
  END IF;
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 20 THEN
    RAISE EXCEPTION 'Valid dishId and quantity (1-20) are required.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 781923));

  SELECT c.id INTO v_cart_id
  FROM public.carts AS c
  WHERE c.user_id = v_user_id AND c.status = 'active'
  FOR UPDATE;

  IF v_cart_id IS NULL THEN
    INSERT INTO public.carts (user_id)
    VALUES (v_user_id)
    ON CONFLICT (user_id) WHERE status = 'active' DO NOTHING;

    SELECT c.id INTO v_cart_id
    FROM public.carts AS c
    WHERE c.user_id = v_user_id AND c.status = 'active'
    FOR UPDATE;
  END IF;
  IF v_cart_id IS NULL THEN
    RAISE EXCEPTION 'Could not create an active cart.' USING ERRCODE = '40001';
  END IF;

  PERFORM ci.id
  FROM public.cart_items AS ci
  WHERE ci.cart_id = v_cart_id
  ORDER BY ci.id
  FOR UPDATE;

  PERFORM d.id
  FROM public.dishes AS d
  WHERE d.id = p_dish_id
     OR d.id IN (SELECT ci.dish_id FROM public.cart_items AS ci WHERE ci.cart_id = v_cart_id)
  ORDER BY d.id
  FOR SHARE;

  SELECT d.* INTO v_dish
  FROM public.dishes AS d
  WHERE d.id = p_dish_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dish not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM r.id
  FROM public.restaurants AS r
  WHERE r.id = v_dish.restaurant_id
     OR r.id IN (
       SELECT d.restaurant_id
       FROM public.cart_items AS ci
       JOIN public.dishes AS d ON d.id = ci.dish_id
       WHERE ci.cart_id = v_cart_id
     )
  ORDER BY r.id
  FOR SHARE;

  SELECT r.* INTO v_restaurant
  FROM public.restaurants AS r
  WHERE r.id = v_dish.restaurant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_restaurant.is_open IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'This restaurant is currently closed.' USING ERRCODE = 'P0001';
  END IF;

  SELECT p.* INTO v_profile
  FROM public.profiles AS p
  WHERE p.id = v_user_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.profile_diet_allows_dish(v_profile.diet, v_dish.veg_type, v_dish.jain_friendly) THEN
    RAISE EXCEPTION 'This dish is not compatible with your dietary preference or has an unknown classification.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(COALESCE(v_dish.allergens, '{}'::text[])) AS da(val)
    JOIN pg_catalog.unnest(COALESCE(v_profile.allergens, '{}'::text[])) AS ua(val)
      ON public.normalize_commerce_allergen(da.val) = public.normalize_commerce_allergen(ua.val)
    WHERE public.normalize_commerce_allergen(da.val) <> ''
  ) THEN
    RAISE EXCEPTION 'This dish contains an allergen listed in your profile.' USING ERRCODE = 'P0001';
  END IF;

  SELECT pg_catalog.count(*), pg_catalog.count(d.id)
  INTO v_existing_count, v_existing_dish_count
  FROM public.cart_items AS ci
  LEFT JOIN public.dishes AS d ON d.id = ci.dish_id
  WHERE ci.cart_id = v_cart_id;
  IF v_existing_count <> v_existing_dish_count THEN
    RAISE EXCEPTION 'Some cart dishes are no longer available.' USING ERRCODE = 'P0001';
  END IF;
  SELECT d.restaurant_id INTO v_existing_restaurant_id
  FROM public.cart_items AS ci
  JOIN public.dishes AS d ON d.id = ci.dish_id
  WHERE ci.cart_id = v_cart_id AND d.restaurant_id <> v_dish.restaurant_id;
  IF FOUND THEN
    RAISE EXCEPTION 'Your cart already contains items from another restaurant. Clear your cart before switching restaurants.' USING ERRCODE = 'P0001';
  END IF;

  IF v_profile.budget IS NOT NULL THEN
    SELECT COALESCE(pg_catalog.sum(d.price * ci.quantity), 0)
    INTO v_current_subtotal
    FROM public.cart_items AS ci
    JOIN public.dishes AS d ON d.id = ci.dish_id
    WHERE ci.cart_id = v_cart_id;

    v_projected_subtotal := v_current_subtotal + (v_dish.price * p_quantity);
    IF v_projected_subtotal > v_profile.budget THEN
      RAISE EXCEPTION 'Adding this item exceeds your maximum order budget.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  SELECT ci.* INTO v_item
  FROM public.cart_items AS ci
  WHERE ci.cart_id = v_cart_id AND ci.dish_id = v_dish.id
  FOR UPDATE;

  IF FOUND THEN
    v_new_quantity := v_item.quantity + p_quantity;
    IF v_new_quantity > 20 THEN
      RAISE EXCEPTION 'Maximum quantity per dish is 20.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.cart_items AS ci
    SET quantity = v_new_quantity, updated_at = pg_catalog.clock_timestamp()
    WHERE ci.id = v_item.id
    RETURNING ci.* INTO v_item;
  ELSE
    INSERT INTO public.cart_items (cart_id, dish_id, quantity)
    VALUES (v_cart_id, v_dish.id, p_quantity)
    RETURNING * INTO v_item;
    v_created := true;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'message', 'Item added to cart successfully.',
    'cartId', v_cart_id,
    'created', v_created,
    'restaurant', v_restaurant.name,
    'item', pg_catalog.to_jsonb(v_item) || pg_catalog.jsonb_build_object(
      'dishName', v_dish.name,
      'unitPrice', v_dish.price
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_cart_item_quantity(
  p_cart_item_id uuid,
  p_quantity integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_cart_id uuid;
  v_item public.cart_items%ROWTYPE;
  v_dish public.dishes%ROWTYPE;
  v_restaurant public.restaurants%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_other_subtotal numeric := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_cart_item_id IS NULL OR p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 20 THEN
    RAISE EXCEPTION 'Valid cartItemId and quantity (1-20) are required.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 781923));

  SELECT c.id INTO v_cart_id
  FROM public.carts AS c
  WHERE c.user_id = v_user_id AND c.status = 'active'
  FOR UPDATE;
  IF v_cart_id IS NULL THEN
    RAISE EXCEPTION 'Active cart not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM ci.id
  FROM public.cart_items AS ci
  WHERE ci.cart_id = v_cart_id
  ORDER BY ci.id
  FOR UPDATE;
  SELECT ci.* INTO v_item
  FROM public.cart_items AS ci
  WHERE ci.id = p_cart_item_id AND ci.cart_id = v_cart_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cart item not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM d.id
  FROM public.dishes AS d
  WHERE d.id IN (SELECT ci.dish_id FROM public.cart_items AS ci WHERE ci.cart_id = v_cart_id)
  ORDER BY d.id
  FOR SHARE;
  SELECT d.* INTO v_dish FROM public.dishes AS d WHERE d.id = v_item.dish_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dish not found.' USING ERRCODE = 'P0002';
  END IF;
  PERFORM r.id
  FROM public.restaurants AS r
  WHERE r.id IN (
    SELECT d.restaurant_id
    FROM public.cart_items AS ci
    JOIN public.dishes AS d ON d.id = ci.dish_id
    WHERE ci.cart_id = v_cart_id
  )
  ORDER BY r.id
  FOR SHARE;
  SELECT r.* INTO v_restaurant FROM public.restaurants AS r WHERE r.id = v_dish.restaurant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_restaurant.is_open IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'This restaurant is currently closed.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.cart_items AS ci
    JOIN public.dishes AS d ON d.id = ci.dish_id
    WHERE ci.cart_id = v_cart_id AND d.restaurant_id <> v_dish.restaurant_id
  ) THEN
    RAISE EXCEPTION 'Your cart contains dishes from multiple restaurants.' USING ERRCODE = 'P0001';
  END IF;

  SELECT p.* INTO v_profile
  FROM public.profiles AS p
  WHERE p.id = v_user_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT public.profile_diet_allows_dish(v_profile.diet, v_dish.veg_type, v_dish.jain_friendly) THEN
    RAISE EXCEPTION 'This dish is not compatible with your dietary preference or has an unknown classification.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.unnest(COALESCE(v_dish.allergens, '{}'::text[])) AS da(val)
    JOIN pg_catalog.unnest(COALESCE(v_profile.allergens, '{}'::text[])) AS ua(val)
      ON public.normalize_commerce_allergen(da.val) = public.normalize_commerce_allergen(ua.val)
    WHERE public.normalize_commerce_allergen(da.val) <> ''
  ) THEN
    RAISE EXCEPTION 'This dish contains an allergen listed in your profile.' USING ERRCODE = 'P0001';
  END IF;

  IF v_profile.budget IS NOT NULL THEN
    SELECT COALESCE(pg_catalog.sum(d.price * ci.quantity), 0)
    INTO v_other_subtotal
    FROM public.cart_items AS ci
    JOIN public.dishes AS d ON d.id = ci.dish_id
    WHERE ci.cart_id = v_cart_id AND ci.id <> v_item.id;

    IF v_other_subtotal + (v_dish.price * p_quantity) > v_profile.budget THEN
      RAISE EXCEPTION 'Updating this quantity exceeds your maximum order budget.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  UPDATE public.cart_items AS ci
  SET quantity = p_quantity, updated_at = pg_catalog.clock_timestamp()
  WHERE ci.id = v_item.id
  RETURNING ci.* INTO v_item;
  RETURN pg_catalog.to_jsonb(v_item);
END;
$function$;

-- Recheck saved profile constraints at the authoritative preview and order
-- boundaries. This covers existing carts and profile changes made after an
-- item was added. These triggers do not accept caller-supplied item details.
CREATE OR REPLACE FUNCTION public.enforce_profile_constraints_on_commerce_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_cart_id uuid;
  v_profile public.profiles%ROWTYPE;
  v_item_count bigint;
  v_dish_count bigint;
  v_subtotal numeric := 0;
BEGIN
  IF v_user_id IS NULL OR NEW.user_id IS DISTINCT FROM v_user_id THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '28000';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 781923));

  IF TG_TABLE_NAME = 'order_previews' THEN
    v_cart_id := NEW.cart_id;
  ELSIF TG_TABLE_NAME = 'orders' THEN
    SELECT c.id INTO v_cart_id
    FROM public.carts AS c
    WHERE c.user_id = v_user_id AND c.status = 'active'
    FOR UPDATE;
  ELSE
    RAISE EXCEPTION 'Unsupported commerce table.' USING ERRCODE = '22023';
  END IF;

  IF v_cart_id IS NULL THEN
    RAISE EXCEPTION 'Active cart not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM c.id
  FROM public.carts AS c
  WHERE c.id = v_cart_id AND c.user_id = v_user_id AND c.status = 'active'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active cart not found.' USING ERRCODE = 'P0002';
  END IF;

  PERFORM ci.id
  FROM public.cart_items AS ci
  WHERE ci.cart_id = v_cart_id
  ORDER BY ci.id
  FOR UPDATE;

  PERFORM d.id
  FROM public.dishes AS d
  WHERE d.id IN (SELECT ci.dish_id FROM public.cart_items AS ci WHERE ci.cart_id = v_cart_id)
  ORDER BY d.id
  FOR SHARE;

  SELECT pg_catalog.count(*), pg_catalog.count(d.id),
         COALESCE(pg_catalog.sum(d.price * ci.quantity), 0)
  INTO v_item_count, v_dish_count, v_subtotal
  FROM public.cart_items AS ci
  LEFT JOIN public.dishes AS d ON d.id = ci.dish_id
  WHERE ci.cart_id = v_cart_id;
  IF v_item_count = 0 OR v_item_count <> v_dish_count THEN
    RAISE EXCEPTION 'Cart contains no items or unavailable dishes.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.cart_items AS ci
    WHERE ci.cart_id = v_cart_id AND (ci.quantity IS NULL OR ci.quantity < 1 OR ci.quantity > 20)
  ) THEN
    RAISE EXCEPTION 'Cart contains an invalid quantity.' USING ERRCODE = '22023';
  END IF;

  SELECT p.* INTO v_profile
  FROM public.profiles AS p
  WHERE p.id = v_user_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_profile.budget IS NOT NULL AND v_subtotal > v_profile.budget THEN
    RAISE EXCEPTION 'Cart exceeds your maximum order budget.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.cart_items AS ci
    JOIN public.dishes AS d ON d.id = ci.dish_id
    WHERE ci.cart_id = v_cart_id
      AND NOT public.profile_diet_allows_dish(v_profile.diet, d.veg_type, d.jain_friendly)
  ) THEN
    RAISE EXCEPTION 'Cart contains a dish incompatible with your dietary preference.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.cart_items AS ci
    JOIN public.dishes AS d ON d.id = ci.dish_id
    CROSS JOIN LATERAL pg_catalog.unnest(COALESCE(d.allergens, '{}'::text[])) AS da(value)
    CROSS JOIN LATERAL pg_catalog.unnest(COALESCE(v_profile.allergens, '{}'::text[])) AS ua(value)
    WHERE ci.cart_id = v_cart_id
      AND public.normalize_commerce_allergen(da.value) <> ''
      AND public.normalize_commerce_allergen(da.value) = public.normalize_commerce_allergen(ua.value)
  ) THEN
    RAISE EXCEPTION 'Cart contains an allergen listed in your profile.' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.enforce_profile_constraints_on_commerce_write() OWNER TO postgres;
REVOKE ALL PRIVILEGES ON FUNCTION public.enforce_profile_constraints_on_commerce_write() FROM PUBLIC, anon, authenticated, service_role, authenticator;

DROP TRIGGER IF EXISTS enforce_profile_constraints_on_preview ON public.order_previews;
CREATE TRIGGER enforce_profile_constraints_on_preview
BEFORE INSERT ON public.order_previews
FOR EACH ROW EXECUTE FUNCTION public.enforce_profile_constraints_on_commerce_write();

DROP TRIGGER IF EXISTS enforce_profile_constraints_on_order ON public.orders;
CREATE TRIGGER enforce_profile_constraints_on_order
BEFORE INSERT ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.enforce_profile_constraints_on_commerce_write();

ALTER FUNCTION public.add_cart_item(text, integer) OWNER TO postgres;
ALTER FUNCTION public.set_cart_item_quantity(uuid, integer) OWNER TO postgres;

REVOKE ALL PRIVILEGES ON FUNCTION public.add_cart_item(text, integer) FROM PUBLIC, anon, authenticated, service_role, authenticator;
REVOKE ALL PRIVILEGES ON FUNCTION public.set_cart_item_quantity(uuid, integer) FROM PUBLIC, anon, authenticated, service_role, authenticator;

GRANT EXECUTE ON FUNCTION public.add_cart_item(text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_cart_item_quantity(uuid, integer) TO authenticated;

COMMIT;
