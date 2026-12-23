BEGIN;

-- Every authenticated cart mutation and preview/placement operation follows:
-- advisory lock for auth.uid() -> cart row -> cart_items ordered by id ->
-- dish rows ordered by id -> restaurant rows ordered by id -> profile row ->
-- preview row. This migration installs the functions, revokes direct writes,
-- invalidates old previews, and establishes function ACLs in one transaction.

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
  v_item public.cart_items%ROWTYPE;
  v_created boolean := false;
  v_new_quantity integer;
  v_existing_restaurant_id text;
  v_existing_count bigint;
  v_existing_dish_count bigint;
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

  UPDATE public.cart_items AS ci
  SET quantity = p_quantity, updated_at = pg_catalog.clock_timestamp()
  WHERE ci.id = v_item.id
  RETURNING ci.* INTO v_item;
  RETURN pg_catalog.to_jsonb(v_item);
END;
$function$;

CREATE OR REPLACE FUNCTION public.remove_cart_item(
  p_cart_item_id uuid,
  p_expected_updated_at timestamptz DEFAULT NULL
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
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_cart_item_id IS NULL THEN
    RAISE EXCEPTION 'cartItemId is required.' USING ERRCODE = '22023';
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
  IF p_expected_updated_at IS NOT NULL AND v_item.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Cart item changed during cleanup.' USING ERRCODE = '40001';
  END IF;
  DELETE FROM public.cart_items AS ci WHERE ci.id = v_item.id AND ci.cart_id = v_cart_id;
  RETURN pg_catalog.jsonb_build_object('message', 'Cart item removed successfully.');
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_order_preview(
  p_distance_km numeric DEFAULT 0,
  p_travel_minutes integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_cart_id uuid;
  v_profile public.profiles%ROWTYPE;
  v_restaurant public.restaurants%ROWTYPE;
  v_restaurant_id text;
  v_item_count bigint;
  v_valid_dish_count bigint;
  v_priced_dish_count bigint;
  v_restaurant_link_count bigint;
  v_restaurant_count bigint;
  v_items jsonb;
  v_subtotal numeric;
  v_delivery_fee numeric := 0;
  v_prep_minutes integer;
  v_travel_minutes integer := COALESCE(p_travel_minutes, 0);
  v_distance_km numeric := COALESCE(p_distance_km, 0);
  v_preview public.order_previews%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF v_travel_minutes < 0 OR v_travel_minutes > 1440 OR v_distance_km < 0 OR v_distance_km > 5000 THEN
    RAISE EXCEPTION 'Invalid route estimate.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 781923));

  SELECT c.id INTO v_cart_id
  FROM public.carts AS c
  WHERE c.user_id = v_user_id AND c.status = 'active'
  FOR UPDATE;
  IF v_cart_id IS NULL THEN
    RAISE EXCEPTION 'Your cart is empty.' USING ERRCODE = 'P0002';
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
  SELECT pg_catalog.count(*), pg_catalog.count(d.id), pg_catalog.count(d.price), pg_catalog.count(d.restaurant_id), pg_catalog.count(DISTINCT d.restaurant_id), pg_catalog.min(d.restaurant_id)
  INTO v_item_count, v_valid_dish_count, v_priced_dish_count, v_restaurant_link_count, v_restaurant_count, v_restaurant_id
  FROM public.cart_items AS ci
  LEFT JOIN public.dishes AS d ON d.id = ci.dish_id
  WHERE ci.cart_id = v_cart_id;
  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Your cart is empty.' USING ERRCODE = 'P0002';
  END IF;
  IF v_valid_dish_count <> v_item_count THEN
    RAISE EXCEPTION 'Some cart dishes are no longer available.' USING ERRCODE = 'P0001';
  END IF;
  IF v_priced_dish_count <> v_item_count OR v_restaurant_link_count <> v_item_count THEN
    RAISE EXCEPTION 'Cart contains a dish without a valid price or restaurant.' USING ERRCODE = 'P0001';
  END IF;
  IF v_restaurant_count <> 1 THEN
    RAISE EXCEPTION 'Your cart contains dishes from multiple restaurants.' USING ERRCODE = 'P0001';
  END IF;
  SELECT r.* INTO v_restaurant
  FROM public.restaurants AS r
  WHERE r.id = v_restaurant_id
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Restaurant not found.' USING ERRCODE = 'P0001';
  END IF;
  IF v_restaurant.is_open IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'This restaurant is currently closed.' USING ERRCODE = 'P0001';
  END IF;
  SELECT p.* INTO v_profile
  FROM public.profiles AS p
  WHERE p.id = v_user_id
  FOR SHARE;
  IF NOT FOUND OR COALESCE(v_profile.delivery_address, '') = '' OR COALESCE(v_profile.city, '') = '' THEN
    RAISE EXCEPTION 'Please save a valid delivery address in your profile.' USING ERRCODE = '22023';
  END IF;

  -- Match existing application semantics: Math.max treats a null prep value
  -- as zero, while the per-item snapshot retains the source value.
  SELECT
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'dishId', d.id,
        'dishName', d.name,
        'quantity', ci.quantity,
        'unitPrice', d.price,
        'itemTotal', d.price * ci.quantity,
        'prepMinutes', d.prep_minutes
      ) ORDER BY ci.id
    ),
    pg_catalog.sum(d.price * ci.quantity),
    pg_catalog.max(COALESCE(d.prep_minutes, 0))
  INTO v_items, v_subtotal, v_prep_minutes
  FROM public.cart_items AS ci
  JOIN public.dishes AS d ON d.id = ci.dish_id
  WHERE ci.cart_id = v_cart_id;

  INSERT INTO public.order_previews (
    user_id, cart_id, restaurant_id, items, subtotal, delivery_fee, total_amount,
    delivery_address, city, distance_km, prep_minutes, travel_minutes, eta_minutes, expires_at
  ) VALUES (
    v_user_id, v_cart_id, v_restaurant.id, v_items, v_subtotal, v_delivery_fee,
    v_subtotal + v_delivery_fee, v_profile.delivery_address, v_profile.city,
    v_distance_km, v_prep_minutes, v_travel_minutes, v_prep_minutes + v_travel_minutes,
    pg_catalog.clock_timestamp() + interval '10 minutes'
  ) RETURNING * INTO v_preview;

  RETURN pg_catalog.jsonb_build_object(
    'message', 'Order preview generated successfully.',
    'confirmationId', v_preview.id,
    'expiresAt', v_preview.expires_at,
    'restaurant', v_restaurant.name,
    'items', v_preview.items,
    'subtotal', v_preview.subtotal,
    'deliveryFee', v_preview.delivery_fee,
    'totalAmount', v_preview.total_amount,
    'deliveryAddress', v_preview.delivery_address,
    'city', v_preview.city,
    'distanceKm', v_preview.distance_km,
    'prepMinutes', v_preview.prep_minutes,
    'travelMinutes', v_preview.travel_minutes,
    'etaMinutes', v_preview.eta_minutes
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.place_order_from_preview(p_confirmation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_initial_cart_id uuid;
  v_cart public.carts%ROWTYPE;
  v_preview public.order_previews%ROWTYPE;
  v_profile public.profiles%ROWTYPE;
  v_restaurant public.restaurants%ROWTYPE;
  v_restaurant_id text;
  v_item_count bigint;
  v_valid_dish_count bigint;
  v_priced_dish_count bigint;
  v_restaurant_link_count bigint;
  v_restaurant_count bigint;
  v_items jsonb;
  v_subtotal numeric;
  v_prep_minutes integer;
  v_order public.orders%ROWTYPE;
  v_consumed_at timestamptz;
  v_inserted_item_count bigint;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_confirmation_id IS NULL THEN
    RAISE EXCEPTION 'Invalid confirmation ID.' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text, 781923));

  -- Read the cart key without taking the preview lock. All locks then follow
  -- the shared cart -> items -> dishes -> restaurant -> profile -> preview order.
  SELECT p.cart_id INTO v_initial_cart_id
  FROM public.order_previews AS p
  WHERE p.id = p_confirmation_id AND p.user_id = v_user_id;
  IF v_initial_cart_id IS NULL THEN
    RAISE EXCEPTION 'Invalid confirmation ID.' USING ERRCODE = 'P0002';
  END IF;

  SELECT c.* INTO v_cart
  FROM public.carts AS c
  WHERE c.id = v_initial_cart_id AND c.user_id = v_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cart is no longer active.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM ci.id
  FROM public.cart_items AS ci
  WHERE ci.cart_id = v_cart.id
  ORDER BY ci.id
  FOR UPDATE;

  PERFORM d.id
  FROM public.dishes AS d
  WHERE d.id IN (SELECT ci.dish_id FROM public.cart_items AS ci WHERE ci.cart_id = v_cart.id)
  ORDER BY d.id
  FOR SHARE;
  SELECT pg_catalog.count(*), pg_catalog.count(d.id), pg_catalog.count(d.price), pg_catalog.count(d.restaurant_id), pg_catalog.count(DISTINCT d.restaurant_id), pg_catalog.min(d.restaurant_id)
  INTO v_item_count, v_valid_dish_count, v_priced_dish_count, v_restaurant_link_count, v_restaurant_count, v_restaurant_id
  FROM public.cart_items AS ci
  LEFT JOIN public.dishes AS d ON d.id = ci.dish_id
  WHERE ci.cart_id = v_cart.id;
  SELECT r.* INTO v_restaurant
  FROM public.restaurants AS r
  WHERE r.id = v_restaurant_id
  FOR SHARE;
  SELECT p.* INTO v_profile
  FROM public.profiles AS p
  WHERE p.id = v_user_id
  FOR SHARE;

  SELECT p.* INTO v_preview
  FROM public.order_previews AS p
  WHERE p.id = p_confirmation_id AND p.user_id = v_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid confirmation ID.' USING ERRCODE = 'P0002';
  END IF;
  IF v_preview.consumed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Confirmation has already been used.' USING ERRCODE = 'P0001';
  END IF;
  IF v_preview.expires_at <= pg_catalog.clock_timestamp() THEN
    RAISE EXCEPTION 'Confirmation has expired.' USING ERRCODE = 'P0001';
  END IF;
  IF v_cart.status <> 'active' OR v_preview.cart_id <> v_cart.id THEN
    RAISE EXCEPTION 'Cart is no longer active.' USING ERRCODE = 'P0001';
  END IF;
  IF v_item_count = 0 OR v_valid_dish_count <> v_item_count THEN
    RAISE EXCEPTION 'Cart contents have changed; create a new preview.' USING ERRCODE = 'P0001';
  END IF;
  IF v_priced_dish_count <> v_item_count OR v_restaurant_link_count <> v_item_count THEN
    RAISE EXCEPTION 'Cart contents have changed; create a new preview.' USING ERRCODE = 'P0001';
  END IF;
  IF v_restaurant_count <> 1 OR v_restaurant.id IS NULL OR v_restaurant.is_open IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Restaurant or cart is no longer available; create a new preview.' USING ERRCODE = 'P0001';
  END IF;
  IF v_profile.id IS NULL OR COALESCE(v_profile.delivery_address, '') = '' OR COALESCE(v_profile.city, '') = '' THEN
    RAISE EXCEPTION 'Delivery profile changed; create a new preview.' USING ERRCODE = 'P0001';
  END IF;

  -- Match existing application semantics: null prep values contribute zero.
  SELECT
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'dishId', d.id,
        'dishName', d.name,
        'quantity', ci.quantity,
        'unitPrice', d.price,
        'itemTotal', d.price * ci.quantity,
        'prepMinutes', d.prep_minutes
      ) ORDER BY ci.id
    ),
    pg_catalog.sum(d.price * ci.quantity),
    pg_catalog.max(COALESCE(d.prep_minutes, 0))
  INTO v_items, v_subtotal, v_prep_minutes
  FROM public.cart_items AS ci
  JOIN public.dishes AS d ON d.id = ci.dish_id
  WHERE ci.cart_id = v_cart.id;

  IF v_preview.restaurant_id IS DISTINCT FROM v_restaurant.id
     OR v_preview.items IS DISTINCT FROM v_items
     OR v_preview.subtotal IS DISTINCT FROM v_subtotal
     OR v_preview.delivery_fee IS DISTINCT FROM 0::numeric
     OR v_preview.total_amount IS DISTINCT FROM v_subtotal
     OR v_preview.delivery_address IS DISTINCT FROM v_profile.delivery_address
     OR v_preview.city IS DISTINCT FROM v_profile.city
     OR v_preview.prep_minutes IS DISTINCT FROM v_prep_minutes
     OR v_preview.travel_minutes IS NULL OR v_preview.travel_minutes < 0 OR v_preview.travel_minutes > 1440
     OR v_preview.distance_km IS NULL OR v_preview.distance_km < 0 OR v_preview.distance_km > 5000
     OR v_preview.eta_minutes IS DISTINCT FROM (v_prep_minutes + v_preview.travel_minutes) THEN
    RAISE EXCEPTION 'Order preview is stale; create a new preview.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.order_previews AS p
  SET consumed_at = pg_catalog.clock_timestamp()
  WHERE p.id = v_preview.id AND p.user_id = v_user_id AND p.consumed_at IS NULL
    AND p.expires_at > pg_catalog.clock_timestamp()
  RETURNING p.consumed_at INTO v_consumed_at;
  IF v_consumed_at IS NULL THEN
    RAISE EXCEPTION 'Confirmation has already been used or expired.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.orders (
    user_id, restaurant_id, status, subtotal, delivery_fee, total_amount,
    delivery_address, city, eta_minutes
  ) VALUES (
    v_user_id, v_restaurant.id, 'placed', v_subtotal, 0, v_subtotal,
    v_profile.delivery_address, v_profile.city, v_preview.eta_minutes
  ) RETURNING * INTO v_order;

  INSERT INTO public.order_items (order_id, dish_id, dish_name, unit_price, quantity)
  SELECT v_order.id, d.id, d.name, d.price, ci.quantity
  FROM public.cart_items AS ci
  JOIN public.dishes AS d ON d.id = ci.dish_id
  WHERE ci.cart_id = v_cart.id
  ORDER BY ci.id;
  GET DIAGNOSTICS v_inserted_item_count = ROW_COUNT;
  IF v_inserted_item_count <> v_item_count THEN
    RAISE EXCEPTION 'Cart contents changed while placing the order.' USING ERRCODE = '40001';
  END IF;

  UPDATE public.carts AS c
  SET status = 'checked_out', updated_at = pg_catalog.clock_timestamp()
  WHERE c.id = v_cart.id AND c.user_id = v_user_id AND c.status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cart is no longer active.' USING ERRCODE = 'P0001';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'orderId', v_order.id,
    'status', v_order.status,
    'totalAmount', v_order.total_amount
  );
END;
$function$;

-- Pin SECURITY DEFINER ownership to the trusted Supabase database owner.
ALTER FUNCTION public.add_cart_item(text, integer) OWNER TO postgres;
ALTER FUNCTION public.set_cart_item_quantity(uuid, integer) OWNER TO postgres;
ALTER FUNCTION public.remove_cart_item(uuid, timestamptz) OWNER TO postgres;
ALTER FUNCTION public.create_order_preview(numeric, integer) OWNER TO postgres;
ALTER FUNCTION public.place_order_from_preview(uuid) OWNER TO postgres;

-- No direct table write can race the RPC protocol after this transaction
-- commits. Cart reads remain available under the existing RLS policies.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.carts FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.cart_items FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.order_previews FROM PUBLIC, anon, authenticated;

-- Explicitly remove all non-owner execute grants, including any service_role
-- ACL retained by CREATE OR REPLACE on place_order_from_preview.
REVOKE ALL PRIVILEGES ON FUNCTION public.add_cart_item(text, integer) FROM PUBLIC, anon, authenticated, service_role, authenticator;
REVOKE ALL PRIVILEGES ON FUNCTION public.set_cart_item_quantity(uuid, integer) FROM PUBLIC, anon, authenticated, service_role, authenticator;
REVOKE ALL PRIVILEGES ON FUNCTION public.remove_cart_item(uuid, timestamptz) FROM PUBLIC, anon, authenticated, service_role, authenticator;
REVOKE ALL PRIVILEGES ON FUNCTION public.create_order_preview(numeric, integer) FROM PUBLIC, anon, authenticated, service_role, authenticator;
REVOKE ALL PRIVILEGES ON FUNCTION public.place_order_from_preview(uuid) FROM PUBLIC, anon, authenticated, service_role, authenticator;

GRANT EXECUTE ON FUNCTION public.add_cart_item(text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_cart_item_quantity(uuid, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_cart_item(uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_preview(numeric, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.place_order_from_preview(uuid) TO authenticated;

-- A preview created before this migration might have been forged through the
-- Data API. Consume and expire every pending row atomically with the ACL cutover.
UPDATE public.order_previews AS p
SET expires_at = LEAST(p.expires_at, pg_catalog.clock_timestamp()),
    consumed_at = COALESCE(p.consumed_at, pg_catalog.clock_timestamp())
WHERE p.consumed_at IS NULL;

COMMIT;
