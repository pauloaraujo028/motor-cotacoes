-- Keep stored proposal snapshots intact while excluding identifying vehicle
-- metadata from the anonymous RPC projection. Public access still goes only
-- through this token-validated SECURITY DEFINER function.
CREATE OR REPLACE FUNCTION public.get_public_proposal(p_token text)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $function$
  SELECT (pp.public_payload #- '{vehicle,plate}') #- '{vehicle,fipe_code}'
    FROM public.public_proposals AS pp
   WHERE p_token ~ '^[0-9a-fA-F]{64}$'
     AND pp.token_hash = extensions.digest(convert_to(lower(p_token), 'UTF8'), 'sha256')
     AND pp.revoked_at IS NULL
     AND pp.expires_at > statement_timestamp()
   LIMIT 1;
$function$;

REVOKE ALL ON FUNCTION public.get_public_proposal(text) FROM PUBLIC, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_proposal(text) TO anon, authenticated;
COMMENT ON FUNCTION public.get_public_proposal(text) IS
  'Retorna somente a projeção comercial pública sem placa ou código FIPE; valida hash, validade e revogação do token.';
