import { pool } from '../database/connection';

export type AssistantPlatform = 'mobile' | 'web';
export type AssistantEvent = 'open' | 'question';

export function assistantPlatform(value: unknown): AssistantPlatform {
  return value === 'web' ? 'web' : 'mobile';
}

export async function recordAssistantUsage(userId: string, event: AssistantEvent, platform: AssistantPlatform): Promise<void> {
  await pool.query(
    'INSERT INTO assistant_usage_events (user_id, event_type, platform) VALUES ($1, $2, $3)',
    [userId, event, platform]
  );
}

export async function getAssistantUsage(days: number) {
  const since = "WHERE created_at >= ((date_trunc('day', NOW() AT TIME ZONE 'America/Manaus') " +
    "- (($1::int - 1) * INTERVAL '1 day')) AT TIME ZONE 'America/Manaus')";
  const [totals, daily] = await Promise.all([
    pool.query(
      'SELECT ' +
      "COUNT(DISTINCT user_id) FILTER (WHERE event_type = 'open')::int AS visitors, " +
      "COUNT(DISTINCT user_id) FILTER (WHERE event_type = 'question')::int AS users, " +
      "COUNT(*) FILTER (WHERE event_type = 'open')::int AS opens, " +
      "COUNT(*) FILTER (WHERE event_type = 'question')::int AS questions, " +
      "COUNT(DISTINCT user_id) FILTER (WHERE event_type = 'question' AND platform = 'mobile')::int AS mobile_users, " +
      "COUNT(DISTINCT user_id) FILTER (WHERE event_type = 'question' AND platform = 'web')::int AS web_users " +
      'FROM assistant_usage_events ' + since,
      [days]
    ),
    pool.query(
      "SELECT (created_at AT TIME ZONE 'America/Manaus')::date::text AS day, " +
      "COUNT(DISTINCT user_id) FILTER (WHERE event_type = 'open')::int AS visitors, " +
      "COUNT(DISTINCT user_id) FILTER (WHERE event_type = 'question')::int AS users, " +
      "COUNT(*) FILTER (WHERE event_type = 'open')::int AS opens, " +
      "COUNT(*) FILTER (WHERE event_type = 'question')::int AS questions " +
      'FROM assistant_usage_events ' + since + ' GROUP BY 1 ORDER BY 1 DESC',
      [days]
    ),
  ]);
  return { days, totals: totals.rows[0], daily: daily.rows };
}
