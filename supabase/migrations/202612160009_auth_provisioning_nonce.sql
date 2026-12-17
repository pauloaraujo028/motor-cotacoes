-- Admin createUser inserts auth.users before app_metadata can be relied on in
-- the AFTER INSERT trigger. Use a one-time server-generated user_metadata nonce
-- whose SHA-256 hash is registered only by service_role and consumed atomically.

CREATE TABLE public.auth_user_provisioning_tokens (
  token_hash bytea PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at),
  CHECK (expires_at <= created_at + interval '5 minutes')
);

ALTER TABLE public.auth_user_provisioning_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_user_provisioning_tokens FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.auth_user_provisioning_tokens
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.register_auth_user_provisioning_token(p_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, extensions
AS $function$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Operação reservada ao provisionamento interno'
      USING ERRCODE = '42501';
  END IF;
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Token de provisionamento inválido'
      USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.auth_user_provisioning_tokens
   WHERE expires_at <= clock_timestamp();

  INSERT INTO public.auth_user_provisioning_tokens (token_hash, expires_at)
  VALUES (extensions.digest(p_token, 'sha256'), clock_timestamp() + interval '5 minutes');
END;
$function$;

CREATE FUNCTION public.revoke_auth_user_provisioning_token(p_token text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, extensions
AS $function$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Operação reservada ao provisionamento interno'
      USING ERRCODE = '42501';
  END IF;
  IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Token de provisionamento inválido'
      USING ERRCODE = '22023';
  END IF;

  DELETE FROM public.auth_user_provisioning_tokens
   WHERE token_hash = extensions.digest(p_token, 'sha256');
END;
$function$;

REVOKE ALL ON FUNCTION public.register_auth_user_provisioning_token(text)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.revoke_auth_user_provisioning_token(text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_auth_user_provisioning_token(text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.revoke_auth_user_provisioning_token(text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.create_profile_for_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, extensions
AS $function$
DECLARE
  v_display_name text;
  v_business_whatsapp text;
  v_token text;
  v_consumed_hash bytea;
BEGIN
  v_token := NEW.raw_user_meta_data ->> 'server_provisioning_token';
  IF v_token IS NULL OR v_token !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Cadastro público desabilitado; solicite acesso ao administrador'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.auth_user_provisioning_tokens
   WHERE token_hash = extensions.digest(v_token, 'sha256')
     AND expires_at > clock_timestamp()
  RETURNING token_hash INTO v_consumed_hash;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Token de provisionamento inválido ou expirado'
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

REVOKE ALL ON FUNCTION public.create_profile_for_auth_user()
  FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE public.auth_user_provisioning_tokens IS
  'Hashes temporários de tokens de uso único usados somente pelo Auth Admin server-side.';
COMMENT ON FUNCTION public.register_auth_user_provisioning_token(text) IS
  'Registra hash de nonce aleatório por até cinco minutos; exclusivo ao service_role.';
COMMENT ON FUNCTION public.revoke_auth_user_provisioning_token(text) IS
  'Remove nonce de provisionamento não consumido; exclusivo ao service_role.';
