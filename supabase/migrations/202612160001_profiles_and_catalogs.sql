-- Stage 2 / 1: user profile and editable operational catalogs.
-- Official textual IDs are retained exactly; no operational data is seeded here.

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE RESTRICT,
  display_name text NOT NULL CHECK (length(btrim(display_name)) > 0),
  business_whatsapp text NOT NULL CHECK (length(btrim(business_whatsapp)) > 0),
  role text NOT NULL DEFAULT 'vendedor' CHECK (role IN ('admin', 'vendedor')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.profiles IS 'Perfil de autorização associado a auth.users; o papel não é alterável pelo próprio usuário.';
COMMENT ON COLUMN public.profiles.business_whatsapp IS 'Contato comercial público do vendedor; não usar telefone privado do cliente.';

CREATE TABLE public.quote_dataset_metadata (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  dataset_version text NOT NULL CHECK (length(btrim(dataset_version)) > 0),
  currency text NOT NULL CHECK (length(btrim(currency)) > 0),
  notes text[] NOT NULL DEFAULT ARRAY[]::text[],
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.quote_dataset_metadata IS 'Metadados globais necessários para reconstruir a versão tipada do QuoteDataset.';

CREATE TABLE public.regionals (
  id text PRIMARY KEY CHECK (length(btrim(id)) > 0),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.regionals IS 'Catálogo de regionais; IDs oficiais de dados.json são textuais.';

CREATE TABLE public.regional_ufs (
  uf text PRIMARY KEY CHECK (uf ~ '^[A-Z]{2}$'),
  regional_id text NOT NULL REFERENCES public.regionals (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (uf, regional_id)
);
COMMENT ON TABLE public.regional_ufs IS 'Associação exclusiva de cada UF a uma regional.';

CREATE TABLE public.sales_bases (
  id text PRIMARY KEY CHECK (length(btrim(id)) > 0),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  audience text NOT NULL CHECK (audience IN ('interno', 'externo')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.sales_bases IS 'Bases comerciais oficiais.';

CREATE TABLE public.base_regionals (
  base_id text NOT NULL REFERENCES public.sales_bases (id) ON DELETE RESTRICT,
  regional_id text NOT NULL REFERENCES public.regionals (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (base_id, regional_id)
);
COMMENT ON TABLE public.base_regionals IS 'Regionais atendidas por cada base.';

CREATE TABLE public.vehicle_categories (
  id text PRIMARY KEY CHECK (length(btrim(id)) > 0),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  vehicle_type text NOT NULL CHECK (vehicle_type IN ('carro', 'moto', 'caminhao')),
  tie_break_order integer NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.vehicle_categories IS 'Categorias e critério de desempate do catálogo oficial.';

CREATE TABLE public.services (
  id text PRIMARY KEY CHECK (length(btrim(id)) > 0),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  service_type text NOT NULL CHECK (service_type IN ('assistencia', 'beneficio')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.services IS 'Catálogo oficial de serviços.';

CREATE TABLE public.additionals (
  id text PRIMARY KEY CHECK (length(btrim(id)) > 0),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  default_price_cents bigint NOT NULL CHECK (default_price_cents >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.additionals IS 'Catálogo oficial de adicionais; valores monetários são centavos inteiros.';

CREATE TABLE public.additional_conflicts (
  additional_id text NOT NULL REFERENCES public.additionals (id) ON DELETE RESTRICT,
  conflicting_additional_id text NOT NULL REFERENCES public.additionals (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (additional_id, conflicting_additional_id),
  CHECK (additional_id < conflicting_additional_id)
);
COMMENT ON TABLE public.additional_conflicts IS 'Pares não direcionais de adicionais incompatíveis; importe cada par em ordem textual canônica.';

CREATE TABLE public.plans (
  id text PRIMARY KEY CHECK (length(btrim(id)) > 0),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  description text NOT NULL DEFAULT '',
  vehicle_type text NOT NULL CHECK (vehicle_type IN ('carro', 'moto', 'caminhao')),
  display_order integer NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.plans IS 'Catálogo oficial de planos.';

CREATE TABLE public.plan_regions (
  plan_id text NOT NULL REFERENCES public.plans (id) ON DELETE RESTRICT,
  regional_id text NOT NULL REFERENCES public.regionals (id) ON DELETE RESTRICT,
  PRIMARY KEY (plan_id, regional_id)
);
COMMENT ON TABLE public.plan_regions IS 'Regionais onde cada plano está disponível.';

CREATE TABLE public.plan_services (
  plan_id text NOT NULL,
  regional_id text NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  service_id text NOT NULL REFERENCES public.services (id) ON DELETE RESTRICT,
  detail text,
  PRIMARY KEY (plan_id, regional_id, position),
  FOREIGN KEY (plan_id, regional_id)
    REFERENCES public.plan_regions (plan_id, regional_id) ON DELETE RESTRICT
);
COMMENT ON TABLE public.plan_services IS 'Serviços por plano e regional, preservando a ordem e o detalhe oficiais.';

CREATE TABLE public.plan_additionals (
  plan_id text NOT NULL,
  regional_id text NOT NULL,
  position integer NOT NULL CHECK (position >= 0),
  additional_id text NOT NULL REFERENCES public.additionals (id) ON DELETE RESTRICT,
  price_cents bigint NOT NULL CHECK (price_cents >= 0),
  PRIMARY KEY (plan_id, regional_id, position),
  FOREIGN KEY (plan_id, regional_id)
    REFERENCES public.plan_regions (plan_id, regional_id) ON DELETE RESTRICT
);
COMMENT ON TABLE public.plan_additionals IS 'Adicionais oferecidos por plano e regional, com o preço efetivo daquela composição.';

CREATE TABLE public.configuration_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES public.profiles (id) ON DELETE RESTRICT,
  schema_name text NOT NULL,
  table_name text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
  old_row jsonb,
  new_row jsonb,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE public.configuration_audit_log IS 'Trilha append-only das alterações administrativas em configurações.';

CREATE INDEX regional_ufs_regional_idx ON public.regional_ufs (regional_id);
CREATE INDEX base_regionals_regional_idx ON public.base_regionals (regional_id, base_id);
CREATE INDEX plan_regions_regional_idx ON public.plan_regions (regional_id, plan_id);
CREATE INDEX plan_services_service_idx ON public.plan_services (service_id);
CREATE INDEX plan_additionals_additional_idx ON public.plan_additionals (additional_id);
CREATE INDEX additional_conflicts_reverse_idx ON public.additional_conflicts (conflicting_additional_id, additional_id);
CREATE INDEX configuration_audit_log_entity_idx
  ON public.configuration_audit_log (schema_name, table_name, occurred_at DESC);

CREATE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER profiles_set_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER quote_dataset_metadata_set_updated_at BEFORE UPDATE ON public.quote_dataset_metadata
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER regionals_set_updated_at BEFORE UPDATE ON public.regionals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER sales_bases_set_updated_at BEFORE UPDATE ON public.sales_bases
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER vehicle_categories_set_updated_at BEFORE UPDATE ON public.vehicle_categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER services_set_updated_at BEFORE UPDATE ON public.services
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER additionals_set_updated_at BEFORE UPDATE ON public.additionals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER plans_set_updated_at BEFORE UPDATE ON public.plans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_dataset_metadata ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regionals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regional_ufs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_bases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.base_regionals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vehicle_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.additionals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.additional_conflicts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_regions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_additionals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuration_audit_log ENABLE ROW LEVEL SECURITY;
