-- Run against hn with psql -XAt -v ON_ERROR_STOP=1 -f scripts/offline-candidates.sql.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '55s';
SET LOCAL max_parallel_workers_per_gather = 0;
WITH sources AS MATERIALIZED (
  SELECT u.id, (u.mark->>'rating')::numeric AS rating
  FROM auth_user u
  WHERE u.user_type = 'SITE'
    AND COALESCE(u.mark->>'account_deleted', 'false') <> 'true'
    AND COALESCE(u.mark->>'rec_off', 'false') <> 'true'
    AND COALESCE(u.mark->>'rss_personal', 'false') <> 'true'
    AND lower(COALESCE(u.mark->>'source', '')) <> 'quick'
    AND CASE WHEN jsonb_typeof(u.mark->'rss') = 'array' THEN jsonb_array_length(u.mark->'rss') > 0 ELSE false END
    AND CASE WHEN COALESCE(u.mark->>'rating', '') ~ '^[0-9]+([.][0-9]+)?$'
             THEN (u.mark->>'rating')::numeric ELSE 0 END >= 4
), admin_likes AS MATERIALIZED (
  SELECT DISTINCT l.article_id
  FROM like_table l
  JOIN analytics_user_exclusion e ON e.user_id = l.user_id
  WHERE e.reason = 'admin phone (auth.sms.admin-phones)' AND l.dislike IS NOT TRUE
), candidate_ids AS MATERIALIZED (
  -- Bound expensive word counting while taking quality candidates from the full archive.
  -- Per-source lookups use the existing article user index, and byte length avoids
  -- decompressing entire article bodies just to rank the initial shortlist.
  SELECT archival.article_id
  FROM sources s
  CROSS JOIN LATERAL (
    SELECT a.article_id
    FROM article a
    WHERE a.user_id = s.id
      AND (lower(a.mark->>'content_lang') ~ '^en($|[-_])' OR nullif(trim(a.mark->>'content_lang'), '') IS NULL)
      AND COALESCE(a.mark->>'mod', 'approved') = 'approved'
      AND octet_length(a.content) >= 3800
    ORDER BY least(octet_length(a.content), 15000) DESC, a.article_id
    LIMIT 44
  ) archival
  UNION
  SELECT l.article_id
  FROM admin_likes l
  JOIN article a ON a.article_id = l.article_id
  JOIN sources s ON s.id = a.user_id
  UNION
  SELECT current_day.article_id
  FROM sources s
  CROSS JOIN LATERAL (
    SELECT a.article_id
    FROM article a
    WHERE a.user_id = s.id
      AND a.gmt_create >= date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai')
      AND ((a.mark->>'mod') IS NULL OR a.mark->>'mod' IN ('approved', 'degraded'))
    ORDER BY a.gmt_create DESC, a.article_id DESC
    LIMIT 20
  ) current_day
), candidates_with_text AS MATERIALIZED (
  SELECT a.article_id, s.id AS user_id, s.rating,
         l.article_id IS NOT NULL AS admin_liked,
         a.gmt_create >= date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AS today,
         lower(a.mark->>'content_lang') ~ '^en($|[-_])' AS tagged_english,
         regexp_replace(a.content, '<[^>]*>', ' ', 'g') AS body
  FROM candidate_ids c
  JOIN article a ON a.article_id = c.article_id
  JOIN sources s ON s.id = a.user_id
  LEFT JOIN admin_likes l ON l.article_id = a.article_id
  WHERE (lower(a.mark->>'content_lang') ~ '^en($|[-_])' OR nullif(trim(a.mark->>'content_lang'), '') IS NULL)
    AND COALESCE(a.mark->>'mod', 'approved') = 'approved'
    AND octet_length(a.content) >= 3800
), eligible AS MATERIALIZED (
  SELECT article_id, user_id, rating, admin_liked, today,
         regexp_count(body, '[A-Za-z]+(''[A-Za-z]+)?') AS words
  FROM candidates_with_text
  -- Some archives predate language tagging. Require English function words
  -- for these candidates, and confirm the public detail's language before packaging.
  WHERE tagged_english OR regexp_count(body, '\m(the|and|that|with|they|have|this|which|from|been|their|would)\M', 1, 'i') >= 80
), ranked AS (
  SELECT *,
         row_number() OVER (PARTITION BY user_id, today ORDER BY admin_liked DESC, words DESC, article_id) AS source_rank,
         count(*) OVER (PARTITION BY user_id) AS source_depth
  FROM eligible WHERE words >= 900
)
SELECT COALESCE(json_agg(row_to_json(c)), '[]'::json)
FROM (SELECT article_id AS id, user_id AS "userId", rating, admin_liked AS "adminLiked", today, words
      FROM ranked WHERE source_rank <= 16 AND (source_depth >= 5 OR admin_liked OR today)
      -- Keep real admin likes first, then distribute archival slots across RSS sources.
      ORDER BY admin_liked DESC, source_rank, rating DESC, words DESC, article_id
      LIMIT 4200) c;
COMMIT;
