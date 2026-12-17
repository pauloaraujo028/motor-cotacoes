-- Run as the local database owner after applying all migrations.
-- This file is read-only: every failed assertion raises an exception.
DO $assertions$
DECLARE
  v_name text;
  v_table text;
  v_tables text[] := ARRAY[
    'profiles', 'quote_dataset_metadata', 'regionals', 'regional_ufs', 'sales_bases', 'base_regionals',
    'vehicle_categories', 'services', 'additionals', 'additional_conflicts',
    'plans', 'plan_regions', 'plan_services', 'plan_additionals',
    'vehicle_lists', 'vehicle_list_entries', 'vehicle_families', 'vehicle_versions',
    'price_tables', 'price_table_category_ceilings', 'price_bands',
    'price_band_plan_prices', 'clients', 'client_vehicles', 'negotiations',
    'negotiation_events', 'quotes', 'quote_snapshots', 'quote_plan_snapshots',
    'quote_service_snapshots', 'quote_additional_snapshots', 'public_proposals',
    'configuration_audit_log'
  ];
  v_security_definer_functions regprocedure[] := ARRAY[
    'public.is_admin()'::regprocedure,
    'public.is_active_user()'::regprocedure,
    'public.create_profile_for_auth_user()'::regprocedure,
    'public.admin_set_profile_access(uuid,text,boolean)'::regprocedure,
    'public.audit_configuration_change()'::regprocedure,
    'public.require_quote_snapshot()'::regprocedure,
    'public.persist_quote_snapshot(uuid,uuid,text,jsonb)'::regprocedure,
    'public.publish_quote_proposal(uuid,bytea,uuid)'::regprocedure,
    'public.get_public_proposal(text)'::regprocedure,
    'public.revoke_public_proposal(uuid,uuid)'::regprocedure
  ];
  v_function regprocedure;
  v_proc record;
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF to_regclass(format('public.%I', v_table)) IS NULL THEN
      RAISE EXCEPTION 'Tabela ausente: public.%', v_table;
    END IF;
    SELECT c.relrowsecurity INTO STRICT v_proc
      FROM pg_class AS c WHERE c.oid = to_regclass(format('public.%I', v_table));
    IF NOT v_proc.relrowsecurity THEN
      RAISE EXCEPTION 'RLS desabilitada: public.%', v_table;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.price_bands'::regclass
       AND conname = 'price_bands_no_inclusive_overlap'
       AND contype = 'x'
  ) THEN
    RAISE EXCEPTION 'Constraint de exclusão das faixas FIPE ausente';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.price_tables'::regclass AND contype = 'x'
  ) THEN
    RAISE EXCEPTION 'Vigências de tabelas não podem ter constraint que proíba sobreposição';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'quotes'
       AND column_name = 'quote_number' AND is_identity = 'YES'
  ) THEN
    RAISE EXCEPTION 'Número sequencial identity da cotação ausente';
  END IF;
  IF has_table_privilege('anon', 'public.public_proposals', 'SELECT') THEN
    RAISE EXCEPTION 'anon recebeu leitura direta da tabela de propostas';
  END IF;
  IF NOT has_function_privilege('anon', 'public.get_public_proposal(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon não pode chamar a função pública de proposta';
  END IF;
  IF has_function_privilege('anon', 'public.persist_quote_snapshot(uuid,uuid,text,jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.persist_quote_snapshot(uuid,uuid,text,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.publish_quote_proposal(uuid,bytea,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.publish_quote_proposal(uuid,bytea,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.revoke_public_proposal(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.revoke_public_proposal(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'A função de persistência de snapshot está acessível ao frontend';
  END IF;
  IF has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE') THEN
    RAISE EXCEPTION 'Usuário autenticado pode alterar diretamente o papel';
  END IF;
  IF (
    SELECT count(*) FROM information_schema.columns
     WHERE table_schema = 'public' AND (
       (table_name IN (
         'regionals', 'regional_ufs', 'sales_bases', 'base_regionals',
         'vehicle_categories', 'services', 'additionals', 'plans', 'plan_regions',
         'vehicle_lists', 'price_tables', 'price_table_category_ceilings',
         'price_bands', 'price_band_plan_prices'
       ) AND column_name = 'position')
       OR (table_name = 'additional_conflicts' AND column_name IN (
         'position_additional', 'position_conflicting_additional'
       ))
     )
  ) <> 16 THEN
    RAISE EXCEPTION 'Migration de ordenação do QuoteDataset ausente ou incompleta';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.regionals', 'SELECT')
     OR NOT has_table_privilege('service_role', 'public.regionals', 'INSERT')
     OR has_table_privilege('service_role', 'public.regionals', 'UPDATE')
     OR has_table_privilege('service_role', 'public.regionals', 'DELETE') THEN
    RAISE EXCEPTION 'Privilégios do importador server-side não são mínimos';
  END IF;
  IF has_table_privilege('authenticated', 'public.quotes', 'INSERT')
     OR has_table_privilege('authenticated', 'public.quote_snapshots', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.quote_snapshots', 'DELETE') THEN
    RAISE EXCEPTION 'Frontend recebeu escrita direta em cotações/snapshots';
  END IF;

  FOREACH v_function IN ARRAY v_security_definer_functions LOOP
    SELECT p.prosecdef, p.proconfig INTO STRICT v_proc
      FROM pg_proc AS p WHERE p.oid = v_function;
    IF NOT v_proc.prosecdef THEN
      RAISE EXCEPTION 'Função não está SECURITY DEFINER: %', v_function;
    END IF;
    IF v_proc.proconfig IS NULL OR NOT EXISTS (
      SELECT 1 FROM unnest(v_proc.proconfig) AS setting
       WHERE setting LIKE 'search_path=%'
    ) THEN
      RAISE EXCEPTION 'Função sem search_path fixo: %', v_function;
    END IF;
  END LOOP;

  FOREACH v_name IN ARRAY ARRAY[
    'quotes_immutable', 'quote_snapshots_immutable',
    'quote_requires_snapshot',
    'quote_plan_snapshots_immutable', 'quote_service_snapshots_immutable',
    'quote_additional_snapshots_immutable', 'negotiation_events_immutable',
    'configuration_audit_log_immutable', 'price_tables_used_immutable',
    'price_bands_used_immutable', 'price_ceilings_used_immutable',
    'price_band_plan_prices_used_immutable'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
       WHERE tgname = v_name AND NOT tgisinternal AND tgenabled <> 'D'
    ) THEN
      RAISE EXCEPTION 'Trigger de proteção ausente/desabilitado: %', v_name;
    END IF;
  END LOOP;
END;
$assertions$;

-- Invalid tokens must not resolve to any public payload.
DO $invalid_public_token$
BEGIN
  IF public.get_public_proposal('not-a-token') IS NOT NULL THEN
    RAISE EXCEPTION 'Token inválido retornou uma proposta';
  END IF;
END;
$invalid_public_token$;
