-- The RLS insert policy for negotiation_events is present, but migration 005
-- revoked the table privilege afterwards. Restore the narrow privilege needed
-- for authenticated event creation; update and delete remain denied.
GRANT INSERT ON TABLE public.negotiation_events TO authenticated;
GRANT USAGE ON SEQUENCE public.negotiation_events_id_seq TO authenticated;

COMMENT ON SEQUENCE public.negotiation_events_id_seq IS
  'Identity values for append-only commercial events; authenticated users may allocate IDs only when the RLS policy allows the event.';
