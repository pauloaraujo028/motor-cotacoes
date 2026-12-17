-- Stage 2 / 2: vehicle reference lists and effective-dated price tables.
-- Vehicle names and their normalized search keys are stored separately so imports
-- can preserve the source strings while matching with the quote engine's rules.

CREATE TABLE public.vehicle_lists (
  id text PRIMARY KEY CHECK (length(btrim(id)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.vehicle_lists IS 'Listas versionadas referenciadas por tabelas de preço.';

CREATE TABLE public.vehicle_list_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  vehicle_list_id text NOT NULL REFERENCES public.vehicle_lists (id) ON DELETE CASCADE,
  category_id text NOT NULL REFERENCES public.vehicle_categories (id) ON DELETE RESTRICT,
  brand_name text NOT NULL CHECK (length(btrim(brand_name)) > 0),
  normalized_brand text NOT NULL CHECK (length(btrim(normalized_brand)) > 0),
  position integer NOT NULL CHECK (position >= 0),
  minimum_model_year integer CHECK (minimum_model_year IS NULL OR minimum_model_year > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, vehicle_list_id, category_id),
  UNIQUE (vehicle_list_id, category_id, position)
);
COMMENT ON TABLE public.vehicle_list_entries IS 'Registro de marca por lista e categoria, incluindo ano mínimo.';

CREATE TABLE public.vehicle_families (
  vehicle_list_entry_id bigint NOT NULL REFERENCES public.vehicle_list_entries (id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  family_name text NOT NULL CHECK (length(btrim(family_name)) > 0),
  normalized_family text NOT NULL CHECK (length(btrim(normalized_family)) > 0),
  PRIMARY KEY (vehicle_list_entry_id, position)
);
COMMENT ON TABLE public.vehicle_families IS 'Prefixos de família e sua posição na lista oficial.';

CREATE TABLE public.vehicle_versions (
  vehicle_list_entry_id bigint NOT NULL REFERENCES public.vehicle_list_entries (id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position >= 0),
  version_name text NOT NULL CHECK (length(btrim(version_name)) > 0),
  normalized_version text NOT NULL CHECK (length(btrim(normalized_version)) > 0),
  PRIMARY KEY (vehicle_list_entry_id, position)
);
COMMENT ON TABLE public.vehicle_versions IS 'Versões exatas de veículo e sua posição na lista oficial.';

CREATE TABLE public.price_tables (
  id text PRIMARY KEY CHECK (length(btrim(id)) > 0),
  regional_id text NOT NULL REFERENCES public.regionals (id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  effective_from date NOT NULL,
  effective_until date,
  default_adhesion_cents bigint NOT NULL CHECK (default_adhesion_cents >= 0),
  vehicle_list_id text NOT NULL REFERENCES public.vehicle_lists (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_until IS NULL OR effective_until >= effective_from),
  UNIQUE (regional_id, effective_from),
  UNIQUE (id, regional_id)
);
COMMENT ON TABLE public.price_tables IS 'Tabela de preços com vigência inclusiva e referência explícita à lista de veículos.';

CREATE TABLE public.price_table_category_ceilings (
  price_table_id text NOT NULL REFERENCES public.price_tables (id) ON DELETE RESTRICT,
  category_id text NOT NULL REFERENCES public.vehicle_categories (id) ON DELETE RESTRICT,
  ceiling_cents bigint NOT NULL CHECK (ceiling_cents >= 0),
  PRIMARY KEY (price_table_id, category_id)
);
COMMENT ON TABLE public.price_table_category_ceilings IS 'Teto FIPE por categoria quando definido na tabela oficial.';

CREATE TABLE public.price_bands (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  price_table_id text NOT NULL REFERENCES public.price_tables (id) ON DELETE RESTRICT,
  category_id text NOT NULL REFERENCES public.vehicle_categories (id) ON DELETE RESTRICT,
  fipe_from_cents bigint NOT NULL CHECK (fipe_from_cents >= 0),
  fipe_until_cents bigint NOT NULL CHECK (fipe_until_cents >= fipe_from_cents),
  adhesion_cents bigint CHECK (adhesion_cents IS NULL OR adhesion_cents >= 0),
  participation_type text NOT NULL CHECK (participation_type IN ('fixa', 'percentual')),
  participation_fixed_cents bigint,
  participation_bps bigint,
  tracker_required boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (participation_type = 'fixa'
      AND participation_fixed_cents IS NOT NULL AND participation_fixed_cents >= 0
      AND participation_bps IS NULL)
    OR
    (participation_type = 'percentual'
      AND participation_fixed_cents IS NULL
      AND participation_bps IS NOT NULL AND participation_bps >= 0)
  ),
  UNIQUE (id, price_table_id),
  UNIQUE (price_table_id, category_id, fipe_from_cents),
  CONSTRAINT price_bands_no_inclusive_overlap
    EXCLUDE USING gist (
      price_table_id WITH =,
      category_id WITH =,
      int8range(fipe_from_cents, fipe_until_cents, '[]') WITH &&
    )
);
COMMENT ON TABLE public.price_bands IS 'Faixas FIPE inclusivas; faixas da mesma tabela/categoria não podem se sobrepor.';

CREATE TABLE public.price_band_plan_prices (
  price_band_id bigint NOT NULL,
  price_table_id text NOT NULL,
  plan_id text NOT NULL REFERENCES public.plans (id) ON DELETE RESTRICT,
  monthly_cents bigint NOT NULL CHECK (monthly_cents >= 0),
  PRIMARY KEY (price_band_id, plan_id),
  FOREIGN KEY (price_band_id, price_table_id)
    REFERENCES public.price_bands (id, price_table_id) ON DELETE RESTRICT
);
COMMENT ON TABLE public.price_band_plan_prices IS 'Mensalidade de cada plano presente em uma faixa.';

CREATE INDEX vehicle_list_entries_lookup_idx
  ON public.vehicle_list_entries (vehicle_list_id, category_id, normalized_brand, position);
CREATE INDEX vehicle_families_prefix_idx
  ON public.vehicle_families (vehicle_list_entry_id, normalized_family text_pattern_ops);
CREATE INDEX vehicle_versions_exact_idx
  ON public.vehicle_versions (vehicle_list_entry_id, normalized_version);
CREATE INDEX price_tables_current_lookup_idx
  ON public.price_tables (regional_id, effective_from DESC, effective_until);
CREATE INDEX price_table_ceilings_category_idx
  ON public.price_table_category_ceilings (category_id, price_table_id);
CREATE INDEX price_bands_lookup_idx
  ON public.price_bands (price_table_id, category_id, fipe_from_cents, fipe_until_cents);
CREATE INDEX price_band_plan_prices_plan_idx
  ON public.price_band_plan_prices (plan_id, price_band_id);

CREATE FUNCTION public.validate_band_plan_region()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_regional_id text;
BEGIN
  SELECT pt.regional_id
    INTO v_regional_id
    FROM public.price_bands AS pb
    JOIN public.price_tables AS pt ON pt.id = pb.price_table_id
   WHERE pb.id = NEW.price_band_id;

  IF v_regional_id IS NULL THEN
    RAISE EXCEPTION 'Faixa de preço inexistente: %', NEW.price_band_id
      USING ERRCODE = '23503';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.plan_regions AS pr
     WHERE pr.plan_id = NEW.plan_id AND pr.regional_id = v_regional_id
  ) THEN
    RAISE EXCEPTION 'Plano % não atende a regional % da tabela', NEW.plan_id, v_regional_id
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.validate_band_plan_region() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER price_band_plan_prices_validate_region
  BEFORE INSERT OR UPDATE ON public.price_band_plan_prices
  FOR EACH ROW EXECUTE FUNCTION public.validate_band_plan_region();

ALTER TABLE public.vehicle_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_list_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_table_category_ceilings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_bands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_band_plan_prices ENABLE ROW LEVEL SECURITY;
