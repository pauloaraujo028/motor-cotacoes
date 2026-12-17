-- Stage 2 / 5: least-privilege grants, RLS, audit helpers and trusted write paths.
-- No table grants are given to anon. Public proposal access is through one allowlisted RPC.

REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

CREATE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles AS p
     WHERE p.id = auth.uid()
       AND p.role = 'admin'
       AND p.is_active
  );
$function$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
COMMENT ON FUNCTION public.is_admin() IS 'Consulta segura do papel; usa search_path fixo e não expõe dados de perfis.';

CREATE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles AS p
     WHERE p.id = auth.uid() AND p.is_active
  );
$function$;
REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated;

CREATE FUNCTION public.create_profile_for_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_display_name text;
  v_business_whatsapp text;
BEGIN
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
REVOKE ALL ON FUNCTION public.create_profile_for_auth_user() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER auth_user_profile_provisioning
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.create_profile_for_auth_user();

CREATE FUNCTION public.admin_set_profile_access(
  p_profile_id uuid,
  p_role text,
  p_is_active boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Apenas administradores podem gerenciar usuários'
      USING ERRCODE = '42501';
  END IF;
  IF p_profile_id = auth.uid() THEN
    RAISE EXCEPTION 'Não é permitido alterar o próprio papel ou estado'
      USING ERRCODE = '42501';
  END IF;
  IF p_role NOT IN ('admin', 'vendedor') THEN
    RAISE EXCEPTION 'Papel inválido' USING ERRCODE = '22023';
  END IF;

  UPDATE public.profiles
     SET role = p_role, is_active = p_is_active
   WHERE id = p_profile_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Perfil inexistente' USING ERRCODE = 'P0002';
  END IF;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_set_profile_access(uuid, text, boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_profile_access(uuid, text, boolean) TO authenticated;

CREATE FUNCTION public.audit_configuration_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  INSERT INTO public.configuration_audit_log (
    actor_id, schema_name, table_name, operation, old_row, new_row
  ) VALUES (
    auth.uid(), TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP,
    CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
    CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
  );
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.audit_configuration_change() FROM PUBLIC, anon, authenticated, service_role;

DO $audit_triggers$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'quote_dataset_metadata', 'regionals', 'regional_ufs', 'sales_bases', 'base_regionals',
    'vehicle_categories', 'services', 'additionals', 'additional_conflicts',
    'plans', 'plan_regions', 'plan_services', 'plan_additionals',
    'vehicle_lists', 'vehicle_list_entries', 'vehicle_families', 'vehicle_versions',
    'price_tables', 'price_table_category_ceilings', 'price_bands',
    'price_band_plan_prices'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER %I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_configuration_change()',
      v_table || '_audit', v_table
    );
  END LOOP;
END;
$audit_triggers$;

CREATE FUNCTION public.persist_quote_snapshot(
  p_negotiation_id uuid,
  p_created_by uuid,
  p_engine_version text,
  p_document jsonb
)
RETURNS TABLE (quote_id uuid, quote_number bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_negotiation public.negotiations%ROWTYPE;
  v_client public.clients%ROWTYPE;
  v_vehicle public.client_vehicles%ROWTYPE;
  v_actor public.profiles%ROWTYPE;
  v_input jsonb;
  v_result jsonb;
  v_enriched_result jsonb;
  v_payload jsonb;
  v_status text;
  v_reason text;
  v_base_id text;
  v_base_name text;
  v_regional_id text;
  v_regional_name text;
  v_input_uf text;
  v_uf_regional text;
  v_base_region_count integer;
  v_base_only_regional text;
  v_table_id text;
  v_current_table_id text;
  v_table public.price_tables%ROWTYPE;
  v_category_id text;
  v_selected_plan_id text;
  v_selected_count integer;
  v_quote_date date;
  v_valid_until date;
  v_fipe_cents bigint;
  v_adhesion_original bigint;
  v_adhesion_final bigint;
  v_participation_type text;
  v_participation_fixed bigint;
  v_participation_bps bigint;
  v_participation_cents bigint;
  v_tracker_required boolean;
  v_created_at timestamptz := clock_timestamp();
  v_new_quote_id uuid;
  v_new_quote_number bigint;
  v_plan jsonb;
  v_item jsonb;
  v_plan_snapshot_id bigint;
  v_position bigint;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Esta função só pode ser chamada pelo backend confiável'
      USING ERRCODE = '42501';
  END IF;
  IF p_document IS NULL OR jsonb_typeof(p_document) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_document -> 'input') IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_document -> 'result') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Documento deve conter input e result como objetos JSON'
      USING ERRCODE = '22023';
  END IF;
  IF p_engine_version IS NULL OR length(btrim(p_engine_version)) = 0 THEN
    RAISE EXCEPTION 'Versão do motor obrigatória' USING ERRCODE = '22023';
  END IF;

  SELECT n.* INTO v_negotiation
    FROM public.negotiations AS n
   WHERE n.id = p_negotiation_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Negociação inexistente' USING ERRCODE = 'P0002';
  END IF;

  SELECT p.* INTO v_actor
    FROM public.profiles AS p
   WHERE p.id = p_created_by AND p.is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Autor inexistente ou inativo' USING ERRCODE = '42501';
  END IF;
  IF p_created_by <> v_negotiation.owner_id AND v_actor.role <> 'admin' THEN
    RAISE EXCEPTION 'Autor não pode emitir cotação nesta negociação' USING ERRCODE = '42501';
  END IF;

  SELECT c.* INTO v_client FROM public.clients AS c WHERE c.id = v_negotiation.client_id;
  SELECT cv.* INTO v_vehicle FROM public.client_vehicles AS cv WHERE cv.id = v_negotiation.client_vehicle_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Veículo da negociação inexistente' USING ERRCODE = 'P0002';
  END IF;

  v_input := p_document -> 'input';
  v_result := p_document -> 'result';
  IF (v_input ->> 'data') IS NULL OR (v_input ->> 'base') IS NULL
     OR (v_input ->> 'valor_fipe_centavos') IS NULL THEN
    RAISE EXCEPTION 'Entrada da cotação incompleta' USING ERRCODE = '22023';
  END IF;
  IF v_input ->> 'tipo' IS DISTINCT FROM v_vehicle.vehicle_type
     OR upper(btrim(v_input ->> 'marca')) IS DISTINCT FROM upper(btrim(v_vehicle.make))
     OR upper(btrim(v_input ->> 'modelo')) IS DISTINCT FROM upper(btrim(v_vehicle.model))
     OR NULLIF(v_input ->> 'ano_modelo', '')::integer IS DISTINCT FROM v_vehicle.model_year THEN
    RAISE EXCEPTION 'Entrada do motor diverge do veículo salvo na negociação' USING ERRCODE = '23514';
  END IF;
  v_quote_date := (v_input ->> 'data')::date;
  v_valid_until := v_quote_date + 7;
  v_fipe_cents := (v_input ->> 'valor_fipe_centavos')::bigint;
  IF v_fipe_cents < 0 THEN
    RAISE EXCEPTION 'FIPE não pode ser negativa' USING ERRCODE = '22023';
  END IF;

  v_status := v_result ->> 'status';
  IF v_status NOT IN ('ok', 'fora_da_tabela') THEN
    RAISE EXCEPTION 'Somente resultados ok ou fora_da_tabela podem ser gravados'
      USING ERRCODE = '22023';
  END IF;
  v_regional_id := v_result ->> 'regional';
  v_table_id := v_result ->> 'tabela';
  v_category_id := NULLIF(v_result ->> 'categoria', '');
  v_reason := NULLIF(v_result ->> 'motivo', '');
  v_base_id := v_input ->> 'base';
  v_input_uf := NULLIF(upper(btrim(v_input ->> 'uf')), '');
  IF v_regional_id IS NULL OR v_table_id IS NULL THEN
    RAISE EXCEPTION 'Resultado não identifica regional e tabela' USING ERRCODE = '22023';
  END IF;

  SELECT b.name INTO v_base_name
    FROM public.sales_bases AS b
   WHERE b.id = v_base_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Base inexistente' USING ERRCODE = '23503'; END IF;
  IF v_negotiation.base_id IS NOT NULL AND v_negotiation.base_id <> v_base_id THEN
    RAISE EXCEPTION 'Base da cotação diverge da base da negociação' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.base_regionals AS br
     WHERE br.base_id = v_base_id AND br.regional_id = v_regional_id
  ) THEN
    RAISE EXCEPTION 'Base não atende a regional da cotação' USING ERRCODE = '23514';
  END IF;

  SELECT r.name INTO v_regional_name FROM public.regionals AS r WHERE r.id = v_regional_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Regional inexistente' USING ERRCODE = '23503'; END IF;
  IF v_input_uf IS NOT NULL THEN
    SELECT ru.regional_id INTO v_uf_regional FROM public.regional_ufs AS ru WHERE ru.uf = v_input_uf;
    IF NOT FOUND OR v_uf_regional <> v_regional_id THEN
      RAISE EXCEPTION 'UF não corresponde à regional do resultado' USING ERRCODE = '23514';
    END IF;
  ELSE
    SELECT count(*), min(br.regional_id)
      INTO v_base_region_count, v_base_only_regional
      FROM public.base_regionals AS br WHERE br.base_id = v_base_id;
    IF v_base_region_count <> 1 OR v_base_only_regional <> v_regional_id THEN
      RAISE EXCEPTION 'UF ausente para base que atende mais de uma regional' USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT pt.* INTO v_table
    FROM public.price_tables AS pt
   WHERE pt.id = v_table_id
     AND pt.regional_id = v_regional_id
     AND pt.effective_from <= v_quote_date
     AND (pt.effective_until IS NULL OR pt.effective_until >= v_quote_date);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tabela do resultado não estava vigente na data da cotação' USING ERRCODE = '23514';
  END IF;
  SELECT pt.id INTO v_current_table_id
    FROM public.price_tables AS pt
   WHERE pt.regional_id = v_regional_id
     AND pt.effective_from <= v_quote_date
     AND (pt.effective_until IS NULL OR pt.effective_until >= v_quote_date)
   ORDER BY pt.effective_from DESC
   LIMIT 1;
  IF v_current_table_id IS DISTINCT FROM v_table_id THEN
    RAISE EXCEPTION 'Resultado não usou a tabela vigente mais recente' USING ERRCODE = '23514';
  END IF;

  SELECT count(*) FILTER (WHERE COALESCE((item ->> 'selecionado')::boolean, false)),
         min(item ->> 'plano') FILTER (WHERE COALESCE((item ->> 'selecionado')::boolean, false))
    INTO v_selected_count, v_selected_plan_id
    FROM jsonb_array_elements(COALESCE(v_result -> 'planos', '[]'::jsonb)) AS items(item);
  IF v_selected_count > 1 THEN
    RAISE EXCEPTION 'Resultado contém mais de um plano selecionado' USING ERRCODE = '23514';
  END IF;

  IF v_status = 'ok' THEN
    IF v_selected_count <> 1 OR v_selected_plan_id IS NULL THEN
      RAISE EXCEPTION 'Cotação válida precisa ter exatamente um plano escolhido' USING ERRCODE = '23514';
    END IF;
    IF (v_result ->> 'valida_ate')::date IS DISTINCT FROM v_valid_until THEN
      RAISE EXCEPTION 'Validade do resultado diverge de cotação + 7 dias' USING ERRCODE = '23514';
    END IF;
    v_adhesion_original := (v_result ->> 'adesao_original_centavos')::bigint;
    v_adhesion_final := (v_result ->> 'adesao_final_centavos')::bigint;
    v_participation_type := v_result #>> '{participacao,tipo}';
    v_participation_cents := (v_result #>> '{participacao,valor_centavos}')::bigint;
    v_participation_fixed := CASE WHEN v_participation_type = 'fixa'
      THEN v_participation_cents ELSE NULL END;
    v_participation_bps := CASE WHEN v_participation_type = 'percentual'
      THEN (v_result #>> '{participacao,bps}')::bigint ELSE NULL END;
    v_tracker_required := (v_result ->> 'cobra_rastreador')::boolean;
  ELSE
    IF v_reason NOT IN ('nao_coberto', 'ano_nao_coberto', 'sem_faixa', 'acima_do_teto') THEN
      RAISE EXCEPTION 'Motivo de não cobertura inválido' USING ERRCODE = '22023';
    END IF;
    IF v_selected_count <> 0 THEN
      RAISE EXCEPTION 'Cotação fora da tabela não pode ter plano escolhido' USING ERRCODE = '23514';
    END IF;
    v_selected_plan_id := NULL;
  END IF;

  INSERT INTO public.quotes (
    negotiation_id, owner_id, created_by, client_id, client_vehicle_id,
    sales_base_id, regional_id, requested_uf, price_table_id, category_id,
    selected_plan_id, quote_date, valid_until, status, outside_reason,
    fipe_value_cents, adhesion_original_cents, adhesion_final_cents,
    participation_type, participation_fixed_cents, participation_bps,
    participation_cents, tracker_required, engine_version, created_at
  ) VALUES (
    v_negotiation.id, v_negotiation.owner_id, p_created_by,
    v_negotiation.client_id, v_negotiation.client_vehicle_id,
    v_base_id, v_regional_id, v_input_uf, v_table_id, v_category_id,
    v_selected_plan_id, v_quote_date, v_valid_until, v_status, v_reason,
    v_fipe_cents, v_adhesion_original, v_adhesion_final,
    v_participation_type, v_participation_fixed, v_participation_bps,
    v_participation_cents, v_tracker_required, p_engine_version, v_created_at
  )
  RETURNING id, quotes.quote_number INTO v_new_quote_id, v_new_quote_number;

  v_enriched_result := v_result || jsonb_build_object('valida_ate', v_valid_until::text);
  v_payload := p_document || jsonb_build_object(
    'schema_version', 1,
    'engine_version', p_engine_version,
    'created_at', v_created_at,
    'created_by', jsonb_build_object(
      'id', p_created_by,
      'display_name', v_actor.display_name,
      'role', v_actor.role
    ),
    'quote_number', v_new_quote_number,
    'quote_date', v_quote_date,
    'valid_until', v_valid_until,
    'customer', jsonb_build_object(
      'id', v_client.id, 'full_name', v_client.full_name,
      'phone', v_client.phone, 'email', v_client.email
    ),
    'vehicle', jsonb_build_object(
      'id', v_vehicle.id, 'plate', v_vehicle.plate,
      'vehicle_type', v_vehicle.vehicle_type, 'make', v_vehicle.make,
      'model', v_vehicle.model, 'version', v_vehicle.vehicle_version,
      'model_year', v_vehicle.model_year, 'fipe_code', v_vehicle.fipe_code,
      'fipe_value_cents', v_fipe_cents, 'circulation_uf', v_input_uf
    ),
    'seller', jsonb_build_object(
      'display_name', v_actor.display_name,
      'business_whatsapp', v_actor.business_whatsapp
    ),
    'base', jsonb_build_object('id', v_base_id, 'name', v_base_name),
    'regional', jsonb_build_object('id', v_regional_id, 'name', v_regional_name),
    'price_table', jsonb_build_object(
      'id', v_table.id, 'name', v_table.name,
      'effective_from', v_table.effective_from,
      'effective_until', v_table.effective_until,
      'vehicle_list_id', v_table.vehicle_list_id
    ),
    'result', v_enriched_result
  );

  INSERT INTO public.quote_snapshots (quote_id, schema_version, engine_version, payload, created_at)
  VALUES (v_new_quote_id, 1, p_engine_version, v_payload, v_created_at);

  FOR v_plan IN
    SELECT item FROM jsonb_array_elements(COALESCE(v_enriched_result -> 'planos', '[]'::jsonb)) AS plans(item)
  LOOP
    INSERT INTO public.quote_plan_snapshots (
      quote_id, regional_id, plan_id, plan_name, position, selected,
      monthly_original_cents, additionals_cents, coupon_percent,
      monthly_final_cents, adhesion_original_cents, adhesion_final_cents
    ) VALUES (
      v_new_quote_id, v_regional_id, v_plan ->> 'plano', v_plan ->> 'nome',
      (SELECT count(*)::integer FROM public.quote_plan_snapshots AS existing WHERE existing.quote_id = v_new_quote_id),
      COALESCE((v_plan ->> 'selecionado')::boolean, false),
      (v_plan ->> 'mensalidade_original_centavos')::bigint,
      (v_plan ->> 'adicionais_centavos')::bigint,
      (v_plan ->> 'cupom_pct')::smallint,
      (v_plan ->> 'mensalidade_final_centavos')::bigint,
      (v_plan ->> 'adesao_original_centavos')::bigint,
      (v_plan ->> 'adesao_final_centavos')::bigint
    ) RETURNING id INTO v_plan_snapshot_id;

    FOR v_item, v_position IN
      SELECT entry.item, entry.ordinality - 1
        FROM jsonb_array_elements(COALESCE(v_plan -> 'servicos', '[]'::jsonb))
             WITH ORDINALITY AS entry(item, ordinality)
    LOOP
      INSERT INTO public.quote_service_snapshots (
        quote_plan_snapshot_id, quote_id, position, service_id,
        service_name, detail, display_text
      ) VALUES (
        v_plan_snapshot_id, v_new_quote_id, v_position::integer,
        v_item ->> 'servico', v_item ->> 'nome',
        v_item ->> 'detalhe', v_item ->> 'texto'
      );
    END LOOP;

    FOR v_item, v_position IN
      SELECT entry.item, entry.ordinality - 1
        FROM jsonb_array_elements(COALESCE(v_plan -> 'adicionais', '[]'::jsonb))
             WITH ORDINALITY AS entry(item, ordinality)
    LOOP
      INSERT INTO public.quote_additional_snapshots (
        quote_plan_snapshot_id, quote_id, position, additional_id,
        additional_name, price_cents, marked
      ) VALUES (
        v_plan_snapshot_id, v_new_quote_id, v_position::integer,
        v_item ->> 'adicional', v_item ->> 'nome',
        (v_item ->> 'preco_centavos')::bigint,
        (v_item ->> 'marcado')::boolean
      );
    END LOOP;
  END LOOP;

  INSERT INTO public.negotiation_events (
    negotiation_id, actor_id, event_type, metadata, occurred_at
  ) VALUES (
    v_negotiation.id, p_created_by, 'cotacao_gerada',
    jsonb_build_object('quote_id', v_new_quote_id, 'quote_number', v_new_quote_number),
    v_created_at
  );

  RETURN QUERY SELECT v_new_quote_id, v_new_quote_number;
END;
$function$;
REVOKE ALL ON FUNCTION public.persist_quote_snapshot(uuid, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.persist_quote_snapshot(uuid, uuid, text, jsonb) TO service_role;
COMMENT ON FUNCTION public.persist_quote_snapshot(uuid, uuid, text, jsonb) IS 'Persiste cotação, snapshot e projeções em uma única transação; apenas backend confiável.';

CREATE FUNCTION public.publish_quote_proposal(p_quote_id uuid, p_token_hash bytea, p_actor_id uuid)
RETURNS TABLE (proposal_id uuid, expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_snapshot jsonb;
  v_actor public.profiles%ROWTYPE;
  v_payload jsonb;
  v_expiration timestamptz;
  v_proposal_id uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Esta função só pode ser chamada pelo backend confiável'
      USING ERRCODE = '42501';
  END IF;
  IF p_token_hash IS NULL OR octet_length(p_token_hash) <> 32 THEN
    RAISE EXCEPTION 'Hash SHA-256 do token inválido' USING ERRCODE = '22023';
  END IF;

  SELECT qs.payload INTO v_snapshot
    FROM public.quote_snapshots AS qs
   WHERE qs.quote_id = p_quote_id;
  IF NOT FOUND OR v_snapshot #>> '{result,status}' <> 'ok' THEN
    RAISE EXCEPTION 'Cotação inexistente ou sem proposta disponível' USING ERRCODE = 'P0002';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.quotes AS q WHERE q.id = p_quote_id
  ) THEN
    RAISE EXCEPTION 'Cotação inexistente' USING ERRCODE = 'P0002';
  END IF;
  IF (v_snapshot #>> '{valid_until}')::date < current_date THEN
    RAISE EXCEPTION 'Cotação expirada' USING ERRCODE = '22023';
  END IF;
  SELECT p.* INTO v_actor FROM public.profiles AS p WHERE p.id = p_actor_id AND p.is_active;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.quotes AS q
     WHERE q.id = p_quote_id
       AND (p_actor_id = q.owner_id OR v_actor.role = 'admin')
  ) THEN
    RAISE EXCEPTION 'Autor não pode publicar esta cotação' USING ERRCODE = '42501';
  END IF;

  -- Derive every customer-facing value from the immutable authoritative snapshot.
  v_payload := jsonb_build_object(
    'quote_number', v_snapshot -> 'quote_number',
    'quote_date', v_snapshot -> 'quote_date',
    'valid_until', v_snapshot -> 'valid_until',
    'customer_name', v_snapshot #> '{customer,full_name}',
    'vehicle', jsonb_build_object(
      'plate', v_snapshot #> '{vehicle,plate}',
      'type', v_snapshot #> '{vehicle,vehicle_type}',
      'make', v_snapshot #> '{vehicle,make}',
      'model', v_snapshot #> '{vehicle,model}',
      'version', v_snapshot #> '{vehicle,version}',
      'model_year', v_snapshot #> '{vehicle,model_year}',
      'fipe_code', v_snapshot #> '{vehicle,fipe_code}',
      'fipe_value_cents', v_snapshot #> '{vehicle,fipe_value_cents}',
      'circulation_uf', v_snapshot #> '{vehicle,circulation_uf}'
    ),
    'fipe_value_cents', v_snapshot #> '{vehicle,fipe_value_cents}',
    'uf', v_snapshot #> '{vehicle,circulation_uf}',
    'regional', v_snapshot #> '{regional,name}',
    'price_table', jsonb_build_object(
      'name', v_snapshot #> '{price_table,name}',
      'effective_from', v_snapshot #> '{price_table,effective_from}',
      'effective_until', v_snapshot #> '{price_table,effective_until}'
    ),
    'adhesion_original_cents', v_snapshot #> '{result,adesao_original_centavos}',
    'adhesion_final_cents', v_snapshot #> '{result,adesao_final_centavos}',
    'participation', v_snapshot #> '{result,participacao}',
    'tracker_required', v_snapshot #> '{result,cobra_rastreador}',
    'selected_plan', (
      SELECT item -> 'nome' FROM jsonb_array_elements(COALESCE(v_snapshot #> '{result,planos}', '[]'::jsonb)) AS plans(item)
       WHERE COALESCE((item ->> 'selecionado')::boolean, false)
       LIMIT 1
    ),
    'plans', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'name', plan.item -> 'nome',
        'selected', COALESCE((plan.item ->> 'selecionado')::boolean, false),
        'monthly_original_cents', plan.item -> 'mensalidade_original_centavos',
        'additionals_cents', plan.item -> 'adicionais_centavos',
        'coupon_percent', plan.item -> 'cupom_pct',
        'monthly_final_cents', plan.item -> 'mensalidade_final_centavos',
        'adhesion_original_cents', plan.item -> 'adesao_original_centavos',
        'adhesion_final_cents', plan.item -> 'adesao_final_centavos',
        'services', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'name', service.item -> 'nome',
            'detail', service.item -> 'detalhe',
            'text', service.item -> 'texto'
          ) ORDER BY service.ordinality)
            FROM jsonb_array_elements(COALESCE(plan.item -> 'servicos', '[]'::jsonb))
                 WITH ORDINALITY AS service(item, ordinality)
        ), '[]'::jsonb),
        'additionals', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'name', additional.item -> 'nome',
            'price_cents', additional.item -> 'preco_centavos',
            'selected', COALESCE((additional.item ->> 'marcado')::boolean, false)
          ) ORDER BY additional.ordinality)
            FROM jsonb_array_elements(COALESCE(plan.item -> 'adicionais', '[]'::jsonb))
                 WITH ORDINALITY AS additional(item, ordinality)
        ), '[]'::jsonb)
      ) ORDER BY plan.ordinality)
        FROM jsonb_array_elements(COALESCE(v_snapshot #> '{result,planos}', '[]'::jsonb))
             WITH ORDINALITY AS plan(item, ordinality)
    ), '[]'::jsonb),
    'seller', v_snapshot -> 'seller'
  );

  v_expiration := ((v_snapshot ->> 'valid_until')::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo';
  UPDATE public.public_proposals
     SET revoked_at = clock_timestamp()
   WHERE quote_id = p_quote_id AND revoked_at IS NULL;

  INSERT INTO public.public_proposals (
    quote_id, token_hash, public_payload, created_by, expires_at
  ) VALUES (
    p_quote_id, p_token_hash, v_payload, p_actor_id, v_expiration
  ) RETURNING id INTO v_proposal_id;

  RETURN QUERY SELECT v_proposal_id, v_expiration;
END;
$function$;
REVOKE ALL ON FUNCTION public.publish_quote_proposal(uuid, bytea, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_quote_proposal(uuid, bytea, uuid) TO service_role;

CREATE FUNCTION public.get_public_proposal(p_token text)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $function$
  SELECT pp.public_payload
    FROM public.public_proposals AS pp
   WHERE p_token ~ '^[0-9a-fA-F]{64}$'
     AND pp.token_hash = extensions.digest(convert_to(lower(p_token), 'UTF8'), 'sha256')
     AND pp.revoked_at IS NULL
     AND pp.expires_at > statement_timestamp()
   LIMIT 1;
$function$;
REVOKE ALL ON FUNCTION public.get_public_proposal(text) FROM PUBLIC, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_proposal(text) TO anon, authenticated;
COMMENT ON FUNCTION public.get_public_proposal(text) IS 'Única leitura pública: valida token SHA-256, validade e revogação e retorna somente a projeção pública.';

CREATE FUNCTION public.revoke_public_proposal(p_proposal_id uuid, p_actor_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
DECLARE
  v_owner_id uuid;
  v_actor_role text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Esta função só pode ser chamada pelo backend confiável'
      USING ERRCODE = '42501';
  END IF;
  SELECT q.owner_id INTO v_owner_id
    FROM public.public_proposals AS pp
    JOIN public.quotes AS q ON q.id = pp.quote_id
   WHERE pp.id = p_proposal_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Publicação inexistente' USING ERRCODE = 'P0002'; END IF;
  SELECT p.role INTO v_actor_role
    FROM public.profiles AS p WHERE p.id = p_actor_id AND p.is_active;
  IF NOT FOUND OR (p_actor_id <> v_owner_id AND v_actor_role <> 'admin') THEN
    RAISE EXCEPTION 'Autor não pode revogar esta proposta' USING ERRCODE = '42501';
  END IF;
  UPDATE public.public_proposals
     SET revoked_at = COALESCE(revoked_at, clock_timestamp())
   WHERE id = p_proposal_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.revoke_public_proposal(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_public_proposal(uuid, uuid) TO service_role;

-- RLS helpers and function ACLs are defined before policies are installed.
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

CREATE POLICY profiles_read_self_or_admin ON public.profiles
  FOR SELECT TO authenticated
  USING ((SELECT public.is_active_user()) AND (id = (SELECT auth.uid()) OR (SELECT public.is_admin())));
CREATE POLICY profiles_update_self ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) AND (SELECT public.is_active_user()))
  WITH CHECK (id = (SELECT auth.uid()) AND (SELECT public.is_active_user()));
CREATE POLICY profiles_admin_update ON public.profiles
  FOR UPDATE TO authenticated
  USING ((SELECT public.is_active_user()) AND (SELECT public.is_admin()))
  WITH CHECK ((SELECT public.is_active_user()) AND (SELECT public.is_admin()));

DO $catalog_policies$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'regionals', 'sales_bases', 'vehicle_categories', 'services',
    'additionals', 'plans'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT public.is_active_user()) AND (is_active OR (SELECT public.is_admin())))',
      v_table || '_read', v_table
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING ((SELECT public.is_active_user()) AND (SELECT public.is_admin())) WITH CHECK ((SELECT public.is_active_user()) AND (SELECT public.is_admin()))',
      v_table || '_admin_manage', v_table
    );
  END LOOP;

  FOREACH v_table IN ARRAY ARRAY[
    'quote_dataset_metadata', 'regional_ufs', 'base_regionals', 'additional_conflicts', 'plan_regions',
    'plan_services', 'plan_additionals', 'vehicle_lists', 'vehicle_list_entries',
    'vehicle_families', 'vehicle_versions', 'price_tables',
    'price_table_category_ceilings', 'price_bands', 'price_band_plan_prices'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT public.is_active_user()))',
      v_table || '_read', v_table
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING ((SELECT public.is_active_user()) AND (SELECT public.is_admin())) WITH CHECK ((SELECT public.is_active_user()) AND (SELECT public.is_admin()))',
      v_table || '_admin_manage', v_table
    );
  END LOOP;
END;
$catalog_policies$;

CREATE POLICY configuration_audit_admin_read ON public.configuration_audit_log
  FOR SELECT TO authenticated USING ((SELECT public.is_active_user()) AND (SELECT public.is_admin()));

DO $owned_data_policies$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['clients', 'client_vehicles', 'negotiations'] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING ((SELECT public.is_active_user()) AND owner_id = (SELECT auth.uid())) WITH CHECK ((SELECT public.is_active_user()) AND owner_id = (SELECT auth.uid()))',
      v_table || '_owner_manage', v_table
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING ((SELECT public.is_active_user()) AND (SELECT public.is_admin())) WITH CHECK ((SELECT public.is_active_user()) AND (SELECT public.is_admin()))',
      v_table || '_admin_manage', v_table
    );
  END LOOP;
END;
$owned_data_policies$;

CREATE POLICY negotiation_events_owner_or_admin_read ON public.negotiation_events
  FOR SELECT TO authenticated
  USING (
    (SELECT public.is_active_user()) AND ((SELECT public.is_admin()) OR EXISTS (
      SELECT 1 FROM public.negotiations AS n
       WHERE n.id = negotiation_id AND n.owner_id = (SELECT auth.uid())
    ))
  );
CREATE POLICY negotiation_events_actor_insert ON public.negotiation_events
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.is_active_user()) AND actor_id = (SELECT auth.uid()) AND (
      (SELECT public.is_admin()) OR EXISTS (
        SELECT 1 FROM public.negotiations AS n
         WHERE n.id = negotiation_id AND n.owner_id = (SELECT auth.uid())
      )
    )
  );

CREATE POLICY quotes_owner_or_admin_read ON public.quotes
  FOR SELECT TO authenticated
  USING ((SELECT public.is_active_user()) AND (owner_id = (SELECT auth.uid()) OR (SELECT public.is_admin())));

DO $snapshot_select_policies$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'quote_snapshots', 'quote_plan_snapshots',
    'quote_service_snapshots', 'quote_additional_snapshots'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT public.is_active_user()) AND ((SELECT public.is_admin()) OR EXISTS (SELECT 1 FROM public.quotes AS q WHERE q.id = quote_id AND q.owner_id = (SELECT auth.uid()))))',
      v_table || '_owner_or_admin_read', v_table
    );
  END LOOP;
END;
$snapshot_select_policies$;

CREATE POLICY public_proposals_owner_or_admin_read ON public.public_proposals
  FOR SELECT TO authenticated
  USING (
    (SELECT public.is_active_user()) AND ((SELECT public.is_admin()) OR EXISTS (
      SELECT 1 FROM public.quotes AS q
       WHERE q.id = quote_id AND q.owner_id = (SELECT auth.uid())
    ))
  );

-- The role has no direct access to the token hash or public payload column.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON
  public.profiles,
  public.quote_dataset_metadata,
  public.regionals, public.regional_ufs, public.sales_bases, public.base_regionals,
  public.vehicle_categories, public.services, public.additionals,
  public.additional_conflicts, public.plans, public.plan_regions,
  public.plan_services, public.plan_additionals,
  public.vehicle_lists, public.vehicle_list_entries, public.vehicle_families,
  public.vehicle_versions, public.price_tables, public.price_table_category_ceilings,
  public.price_bands, public.price_band_plan_prices,
  public.clients, public.client_vehicles, public.negotiations,
  public.negotiation_events, public.quotes, public.quote_snapshots,
  public.quote_plan_snapshots, public.quote_service_snapshots,
  public.quote_additional_snapshots, public.configuration_audit_log
TO authenticated;

GRANT INSERT, UPDATE, DELETE ON
  public.regionals, public.regional_ufs, public.sales_bases, public.base_regionals,
  public.vehicle_categories, public.services, public.additionals,
  public.additional_conflicts, public.plans, public.plan_regions,
  public.plan_services, public.plan_additionals,
  public.vehicle_lists, public.vehicle_list_entries, public.vehicle_families,
  public.vehicle_versions, public.price_tables, public.price_table_category_ceilings,
  public.price_bands, public.price_band_plan_prices
TO authenticated;

GRANT UPDATE (display_name, business_whatsapp) ON public.profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.clients, public.client_vehicles, public.negotiations
TO authenticated;
GRANT INSERT ON public.negotiation_events TO authenticated;
GRANT SELECT (id, quote_id, created_by, created_at, expires_at, revoked_at)
  ON public.public_proposals TO authenticated;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated, service_role;

-- SECURITY DEFINER persistence functions own their writes; browser roles cannot insert snapshots.
REVOKE INSERT, UPDATE, DELETE ON
  public.negotiation_events, public.quotes, public.quote_snapshots,
  public.quote_plan_snapshots, public.quote_service_snapshots,
  public.quote_additional_snapshots, public.public_proposals,
  public.configuration_audit_log
FROM authenticated, service_role;
