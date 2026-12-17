-- Initial administrator bootstrap for the server-only test-user provisioner.
-- This function is deliberately unavailable to anon and authenticated roles.
-- The Auth trigger also rejects users created through public signUp. Only the
-- server-side Auth Admin clients set this app_metadata marker.
CREATE OR REPLACE FUNCTION public.create_profile_for_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_display_name text;
  v_business_whatsapp text;
BEGIN
  IF NEW.raw_app_meta_data ->> 'vertice_provisioned_by' IS DISTINCT FROM 'server_admin' THEN
    RAISE EXCEPTION 'Cadastro público desabilitado; solicite acesso ao administrador'
      USING ERRCODE = '42501';
  END IF;

  v_display_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'display_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Vendedor'
  );
  v_business_whatsapp := NULLIF(btrim(NEW.raw_user_meta_data ->> 'business_whatsapp'), '');
  IF v_business_whatsapp IS NULL THEN
    RAISE EXCEPTION 'Informe o WhatsApp comercial no cadastro do vendedor'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.profiles (id, display_name, business_whatsapp, role)
  VALUES (NEW.id, v_display_name, v_business_whatsapp, 'vendedor')
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION public.service_promote_new_profile_to_admin(p_profile_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Operação reservada ao provisionamento interno'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles
     SET role = 'admin'
   WHERE id = p_profile_id
     AND role = 'vendedor'
     AND created_at >= now() - interval '15 minutes'
     AND EXISTS (SELECT 1 FROM auth.users AS u WHERE u.id = p_profile_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Perfil novo não encontrado ou fora da janela de provisionamento'
      USING ERRCODE = 'P0002';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.service_promote_new_profile_to_admin(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.service_promote_new_profile_to_admin(uuid)
  TO service_role;

COMMENT ON FUNCTION public.service_promote_new_profile_to_admin(uuid) IS
  'Promove somente um perfil vendedor recém-criado pelo serviço interno, para bootstrap do primeiro administrador.';
