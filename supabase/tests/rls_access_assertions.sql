-- Local-only RLS integration checks. Run as the local postgres role in one session.
-- Set the three app.audit.* values below to existing local profile UUIDs first:
--   one active admin and two active sellers.
-- All synthetic rows are rolled back; no official data is touched.
BEGIN;

SET LOCAL app.audit.admin_id = 'REPLACE-WITH-LOCAL-ADMIN-UUID';
SET LOCAL app.audit.seller_one_id = 'REPLACE-WITH-LOCAL-SELLER-UUID';
SET LOCAL app.audit.seller_two_id = 'REPLACE-WITH-ANOTHER-LOCAL-SELLER-UUID';

DO $preconditions$
DECLARE
  v_admin uuid := current_setting('app.audit.admin_id')::uuid;
  v_seller_one uuid := current_setting('app.audit.seller_one_id')::uuid;
  v_seller_two uuid := current_setting('app.audit.seller_two_id')::uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_admin AND role = 'admin' AND is_active) THEN
    RAISE EXCEPTION 'Configure app.audit.admin_id para um admin local ativo';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_seller_one AND role = 'vendedor' AND is_active) THEN
    RAISE EXCEPTION 'Configure app.audit.seller_one_id para um vendedor local ativo';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_seller_two AND role = 'vendedor' AND is_active) THEN
    RAISE EXCEPTION 'Configure app.audit.seller_two_id para outro vendedor local ativo';
  END IF;
END;
$preconditions$;

INSERT INTO public.regionals (id, name) VALUES ('__audit_regional__', 'Fixture de auditoria');
INSERT INTO public.regional_ufs (uf, regional_id) VALUES ('ZZ', '__audit_regional__');
INSERT INTO public.sales_bases (id, name, audience) VALUES ('__audit_base__', 'Fixture de auditoria', 'interno');
INSERT INTO public.base_regionals (base_id, regional_id) VALUES ('__audit_base__', '__audit_regional__');

INSERT INTO public.clients (id, owner_id, full_name, phone, email) VALUES
  ('00000000-0000-4000-8000-000000000101', current_setting('app.audit.seller_one_id')::uuid, 'Cliente local A', '000', 'a@example.invalid'),
  ('00000000-0000-4000-8000-000000000102', current_setting('app.audit.seller_two_id')::uuid, 'Cliente local B', '000', 'b@example.invalid');
INSERT INTO public.client_vehicles (
  id, client_id, owner_id, plate, vehicle_type, make, model, vehicle_version,
  model_year, fipe_value_cents, fipe_code, circulation_uf
) VALUES
  ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000101', current_setting('app.audit.seller_one_id')::uuid, 'AUDIT01', 'carro', 'Fixture', 'A', 'A 1.0', 2024, 100, NULL, 'ZZ'),
  ('00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000102', current_setting('app.audit.seller_two_id')::uuid, 'AUDIT02', 'carro', 'Fixture', 'B', 'B 1.0', 2024, 100, NULL, 'ZZ');
INSERT INTO public.negotiations (id, owner_id, client_id, client_vehicle_id, base_id)
VALUES
  ('00000000-0000-4000-8000-000000000301', current_setting('app.audit.seller_one_id')::uuid, '00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000201', '__audit_base__'),
  ('00000000-0000-4000-8000-000000000302', current_setting('app.audit.seller_two_id')::uuid, '00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000202', '__audit_base__');
UPDATE public.profiles SET is_active = false
 WHERE id = current_setting('app.audit.seller_two_id')::uuid;

SELECT set_config('request.jwt.claim.sub', current_setting('app.audit.seller_one_id'), true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SET LOCAL ROLE authenticated;
DO $seller_assertions$
DECLARE
  v_count integer;
  v_sqlstate text;
BEGIN
  SELECT count(*) INTO v_count FROM public.clients
   WHERE id IN ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000102');
  IF v_count <> 1 THEN RAISE EXCEPTION 'Vendedor deve ver somente o próprio cliente; visto: %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.negotiations
   WHERE id IN ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000302');
  IF v_count <> 1 THEN RAISE EXCEPTION 'Vendedor deve ver somente a própria negociação; visto: %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.regionals WHERE id = '__audit_regional__';
  IF v_count <> 1 THEN RAISE EXCEPTION 'Vendedor deve ler configurações'; END IF;

  UPDATE public.clients SET full_name = full_name
   WHERE id = '00000000-0000-4000-8000-000000000102';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'Vendedor alterou registro alheio'; END IF;

  BEGIN
    EXECUTE 'UPDATE public.profiles SET role = ''admin'' WHERE id = auth.uid()';
    RAISE EXCEPTION 'Usuário conseguiu atualizar o próprio papel';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '42501' THEN RAISE; END IF;
  END;

  BEGIN
    INSERT INTO public.regionals (id, name) VALUES ('__audit_forbidden__', 'forbidden');
    RAISE EXCEPTION 'Vendedor conseguiu inserir configuração';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    PERFORM public.persist_quote_snapshot(NULL, NULL, 'forged', '{}'::jsonb);
    RAISE EXCEPTION 'Usuário autenticado conseguiu chamar persistência privilegiada';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$seller_assertions$;
SELECT set_config('request.jwt.claim.sub', current_setting('app.audit.seller_two_id'), true);
DO $inactive_assertions$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.clients
   WHERE id = '00000000-0000-4000-8000-000000000102';
  IF v_count <> 0 THEN RAISE EXCEPTION 'Perfil inativo ainda acessa seus registros'; END IF;
  BEGIN
    UPDATE public.clients SET full_name = full_name
     WHERE id = '00000000-0000-4000-8000-000000000102';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count <> 0 THEN RAISE EXCEPTION 'Perfil inativo conseguiu alterar registro'; END IF;
  END;
END;
$inactive_assertions$;
RESET ROLE;
UPDATE public.profiles SET is_active = true
 WHERE id = current_setting('app.audit.seller_two_id')::uuid;

SELECT set_config('request.jwt.claim.sub', current_setting('app.audit.admin_id'), true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SET LOCAL ROLE authenticated;
DO $admin_assertions$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*) INTO v_count FROM public.clients
   WHERE id IN ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000102');
  IF v_count <> 2 THEN RAISE EXCEPTION 'Admin deve ver todos os clientes; visto: %', v_count; END IF;
  SELECT count(*) INTO v_count FROM public.negotiations
   WHERE id IN ('00000000-0000-4000-8000-000000000301', '00000000-0000-4000-8000-000000000302');
  IF v_count <> 2 THEN RAISE EXCEPTION 'Admin deve ver todas as negociações; visto: %', v_count; END IF;

  UPDATE public.sales_bases SET name = 'Fixture de auditoria atualizada'
   WHERE id = '__audit_base__';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Admin não conseguiu gerenciar configuração'; END IF;

  BEGIN
    PERFORM public.admin_set_profile_access(auth.uid(), 'vendedor', true);
    RAISE EXCEPTION 'Admin conseguiu alterar o próprio papel';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$admin_assertions$;
RESET ROLE;

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT set_config('request.jwt.claim.role', 'anon', true);
DO $anon_assertions$
BEGIN
  IF has_table_privilege('anon', 'public.public_proposals', 'SELECT') THEN
    RAISE EXCEPTION 'Anon tem privilégio de leitura direta da tabela de propostas';
  END IF;
  IF public.get_public_proposal('not-a-token') IS NOT NULL THEN
    RAISE EXCEPTION 'Token inválido retornou payload público';
  END IF;
END;
$anon_assertions$;
RESET ROLE;

ROLLBACK;
