-- Stage 2 / 4: immutable quotation snapshots, searchable projections and public proposals.
-- Quote generation and all relational projections are written by one SQL function/transaction.

CREATE TABLE public.quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  negotiation_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  client_id uuid NOT NULL,
  client_vehicle_id uuid NOT NULL,
  sales_base_id text NOT NULL,
  regional_id text NOT NULL,
  requested_uf text,
  price_table_id text NOT NULL,
  category_id text REFERENCES public.vehicle_categories (id) ON DELETE RESTRICT,
  selected_plan_id text,
  quote_date date NOT NULL,
  valid_until date NOT NULL,
  status text NOT NULL CHECK (status IN ('ok', 'fora_da_tabela')),
  outside_reason text CHECK (
    outside_reason IS NULL OR outside_reason IN
      ('nao_coberto', 'ano_nao_coberto', 'sem_faixa', 'acima_do_teto')
  ),
  fipe_value_cents bigint NOT NULL CHECK (fipe_value_cents >= 0),
  adhesion_original_cents bigint CHECK (adhesion_original_cents IS NULL OR adhesion_original_cents >= 0),
  adhesion_final_cents bigint CHECK (adhesion_final_cents IS NULL OR adhesion_final_cents >= 0),
  participation_type text CHECK (participation_type IS NULL OR participation_type IN ('fixa', 'percentual')),
  participation_fixed_cents bigint CHECK (participation_fixed_cents IS NULL OR participation_fixed_cents >= 0),
  participation_bps bigint CHECK (participation_bps IS NULL OR participation_bps >= 0),
  participation_cents bigint CHECK (participation_cents IS NULL OR participation_cents >= 0),
  tracker_required boolean,
  engine_version text NOT NULL CHECK (length(btrim(engine_version)) > 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (negotiation_id, owner_id)
    REFERENCES public.negotiations (id, owner_id) ON DELETE RESTRICT,
  FOREIGN KEY (client_vehicle_id, client_id, owner_id)
    REFERENCES public.client_vehicles (id, client_id, owner_id) ON DELETE RESTRICT,
  FOREIGN KEY (sales_base_id, regional_id)
    REFERENCES public.base_regionals (base_id, regional_id) ON DELETE RESTRICT,
  FOREIGN KEY (price_table_id, regional_id)
    REFERENCES public.price_tables (id, regional_id) ON DELETE RESTRICT,
  FOREIGN KEY (requested_uf, regional_id)
    REFERENCES public.regional_ufs (uf, regional_id) ON DELETE RESTRICT,
  FOREIGN KEY (selected_plan_id, regional_id)
    REFERENCES public.plan_regions (plan_id, regional_id) ON DELETE RESTRICT,
  CHECK (valid_until = quote_date + 7),
  CHECK (
    (status = 'ok' AND outside_reason IS NULL AND category_id IS NOT NULL
      AND selected_plan_id IS NOT NULL
      AND adhesion_original_cents IS NOT NULL AND adhesion_final_cents IS NOT NULL
      AND participation_type IS NOT NULL AND participation_cents IS NOT NULL
      AND tracker_required IS NOT NULL)
    OR
    (status = 'fora_da_tabela' AND outside_reason IS NOT NULL AND selected_plan_id IS NULL)
  ),
  CHECK (
    (participation_type IS NULL AND participation_fixed_cents IS NULL AND participation_bps IS NULL)
    OR
    (participation_type = 'fixa' AND participation_fixed_cents IS NOT NULL AND participation_bps IS NULL)
    OR
    (participation_type = 'percentual' AND participation_fixed_cents IS NULL AND participation_bps IS NOT NULL)
  ),
  UNIQUE (id, owner_id),
  UNIQUE (id, regional_id)
);
COMMENT ON TABLE public.quotes IS 'Envelope pesquisável da cotação; número gerado pelo banco e linha imutável.';
COMMENT ON COLUMN public.quotes.quote_number IS 'Sequência global gerada por identity; pode ter lacunas após rollback.';

CREATE TABLE public.quote_snapshots (
  quote_id uuid PRIMARY KEY REFERENCES public.quotes (id) ON DELETE RESTRICT,
  schema_version smallint NOT NULL CHECK (schema_version > 0),
  engine_version text NOT NULL CHECK (length(btrim(engine_version)) > 0),
  payload jsonb NOT NULL CHECK (
    jsonb_typeof(payload) = 'object'
    AND payload ? 'input'
    AND payload ? 'result'
    AND payload ? 'customer'
    AND payload ? 'vehicle'
    AND payload ? 'base'
    AND payload ? 'regional'
    AND payload ? 'price_table'
    AND payload ? 'seller'
    AND payload ? 'created_by'
    AND payload ? 'quote_date'
    AND payload ? 'valid_until'
    AND payload ? 'schema_version'
    AND payload ? 'engine_version'
    AND jsonb_typeof(payload -> 'seller') = 'object'
    AND COALESCE(length(btrim(payload #>> '{seller,display_name}')) > 0, false)
    AND COALESCE(length(btrim(payload #>> '{seller,business_whatsapp}')) > 0, false)
  ),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (COALESCE((payload ->> 'schema_version')::smallint = schema_version, false)),
  CHECK (payload ->> 'engine_version' = engine_version)
);
COMMENT ON TABLE public.quote_snapshots IS 'Fonte histórica autoritativa JSONB, versionada e imutável.';

CREATE FUNCTION public.require_quote_snapshot()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.quote_snapshots AS qs WHERE qs.quote_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'Cotação % precisa de snapshot na mesma transação', NEW.id
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.require_quote_snapshot() FROM PUBLIC, anon, authenticated, service_role;
CREATE CONSTRAINT TRIGGER quote_requires_snapshot
  AFTER INSERT ON public.quotes
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.require_quote_snapshot();

CREATE TABLE public.quote_plan_snapshots (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quote_id uuid NOT NULL,
  regional_id text NOT NULL,
  plan_id text NOT NULL,
  plan_name text NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  selected boolean NOT NULL,
  monthly_original_cents bigint NOT NULL CHECK (monthly_original_cents >= 0),
  additionals_cents bigint NOT NULL CHECK (additionals_cents >= 0),
  coupon_percent smallint NOT NULL CHECK (coupon_percent IN (0, 5, 10, 15)),
  monthly_final_cents bigint NOT NULL CHECK (monthly_final_cents >= 0),
  adhesion_original_cents bigint NOT NULL CHECK (adhesion_original_cents >= 0),
  adhesion_final_cents bigint NOT NULL CHECK (adhesion_final_cents >= 0),
  FOREIGN KEY (quote_id, regional_id)
    REFERENCES public.quotes (id, regional_id) ON DELETE RESTRICT,
  FOREIGN KEY (plan_id, regional_id)
    REFERENCES public.plan_regions (plan_id, regional_id) ON DELETE RESTRICT,
  UNIQUE (quote_id, plan_id),
  UNIQUE (quote_id, position),
  UNIQUE (id, quote_id)
);
COMMENT ON TABLE public.quote_plan_snapshots IS 'Projeção consultável dos valores congelados por plano.';

CREATE TABLE public.quote_service_snapshots (
  quote_plan_snapshot_id bigint NOT NULL,
  quote_id uuid NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  service_id text NOT NULL REFERENCES public.services (id) ON DELETE RESTRICT,
  service_name text NOT NULL,
  detail text,
  display_text text NOT NULL,
  PRIMARY KEY (quote_plan_snapshot_id, position),
  FOREIGN KEY (quote_plan_snapshot_id, quote_id)
    REFERENCES public.quote_plan_snapshots (id, quote_id) ON DELETE RESTRICT
);
COMMENT ON TABLE public.quote_service_snapshots IS 'Serviços e textos congelados na composição da cotação.';

CREATE TABLE public.quote_additional_snapshots (
  quote_plan_snapshot_id bigint NOT NULL,
  quote_id uuid NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  additional_id text NOT NULL REFERENCES public.additionals (id) ON DELETE RESTRICT,
  additional_name text NOT NULL,
  price_cents bigint NOT NULL CHECK (price_cents >= 0),
  marked boolean NOT NULL,
  PRIMARY KEY (quote_plan_snapshot_id, position),
  FOREIGN KEY (quote_plan_snapshot_id, quote_id)
    REFERENCES public.quote_plan_snapshots (id, quote_id) ON DELETE RESTRICT
);
COMMENT ON TABLE public.quote_additional_snapshots IS 'Adicionais ofertados, preço e seleção congelados por plano.';

CREATE TABLE public.public_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL REFERENCES public.quotes (id) ON DELETE RESTRICT,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  public_payload jsonb NOT NULL CHECK (jsonb_typeof(public_payload) = 'object'),
  created_by uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (expires_at > created_at)
);
COMMENT ON TABLE public.public_proposals IS 'Publicações por token: somente hash armazenado e payload explicitamente público.';

CREATE UNIQUE INDEX public_proposals_one_unrevoked_per_quote_idx
  ON public.public_proposals (quote_id) WHERE revoked_at IS NULL;
CREATE INDEX public_proposals_expiry_idx
  ON public.public_proposals (expires_at) WHERE revoked_at IS NULL;
CREATE INDEX quotes_owner_created_idx ON public.quotes (owner_id, created_at DESC);
CREATE INDEX quotes_negotiation_idx ON public.quotes (negotiation_id, quote_number DESC);
CREATE INDEX quotes_regional_date_idx ON public.quotes (regional_id, quote_date DESC);
CREATE INDEX quotes_table_idx ON public.quotes (price_table_id, quote_date DESC);
CREATE INDEX quote_plan_snapshots_selected_idx
  ON public.quote_plan_snapshots (quote_id, selected, position);
CREATE UNIQUE INDEX quote_plan_snapshots_single_selected_idx
  ON public.quote_plan_snapshots (quote_id) WHERE selected;
CREATE INDEX quote_service_snapshots_service_idx
  ON public.quote_service_snapshots (service_id, quote_id);
CREATE INDEX quote_additional_snapshots_additional_idx
  ON public.quote_additional_snapshots (additional_id, quote_id);

CREATE FUNCTION public.reject_immutable_row_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION 'Registro histórico imutável em %.%', TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = '55000';
END;
$function$;
REVOKE ALL ON FUNCTION public.reject_immutable_row_change() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER quotes_immutable
  BEFORE UPDATE OR DELETE ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_row_change();
CREATE TRIGGER quote_snapshots_immutable
  BEFORE UPDATE OR DELETE ON public.quote_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_row_change();
CREATE TRIGGER quote_plan_snapshots_immutable
  BEFORE UPDATE OR DELETE ON public.quote_plan_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_row_change();
CREATE TRIGGER quote_service_snapshots_immutable
  BEFORE UPDATE OR DELETE ON public.quote_service_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_row_change();
CREATE TRIGGER quote_additional_snapshots_immutable
  BEFORE UPDATE OR DELETE ON public.quote_additional_snapshots
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_row_change();
CREATE TRIGGER negotiation_events_immutable
  BEFORE UPDATE OR DELETE ON public.negotiation_events
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_row_change();
CREATE TRIGGER configuration_audit_log_immutable
  BEFORE UPDATE OR DELETE ON public.configuration_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.reject_immutable_row_change();

CREATE FUNCTION public.reject_used_price_table_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_table_id text;
  v_other_table_id text;
BEGIN
  IF TG_TABLE_NAME = 'price_tables' THEN
    v_table_id := CASE WHEN TG_OP = 'INSERT' THEN NEW.id ELSE OLD.id END;
    IF TG_OP = 'UPDATE' AND NEW.id IS DISTINCT FROM OLD.id THEN
      v_other_table_id := NEW.id;
    END IF;
  ELSIF TG_TABLE_NAME IN ('price_bands', 'price_table_category_ceilings') THEN
    v_table_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.price_table_id ELSE NEW.price_table_id END;
    IF TG_OP = 'UPDATE' AND NEW.price_table_id IS DISTINCT FROM OLD.price_table_id THEN
      v_other_table_id := NEW.price_table_id;
    END IF;
  ELSIF TG_TABLE_NAME = 'price_band_plan_prices' THEN
    SELECT pb.price_table_id INTO v_table_id
      FROM public.price_bands AS pb
     WHERE pb.id = CASE WHEN TG_OP = 'INSERT' THEN NEW.price_band_id ELSE OLD.price_band_id END;
    IF TG_OP = 'UPDATE' AND NEW.price_band_id IS DISTINCT FROM OLD.price_band_id THEN
      SELECT pb.price_table_id INTO v_other_table_id
        FROM public.price_bands AS pb WHERE pb.id = NEW.price_band_id;
    END IF;
  END IF;

  IF v_table_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.quotes AS q WHERE q.price_table_id = v_table_id
  ) THEN
    RAISE EXCEPTION 'Tabela de preço % já foi utilizada em cotação e é imutável', v_table_id
      USING ERRCODE = '55000';
  END IF;
  IF v_other_table_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.quotes AS q WHERE q.price_table_id = v_other_table_id
  ) THEN
    RAISE EXCEPTION 'Tabela de preço % já foi utilizada em cotação e é imutável', v_other_table_id
      USING ERRCODE = '55000';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.reject_used_price_table_change() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER price_tables_used_immutable
  BEFORE UPDATE OR DELETE ON public.price_tables
  FOR EACH ROW EXECUTE FUNCTION public.reject_used_price_table_change();
CREATE TRIGGER price_bands_used_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.price_bands
  FOR EACH ROW EXECUTE FUNCTION public.reject_used_price_table_change();
CREATE TRIGGER price_ceilings_used_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.price_table_category_ceilings
  FOR EACH ROW EXECUTE FUNCTION public.reject_used_price_table_change();
CREATE TRIGGER price_band_plan_prices_used_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON public.price_band_plan_prices
  FOR EACH ROW EXECUTE FUNCTION public.reject_used_price_table_change();

ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_plan_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_service_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_additional_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_proposals ENABLE ROW LEVEL SECURITY;
