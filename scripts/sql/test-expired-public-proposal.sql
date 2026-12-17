-- Temporary expiration fixture: all writes are rolled back in this transaction.
BEGIN;
WITH fixture AS (
  SELECT q.id AS quote_id, q.created_by
  FROM public.quotes AS q
  WHERE q.status = 'ok'
  ORDER BY q.created_at DESC
  LIMIT 1
), inserted AS (
  INSERT INTO public.public_proposals (
    quote_id, token_hash, public_payload, created_by, created_at, expires_at
  )
  SELECT
    fixture.quote_id,
    extensions.digest(convert_to(repeat('e', 64), 'UTF8'), 'sha256'),
    '{}'::jsonb,
    fixture.created_by,
    statement_timestamp() - interval '2 days',
    statement_timestamp() - interval '1 second'
  FROM fixture
  RETURNING id
)
SELECT
  (SELECT count(*) = 1 FROM inserted) AS fixture_created,
  public.get_public_proposal(repeat('e', 64)) IS NULL AS expired_token_hidden;
ROLLBACK;
