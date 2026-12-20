-- Overview
WITH {day:Date} AS cutoff, sample_events AS (
  SELECT profile_id, name, created_at, properties AS p, toDate(created_at, 'UTC') AS d
  FROM events
  WHERE project_id = {project:String} AND properties['version'] = '2'
    AND profile_id != '' AND d BETWEEN cutoff - 29 AND cutoff
)
SELECT uniqExactIf(profile_id, active AND d = cutoff) AS dau,
       uniqExactIf(profile_id, active AND d >= cutoff - 6) AS wau,
       uniqExactIf(profile_id, active) AS mau,
       uniqExactIf(profile_id, active AND d = cutoff AND first_day = cutoff) AS new_active,
       uniqExactIf(profile_id, active AND d = cutoff AND first_day > toDate(0) AND first_day < cutoff) AS returning_active,
       uniqExactIf(profile_id, active AND d = cutoff AND first_day = toDate(0)) AS unknown_start,
       countIf(name = 'desktop_launch') AS launches, countIf(name = 'desktop_session') AS sessions,
       sumIf(toUInt64OrZero(p['durationMs']), name = 'desktop_active_time') / 60000 AS active_minutes
FROM (
  SELECT *, name = 'desktop_active_day' AS active,
    minIf(d, name = 'desktop_first_launch') OVER (PARTITION BY profile_id) AS first_day
  FROM sample_events
);

-- Acquisition and activation
WITH {day:Date} AS cutoff, sample_events AS (
  SELECT profile_id, name, created_at, properties AS p, toDate(created_at, 'UTC') AS d
  FROM events
  WHERE project_id = {project:String} AND properties['version'] = '2'
    AND profile_id != '' AND d BETWEEN cutoff - 29 AND cutoff
)
SELECT cohort, count() AS opted_in, countIf(activated) AS first_success,
       countIf(has(steps, 'begin')) AS began, countIf(has(steps, 'node')) AS node,
       countIf(has(steps, 'cli')) AS cli, countIf(has(steps, 'start')) AS setup,
       countIf(has(steps, 'provider')) AS provider, countIf(has(steps, 'model')) AS model,
       countIf(has(steps, 'complete')) AS finished, countIf(has(steps, 'skip')) AS skipped,
       countIf(first_message >= opted_at) AS tried,
       countIf(first_message >= opted_at AND last_reply >= first_message) AS answered
FROM (
  SELECT profile_id, minIf(d, name = 'desktop_first_launch') AS cohort,
         minIf(created_at, name = 'desktop_first_launch') AS opted_at,
         minIf(created_at, name = 'desktop_setup' AND p['step'] = 'message') AS first_message,
         maxIf(created_at, name = 'desktop_setup' AND p['step'] = 'reply') AS last_reply,
         countIf(name = 'desktop_activation') > 0 AS activated,
         groupUniqArrayIf(p['step'], name = 'desktop_setup') AS steps
  FROM sample_events GROUP BY profile_id HAVING countIf(name = 'desktop_first_launch') > 0
)
GROUP BY cohort ORDER BY cohort;

-- Retention and inactivity
WITH {day:Date} AS cutoff, sample_events AS (
  SELECT profile_id, name, created_at, properties AS p, toDate(created_at, 'UTC') AS d
  FROM events
  WHERE project_id = {project:String} AND properties['version'] = '2'
    AND profile_id != '' AND d BETWEEN cutoff - 89 AND cutoff
)
SELECT horizon,
  countIf(joined AND cohort <= cutoff - horizon) AS eligible,
  countIf(joined AND cohort <= cutoff - horizon AND has(days, addDays(cohort, horizon))) / nullIf(eligible, 0) AS retention,
  countIf(notEmpty(days) AND arrayMax(days) <= cutoff - horizon) AS inactive_previously_active
FROM (
  SELECT profile_id, minIf(d, name = 'desktop_first_launch') AS cohort,
         countIf(name = 'desktop_first_launch') > 0 AS joined,
         groupUniqArrayIf(d, name = 'desktop_active_day') AS days
  FROM sample_events GROUP BY profile_id
)
ARRAY JOIN [1, 7, 14, 30] AS horizon
GROUP BY horizon ORDER BY horizon;

-- Feature adoption
WITH {day:Date} AS cutoff, sample_events AS (
  SELECT profile_id, name, created_at, properties AS p, toDate(created_at, 'UTC') AS d
  FROM events
  WHERE project_id = {project:String} AND properties['version'] = '2'
    AND profile_id != '' AND d BETWEEN cutoff - 29 AND cutoff
)
SELECT event, feature, detail, outcome, sum(uses) AS occurrences, count() AS installations,
       countIf(uses > 1) AS repeat_installations, sum(files) AS attachments
FROM (
  SELECT name AS event, profile_id, coalesce(nullIf(p['action'], ''), nullIf(p['view'], ''), p['feature']) AS feature,
         p['category'] AS detail, p['outcome'] AS outcome, count() AS uses, sum(toUInt64OrZero(p['count'])) AS files
  FROM sample_events WHERE name IN ('desktop_action','desktop_view','desktop_attachment','desktop_feature_used')
  GROUP BY event, profile_id, feature, detail, outcome
)
GROUP BY event, feature, detail, outcome ORDER BY event, occurrences DESC;

-- AI models
WITH {day:Date} AS cutoff, sample_events AS (
  SELECT profile_id, name, created_at, properties AS p, toDate(created_at, 'UTC') AS d
  FROM events
  WHERE project_id = {project:String} AND properties['version'] = '2'
    AND profile_id != '' AND d BETWEEN cutoff - 29 AND cutoff
)
SELECT p['provider'] AS provider, p['family'] AS family, p['model'] AS model, p['effort'] AS effort,
       if(empty(p['harness']), 'unknown', p['harness']) AS harness,
       if(empty(p['connection']), 'unknown', p['connection']) AS connection,
       if(empty(p['authKind']), 'unknown', p['authKind']) AS authKind,
       count() AS attempts, uniqExact(profile_id) AS installations,
       countIf(p['outcome'] = 'success') AS successes,
       countIf(p['outcome'] IN ('failure','timeout')) AS failures,
       countIf(p['outcome'] = 'timeout') AS timeouts, countIf(p['outcome'] = 'cancelled') AS cancelled,
       countIf(p['outcome'] = 'denied') AS denied, successes / nullIf(successes + failures, 0) AS success_rate,
       countIf(toUInt64OrNull(p['durationMs']) IS NOT NULL AND p['outcome'] = 'success') AS task_ms_samples,
       if(task_ms_samples = 0, NULL, quantileExactIf(0.5)(toUInt64OrNull(p['durationMs']), toUInt64OrNull(p['durationMs']) IS NOT NULL AND p['outcome'] = 'success')) AS task_ms_median,
       if(task_ms_samples = 0, NULL, quantileExactIf(0.95)(toUInt64OrNull(p['durationMs']), toUInt64OrNull(p['durationMs']) IS NOT NULL AND p['outcome'] = 'success')) AS task_ms_p95,
       countIf(toUInt64OrNull(p['firstTokenMs']) IS NOT NULL AND p['outcome'] = 'success') AS first_token_ms_samples,
       if(first_token_ms_samples = 0, NULL, quantileExactIf(0.5)(toUInt64OrNull(p['firstTokenMs']), toUInt64OrNull(p['firstTokenMs']) IS NOT NULL AND p['outcome'] = 'success')) AS first_token_ms_median,
       if(first_token_ms_samples = 0, NULL, quantileExactIf(0.95)(toUInt64OrNull(p['firstTokenMs']), toUInt64OrNull(p['firstTokenMs']) IS NOT NULL AND p['outcome'] = 'success')) AS first_token_ms_p95
FROM sample_events WHERE name = 'desktop_model'
GROUP BY provider, family, model, effort, harness, connection, authKind ORDER BY attempts DESC;

-- Moxxy tools
WITH {day:Date} AS cutoff, sample_events AS (
  SELECT profile_id, name, created_at, properties AS p, toDate(created_at, 'UTC') AS d
  FROM events
  WHERE project_id = {project:String} AND properties['version'] = '2'
    AND profile_id != '' AND d BETWEEN cutoff - 29 AND cutoff
)
SELECT p['tool'] AS tool, p['operation'] AS operation, count() AS attempts, uniqExact(profile_id) AS installations,
       countIf(p['outcome'] = 'success') AS successes,
       countIf(p['outcome'] IN ('failure','timeout')) AS failures,
       countIf(p['outcome'] = 'timeout') AS timeouts, countIf(p['outcome'] = 'cancelled') AS cancelled,
       countIf(p['outcome'] = 'denied') AS denied, successes / nullIf(successes + failures, 0) AS success_rate,
       countIf(toUInt64OrNull(p['durationMs']) IS NOT NULL AND p['outcome'] = 'success') AS duration_ms_samples,
       if(duration_ms_samples = 0, NULL, quantileExactIf(0.5)(toUInt64OrNull(p['durationMs']), toUInt64OrNull(p['durationMs']) IS NOT NULL AND p['outcome'] = 'success')) AS duration_ms_median,
       if(duration_ms_samples = 0, NULL, quantileExactIf(0.95)(toUInt64OrNull(p['durationMs']), toUInt64OrNull(p['durationMs']) IS NOT NULL AND p['outcome'] = 'success')) AS duration_ms_p95
FROM sample_events WHERE name = 'desktop_tool'
GROUP BY tool, operation ORDER BY attempts DESC;

-- Performance
WITH {day:Date} AS cutoff, sample_events AS (
  SELECT profile_id, name, created_at, properties AS p, toDate(created_at, 'UTC') AS d
  FROM events
  WHERE project_id = {project:String} AND properties['version'] = '2'
    AND profile_id != '' AND d BETWEEN cutoff - 29 AND cutoff
)
SELECT p['platform'] AS os, p['appVersion'] AS version,
       if(name = 'desktop_tool', p['tool'], p['metric']) AS metric,
       countIf(toUInt64OrNull(p['durationMs']) IS NOT NULL AND (name != 'desktop_tool' OR p['outcome'] = 'success')) AS latency_ms_samples,
       if(latency_ms_samples = 0, NULL, quantileExactIf(0.5)(toUInt64OrNull(p['durationMs']), toUInt64OrNull(p['durationMs']) IS NOT NULL AND (name != 'desktop_tool' OR p['outcome'] = 'success'))) AS latency_ms_median,
       if(latency_ms_samples = 0, NULL, quantileExactIf(0.95)(toUInt64OrNull(p['durationMs']), toUInt64OrNull(p['durationMs']) IS NOT NULL AND (name != 'desktop_tool' OR p['outcome'] = 'success'))) AS latency_ms_p95
FROM sample_events WHERE name IN ('desktop_performance', 'desktop_tool')
GROUP BY os, version, metric ORDER BY os, version, metric;

-- Release quality
WITH {day:Date} AS cutoff, sample_events AS (
  SELECT profile_id, name, created_at, properties AS p, toDate(created_at, 'UTC') AS d
  FROM events
  WHERE project_id = {project:String} AND properties['version'] = '2'
    AND profile_id != '' AND d BETWEEN cutoff - 29 AND cutoff
)
SELECT p['platform'] AS os, p['appVersion'] AS version, count() AS attempts, uniqExact(profile_id) AS installations,
       countIf(p['outcome'] = 'success') AS successes,
       countIf(p['outcome'] IN ('failure','timeout')) AS failures,
       countIf(p['outcome'] = 'timeout') AS timeouts, countIf(p['outcome'] = 'cancelled') AS cancelled,
       countIf(p['outcome'] = 'denied') AS denied, successes / nullIf(successes + failures, 0) AS success_rate,
       1000 * failures / nullIf(successes + failures, 0) AS failures_per_1000
FROM sample_events WHERE name = 'desktop_task'
GROUP BY os, version ORDER BY os, version;
