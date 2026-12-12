-- The old aggregation sorts by source only. Keep all accrual notes before payment notes,
-- then follow input order within each source, independently of the PostgreSQL query plan.
CREATE OR REPLACE FUNCTION public.fn_get_comment(p_session_id text, p_dt date) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce(string_agg(notes.note, '; ' ORDER BY notes.source, notes.id), '')
    FROM (
        SELECT 1 AS source, id, btrim(comment) AS note
        FROM public.accruals
        WHERE session_id = p_session_id AND dt = p_dt AND nullif(btrim(comment), '') IS NOT NULL
        UNION ALL
        SELECT 2 AS source, id, btrim(comment) AS note
        FROM public.payments
        WHERE session_id = p_session_id AND dt = p_dt AND nullif(btrim(comment), '') IS NOT NULL
    ) AS notes
$$;
