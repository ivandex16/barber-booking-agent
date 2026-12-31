-- R8. Solo la limpieza de la API puede borrar avisos, siempre con un mínimo de 90 días.
CREATE FUNCTION public.delete_old_notifications(before timestamptz) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  deleted integer;
BEGIN
  DELETE FROM public.notifications
  WHERE created_at < LEAST(before, now() - interval '90 days');
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_old_notifications(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_old_notifications(timestamptz) TO api_user;
