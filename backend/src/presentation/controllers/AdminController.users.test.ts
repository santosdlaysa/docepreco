import { Request, Response } from 'express';
import { pool } from '../../infrastructure/database/connection';
import { AdminController } from './AdminController';

jest.mock('../../infrastructure/database/connection', () => ({ pool: { query: jest.fn() } }));
jest.mock('../../infrastructure/services/emailService', () => ({ sendBulkUpdateEmail: jest.fn(), sendReturnAccessEmail: jest.fn() }));
jest.mock('../../infrastructure/services/pushService', () => ({ sendPushNotifications: jest.fn() }));

const controller = new AdminController();
const query = pool.query as jest.Mock;

async function listUsers(filters: Request['query']) {
  query.mockResolvedValueOnce({ rows: [{ total: 51 }] });
  query.mockResolvedValueOnce({ rows: [{ id: 'customer' }] });
  const res = { json: jest.fn() };
  await controller.listUsers({ query: filters } as Request, res as unknown as Response);
  return res.json.mock.calls[0][0].data;
}

beforeEach(() => query.mockReset());

it.each([
  ['today', 'newUsersToday', 'day'],
  ['week', 'newUsersWeek', 'week'],
  ['month', 'newUsersMonth', 'month'],
])('uses the %s calendar cutoff for the dashboard and paginated search', async (registrationPeriod, metric, unit) => {
  const cutoff = `date_trunc('${unit}', NOW() AT TIME ZONE 'America/Manaus') AT TIME ZONE 'America/Manaus'`;
  query.mockResolvedValue({ rows: [{}] });
  const res = { json: jest.fn() };
  await controller.getStats({} as Request, res as unknown as Response);
  const metricSql = query.mock.calls[0][0].split('\n').find((line: string) => line.includes(`AS "${metric}"`));
  expect(metricSql).toContain(`created_at >= ${cutoff})`);
  query.mockReset();

  const result = await listUsers({ registrationPeriod, search: 'Doces', page: '2', limit: '50' });

  for (const [sql] of query.mock.calls) {
    expect(sql).toContain(`u.created_at >= ${cutoff}`);
    expect(sql).toContain('u.company_name ILIKE $1');
  }
  expect(query.mock.calls[0][1]).toEqual(['%Doces%']);
  expect(query.mock.calls[1][1]).toEqual(['%Doces%', 50, 50]);
  expect(result).toMatchObject({ total: 51, page: 2, registrationPeriod });
});

it.each(['ios', 'android', 'web', 'unknown'])('filters signups by %s', async (signupPlatform) => {
  const result = await listUsers({ signupPlatform });
  const missingPlatform = signupPlatform === 'unknown';

  for (const [sql] of query.mock.calls) {
    expect(sql).toContain(missingPlatform ? 'u.signup_platform IS NULL' : 'u.signup_platform = $1');
    expect(sql).not.toContain('FROM premium_events');
  }
  expect(query.mock.calls[0][1]).toEqual(missingPlatform ? [] : [signupPlatform]);
  expect(result.signupPlatform).toBe(signupPlatform);
});

it.each(['ios', 'unknown'])('matches the dashboard history for subscription platform %s', async (subscriptionPlatform) => {
  query.mockResolvedValueOnce({ rows: [{}] });
  query.mockResolvedValue({ rows: [] });
  const res = { json: jest.fn() };
  await controller.getSubscriptionDashboard({} as Request, res as unknown as Response);
  const grouping = query.mock.calls[1][0];
  const platformExpression = "COALESCE(NULLIF(pe.platform, ''), 'unknown')";
  const eventFilter = "pe.event_type IN ('INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'PRODUCT_CHANGE', 'NON_RENEWING_PURCHASE')";
  expect(grouping).toContain('COUNT(DISTINCT pe.user_id)');
  expect(grouping).toContain(eventFilter);
  expect(grouping).toContain(`GROUP BY ${platformExpression}`);
  query.mockReset();

  const result = await listUsers({ subscriptionPlatform, search: 'Doces' });

  for (const [sql] of query.mock.calls) {
    expect(sql).toContain('EXISTS');
    expect(sql).toContain('pe.user_id = u.id');
    expect(sql).toContain(eventFilter);
    expect(sql).toContain(`${platformExpression} = $2`);
  }
  expect(query.mock.calls[0][1]).toEqual(['%Doces%', subscriptionPlatform]);
  expect(result.subscriptionPlatform).toBe(subscriptionPlatform);
});

it('rejects invalid drill-down filters before querying the database', async () => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  for (const filters of [{ registrationPeriod: 'year' }, { subscriptionPlatform: ['ios', 'android'] }]) {
    await controller.listUsers({ query: filters } as unknown as Request, res as unknown as Response);
  }
  expect(res.status.mock.calls).toEqual([[400], [400]]);
  expect(query).not.toHaveBeenCalled();
});

it('returns the 30-day daily series of signups and sales for the dashboard charts', async () => {
  const daily = [{ date: '2026-12-18', signups: 3, sales: 12, salesRevenue: 480.5 }];
  query.mockImplementation((sql: string) => Promise.resolve({ rows: sql.includes('generate_series') ? daily : [{}] }));
  const res = { json: jest.fn() };
  await controller.getStats({} as Request, res as unknown as Response);

  const dailySql = query.mock.calls.map(([sql]) => sql as string).find(sql => sql.includes('generate_series'))!;
  expect(dailySql).toContain("(NOW() AT TIME ZONE 'America/Manaus')::date");
  expect(dailySql).toContain('- 29');
  expect(dailySql).toContain('LEFT JOIN signups');
  expect(dailySql).toContain('LEFT JOIN daily_sales');
  expect(res.json.mock.calls[0][0].data.daily).toEqual(daily);
});
