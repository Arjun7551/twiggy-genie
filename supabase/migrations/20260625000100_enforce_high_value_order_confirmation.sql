BEGIN;

-- Order totals above ₹2,000 require an explicit confirmation signal from the
-- authenticated placement flow. The existing placement RPC remains the sole
-- authority for preview freshness, ownership, expiry, replay and atomic writes.
CREATE OR REPLACE FUNCTION public.place_order_from_preview_confirmed(
  p_confirmation_id uuid,
  p_high_value_confirmation_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_total_amount numeric;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_confirmation_id IS NULL THEN
    RAISE EXCEPTION 'Invalid confirmation ID.' USING ERRCODE = '22023';
  END IF;

  SELECT p.total_amount
  INTO v_total_amount
  FROM public.order_previews AS p
  WHERE p.id = p_confirmation_id
    AND p.user_id = v_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid confirmation ID.' USING ERRCODE = 'P0002';
  END IF;
  IF v_total_amount IS NULL THEN
    RAISE EXCEPTION 'Order preview has an invalid total.' USING ERRCODE = 'P0001';
  END IF;
  IF v_total_amount > 2000
     AND p_high_value_confirmation_id IS DISTINCT FROM p_confirmation_id THEN
    RAISE EXCEPTION 'High-value order requires explicit confirmation.' USING ERRCODE = 'P0001';
  END IF;

  RETURN public.place_order_from_preview(p_confirmation_id);
END;
$function$;

ALTER FUNCTION public.place_order_from_preview_confirmed(uuid, uuid) OWNER TO postgres;
REVOKE ALL PRIVILEGES ON FUNCTION public.place_order_from_preview(uuid) FROM PUBLIC, anon, authenticated, service_role, authenticator;
REVOKE ALL PRIVILEGES ON FUNCTION public.place_order_from_preview_confirmed(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role, authenticator;
GRANT EXECUTE ON FUNCTION public.place_order_from_preview_confirmed(uuid, uuid) TO authenticated;

COMMIT;
