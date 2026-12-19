-- Owner-only diagnostics around the suite; compare output byte-for-byte.
-- No test data is written by this snapshot query.
SELECT format('SELECT %L, count(*), md5(COALESCE(string_agg(to_jsonb(t)::text, '''' ORDER BY to_jsonb(t)::text), '''')) FROM public.%I t;', tablename, tablename)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
\gexec
