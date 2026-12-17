-- Preserve optional official descriptions on services without changing existing rows.
ALTER TABLE public.services
  ADD COLUMN description text;

COMMENT ON COLUMN public.services.description IS
  'Descrição opcional do serviço conforme o catálogo oficial; não substitui os detalhes regionais do plano.';
