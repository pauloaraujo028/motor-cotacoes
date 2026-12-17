-- Stage 2 / 3: seller-owned CRM records and append-only negotiation events.

CREATE TABLE public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  full_name text NOT NULL CHECK (length(btrim(full_name)) > 0),
  phone text NOT NULL CHECK (length(btrim(phone)) > 0),
  email text NOT NULL CHECK (length(btrim(email)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id)
);
COMMENT ON TABLE public.clients IS 'Cadastro de clientes sob responsabilidade de um vendedor.';

CREATE TABLE public.client_vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  plate text NOT NULL CHECK (length(btrim(plate)) > 0),
  vehicle_type text NOT NULL CHECK (vehicle_type IN ('carro', 'moto', 'caminhao')),
  make text NOT NULL CHECK (length(btrim(make)) > 0),
  model text NOT NULL CHECK (length(btrim(model)) > 0),
  vehicle_version text NOT NULL CHECK (length(btrim(vehicle_version)) > 0),
  model_year integer CHECK (model_year IS NULL OR model_year > 0),
  fipe_value_cents bigint NOT NULL CHECK (fipe_value_cents >= 0),
  fipe_code text CHECK (fipe_code IS NULL OR length(btrim(fipe_code)) > 0),
  circulation_uf text REFERENCES public.regional_ufs (uf) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (client_id, owner_id)
    REFERENCES public.clients (id, owner_id) ON DELETE RESTRICT,
  UNIQUE (id, client_id, owner_id)
);
COMMENT ON TABLE public.client_vehicles IS 'Veículos do cliente; FIPE armazenada em centavos e ano pode ser ausente conforme R9.';

CREATE TABLE public.negotiations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  client_id uuid NOT NULL,
  client_vehicle_id uuid NOT NULL,
  base_id text REFERENCES public.sales_bases (id) ON DELETE RESTRICT,
  stage text NOT NULL DEFAULT 'novo_lead'
    CHECK (stage IN ('novo_lead', 'cotacao', 'em_negociacao', 'venda', 'perdida')),
  lost_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (client_id, owner_id)
    REFERENCES public.clients (id, owner_id) ON DELETE RESTRICT,
  FOREIGN KEY (client_vehicle_id, client_id, owner_id)
    REFERENCES public.client_vehicles (id, client_id, owner_id) ON DELETE RESTRICT,
  CHECK ((stage = 'perdida') OR lost_reason IS NULL),
  UNIQUE (id, owner_id)
);
COMMENT ON TABLE public.negotiations IS 'Negociação comercial, com vínculo consistente entre vendedor, cliente e veículo.';

CREATE TABLE public.negotiation_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  negotiation_id uuid NOT NULL REFERENCES public.negotiations (id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (length(btrim(event_type)) > 0),
  from_stage text CHECK (from_stage IS NULL OR from_stage IN ('novo_lead', 'cotacao', 'em_negociacao', 'venda', 'perdida')),
  to_stage text CHECK (to_stage IS NULL OR to_stage IN ('novo_lead', 'cotacao', 'em_negociacao', 'venda', 'perdida')),
  note text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata) = 'object'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMENT ON TABLE public.negotiation_events IS 'Histórico append-only de eventos comerciais e mudanças no funil.';

CREATE INDEX clients_owner_created_idx ON public.clients (owner_id, created_at DESC);
CREATE INDEX client_vehicles_client_idx ON public.client_vehicles (client_id, owner_id);
CREATE INDEX client_vehicles_owner_idx ON public.client_vehicles (owner_id, created_at DESC);
CREATE INDEX negotiations_owner_stage_idx ON public.negotiations (owner_id, stage, updated_at DESC);
CREATE INDEX negotiations_client_idx ON public.negotiations (client_id, created_at DESC);
CREATE INDEX negotiations_vehicle_idx ON public.negotiations (client_vehicle_id, created_at DESC);
CREATE INDEX negotiations_base_idx ON public.negotiations (base_id, stage);
CREATE INDEX negotiation_events_timeline_idx ON public.negotiation_events (negotiation_id, occurred_at DESC);

CREATE TRIGGER clients_set_updated_at BEFORE UPDATE ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER client_vehicles_set_updated_at BEFORE UPDATE ON public.client_vehicles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER negotiations_set_updated_at BEFORE UPDATE ON public.negotiations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.negotiations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.negotiation_events ENABLE ROW LEVEL SECURITY;
