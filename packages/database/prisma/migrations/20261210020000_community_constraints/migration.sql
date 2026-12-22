ALTER TABLE "Reaction" ADD CONSTRAINT "Reaction_one_target"
  CHECK (num_nonnulls("threadId", "replyId") = 1);
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_ordered_pair"
  CHECK ("firstId" < "secondId");
ALTER TABLE "Block" ADD CONSTRAINT "Block_distinct_users"
  CHECK ("blockerId" <> "blockedId");
ALTER TABLE "ThreadArea" ADD CONSTRAINT "ThreadArea_valid_cell"
  CHECK ("latCell" BETWEEN -900 AND 899 AND "lonCell" BETWEEN -1800 AND 1799);

CREATE INDEX "Thread_search_idx" ON "Thread"
  USING GIN (to_tsvector('simple', "title" || ' ' || "body")) WHERE NOT "hidden";

DO $rls$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['Thread', 'Reply', 'Reaction', 'ThreadImage', 'Community', 'Membership',
    'Invitation', 'JoinRequest', 'Conversation', 'Message', 'Block', 'ThreadArea', 'Report',
    'MessageEvidence', 'AuditEntry', 'ModerationAction']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
  END LOOP;
END
$rls$;

CREATE EXTENSION IF NOT EXISTS postgis;

DO $spatial$
DECLARE extension_schema text;
BEGIN
  SELECT n.nspname INTO extension_schema FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'postgis';

  EXECUTE format($definition$
    CREATE FUNCTION public.chatwiz_cell(integer, integer) RETURNS %1$I.geography
    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
    AS $function$
      SELECT %1$I.ST_SetSRID(%1$I.ST_MakePoint(($2 + 0.5) / 10.0, ($1 + 0.5) / 10.0), 4326)::%1$I.geography
    $function$
  $definition$, extension_schema);
  EXECUTE format($definition$
    CREATE FUNCTION public.chatwiz_near(integer, integer, integer, integer, double precision) RETURNS boolean
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    AS $function$
      SELECT %1$I.ST_DWithin(public.chatwiz_cell($1, $2), public.chatwiz_cell($3, $4), $5, true)
    $function$
  $definition$, extension_schema);
END
$spatial$;

CREATE INDEX "ThreadArea_centroid_idx" ON "ThreadArea"
  USING GIST (public.chatwiz_cell("latCell", "lonCell"));
