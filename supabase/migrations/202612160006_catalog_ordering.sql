-- Preserve source array order when loading and rebuilding the official QuoteDataset.
-- This migration intentionally refuses to guess positions for pre-existing rows.

DO $empty_catalog_guard$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.regionals
    UNION ALL SELECT 1 FROM public.regional_ufs
    UNION ALL SELECT 1 FROM public.sales_bases
    UNION ALL SELECT 1 FROM public.base_regionals
    UNION ALL SELECT 1 FROM public.vehicle_categories
    UNION ALL SELECT 1 FROM public.services
    UNION ALL SELECT 1 FROM public.additionals
    UNION ALL SELECT 1 FROM public.additional_conflicts
    UNION ALL SELECT 1 FROM public.plans
    UNION ALL SELECT 1 FROM public.plan_regions
    UNION ALL SELECT 1 FROM public.vehicle_lists
    UNION ALL SELECT 1 FROM public.price_tables
    UNION ALL SELECT 1 FROM public.price_table_category_ceilings
    UNION ALL SELECT 1 FROM public.price_bands
    UNION ALL SELECT 1 FROM public.price_band_plan_prices
  ) THEN
    RAISE EXCEPTION 'Migration 006 exige catálogos ainda vazios; não é seguro inventar posições para dados existentes'
      USING ERRCODE = '55000';
  END IF;
END;
$empty_catalog_guard$;

ALTER TABLE public.regionals ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.regional_ufs ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.sales_bases ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.base_regionals ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.vehicle_categories ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.services ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.additionals ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.plans ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.plan_regions ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.vehicle_lists ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.price_tables ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.price_table_category_ceilings ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.price_bands ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.price_band_plan_prices ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE public.additional_conflicts ADD COLUMN position_additional integer;
ALTER TABLE public.additional_conflicts ADD COLUMN position_conflicting_additional integer;
ALTER TABLE public.additional_conflicts ADD CONSTRAINT additional_conflicts_position_check
  CHECK (
    (position_additional IS NULL OR position_additional >= 0)
    AND (position_conflicting_additional IS NULL OR position_conflicting_additional >= 0)
    AND (position_additional IS NOT NULL OR position_conflicting_additional IS NOT NULL)
  );

ALTER TABLE public.regionals ADD CONSTRAINT regionals_position_unique UNIQUE (position);
ALTER TABLE public.regional_ufs ADD CONSTRAINT regional_ufs_position_unique UNIQUE (regional_id, position);
ALTER TABLE public.sales_bases ADD CONSTRAINT sales_bases_position_unique UNIQUE (position);
ALTER TABLE public.base_regionals ADD CONSTRAINT base_regionals_position_unique UNIQUE (base_id, position);
ALTER TABLE public.vehicle_categories ADD CONSTRAINT vehicle_categories_position_unique UNIQUE (position);
ALTER TABLE public.services ADD CONSTRAINT services_position_unique UNIQUE (position);
ALTER TABLE public.additionals ADD CONSTRAINT additionals_position_unique UNIQUE (position);
ALTER TABLE public.plans ADD CONSTRAINT plans_position_unique UNIQUE (position);
ALTER TABLE public.plan_regions ADD CONSTRAINT plan_regions_position_unique UNIQUE (plan_id, position);
ALTER TABLE public.vehicle_lists ADD CONSTRAINT vehicle_lists_position_unique UNIQUE (position);
ALTER TABLE public.price_tables ADD CONSTRAINT price_tables_position_unique UNIQUE (position);
ALTER TABLE public.price_table_category_ceilings
  ADD CONSTRAINT price_table_category_ceilings_position_unique UNIQUE (price_table_id, position);
ALTER TABLE public.price_bands
  ADD CONSTRAINT price_bands_position_unique UNIQUE (price_table_id, category_id, position);
ALTER TABLE public.price_band_plan_prices
  ADD CONSTRAINT price_band_plan_prices_position_unique UNIQUE (price_band_id, position);
CREATE UNIQUE INDEX additional_conflicts_left_position_unique
  ON public.additional_conflicts (additional_id, position_additional)
  WHERE position_additional IS NOT NULL;
CREATE UNIQUE INDEX additional_conflicts_right_position_unique
  ON public.additional_conflicts (conflicting_additional_id, position_conflicting_additional)
  WHERE position_conflicting_additional IS NOT NULL;

-- The server-only initial importer uses INSERT ... ON CONFLICT DO NOTHING.
-- It never receives UPDATE or DELETE rights, and browser roles receive none here.
GRANT SELECT, INSERT ON
  public.quote_dataset_metadata, public.regionals, public.regional_ufs,
  public.sales_bases, public.base_regionals, public.vehicle_categories,
  public.services, public.additionals, public.additional_conflicts,
  public.plans, public.plan_regions, public.plan_services, public.plan_additionals,
  public.vehicle_lists, public.vehicle_list_entries, public.vehicle_families,
  public.vehicle_versions, public.price_tables, public.price_table_category_ceilings,
  public.price_bands, public.price_band_plan_prices
TO service_role;
GRANT USAGE, SELECT ON SEQUENCE
  public.vehicle_list_entries_id_seq, public.price_bands_id_seq
TO service_role;

COMMENT ON COLUMN public.regionals.position IS 'Ordem original em dados.json, base zero.';
COMMENT ON COLUMN public.regional_ufs.position IS 'Ordem original das UFs da regional, base zero.';
COMMENT ON COLUMN public.sales_bases.position IS 'Ordem original das bases, base zero.';
COMMENT ON COLUMN public.base_regionals.position IS 'Ordem original das regionais atendidas pela base, base zero.';
COMMENT ON COLUMN public.vehicle_categories.position IS 'Ordem original das categorias, independente do desempate comercial.';
COMMENT ON COLUMN public.services.position IS 'Ordem original dos serviços, base zero.';
COMMENT ON COLUMN public.additionals.position IS 'Ordem original dos adicionais, base zero.';
COMMENT ON COLUMN public.plans.position IS 'Ordem original dos planos; display_order segue sendo a prioridade comercial.';
COMMENT ON COLUMN public.plan_regions.position IS 'Ordem original das regionais do plano, base zero.';
COMMENT ON COLUMN public.vehicle_lists.position IS 'Ordem original das listas referenciadas pelas tabelas.';
COMMENT ON COLUMN public.price_tables.position IS 'Ordem original das tabelas, base zero.';
COMMENT ON COLUMN public.price_table_category_ceilings.position IS 'Ordem original das chaves de teto FIPE, base zero.';
COMMENT ON COLUMN public.price_bands.position IS 'Ordem original das faixas na tabela e categoria, base zero.';
COMMENT ON COLUMN public.price_band_plan_prices.position IS 'Ordem original das chaves de mensalidade, base zero.';
COMMENT ON COLUMN public.additional_conflicts.position_additional IS 'Ordem original do conflito no array do adicional de menor ID, base zero.';
COMMENT ON COLUMN public.additional_conflicts.position_conflicting_additional IS 'Ordem original do conflito no array do adicional de maior ID, base zero.';
