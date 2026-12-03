import { pool } from '../database/connection';
import { createWorkbook } from './xlsxWorkbook';
import type { SheetCell, Worksheet } from './xlsxWorkbook';

const activeSubscription = 'u.is_premium IS TRUE AND (u.premium_until IS NULL OR u.premium_until > NOW())';

const reportQueries = [
  {
    name: 'Resumo de cadastros',
    sql: `
      WITH platforms(platform, name, position) AS (
        VALUES ('android', 'Android', 1), ('ios', 'iOS', 2), ('web', 'Web', 3), (NULL, 'Não informada', 4)
      ), counts AS (
        SELECT u.signup_platform,
               COUNT(*)::int AS registered,
               (COUNT(*) FILTER (WHERE ${activeSubscription}))::int AS premium
        FROM users u
        GROUP BY u.signup_platform
      )
      SELECT p.name AS "Plataforma de cadastro",
             COALESCE(c.registered, 0) AS "Contas cadastradas",
             COALESCE(c.premium, 0) AS "Contas com acesso premium vigente"
      FROM platforms p
      LEFT JOIN counts c ON c.signup_platform IS NOT DISTINCT FROM p.platform
      ORDER BY p.position
    `,
  },
  {
    name: 'Resumo de assinaturas',
    sql: `
      SELECT COALESCE(NULLIF(platform, ''), 'Não informada') AS "Plataforma do evento",
             COALESCE(NULLIF(store, ''), 'Não informada') AS "Loja",
             currency AS "Moeda",
             COUNT(*)::int AS "Eventos registrados",
             (COUNT(*) FILTER (WHERE event_type = 'INITIAL_PURCHASE'))::int AS "Compras iniciais",
             (COUNT(*) FILTER (WHERE event_type = 'RENEWAL'))::int AS "Renovações"
      FROM premium_events
      GROUP BY 1, 2, 3
      ORDER BY 1, 2, 3
    `,
  },
  {
    name: 'Cadastros',
    sql: `
      SELECT u.id AS "ID da conta",
             u.company_name AS "Nome",
             u.email AS "E-mail",
             u.phone AS "Telefone",
             u.created_at AS "Cadastro em (UTC)",
             u.last_seen_at AS "Último acesso (UTC)",
             CASE u.signup_platform
               WHEN 'android' THEN 'Android'
               WHEN 'ios' THEN 'iOS'
               WHEN 'web' THEN 'Web'
               ELSE 'Não informada'
             END AS "Plataforma de cadastro",
             u.is_active AS "Conta ativa",
             u.plan_tier AS "Plano registrado",
             CASE
               WHEN ${activeSubscription} THEN 'Vigente'
               WHEN u.premium_until <= NOW() THEN 'Expirado'
               ELSE 'Sem acesso premium'
             END AS "Acesso premium",
             COALESCE(NULLIF(u.premium_platform, ''), 'Não informada') AS "Plataforma do plano",
             u.premium_until AS "Validade do plano (UTC)",
             u.trial_used_at AS "Teste usado em (UTC)"
      FROM users u
      ORDER BY u.created_at DESC NULLS LAST, u.id
    `,
  },
  {
    name: 'Eventos de assinatura',
    sql: `
      SELECT pe.id AS "ID do evento",
             pe.user_id AS "ID da conta",
             pe.event_type AS "Tipo de evento",
             pe.source AS "Origem",
             COALESCE(NULLIF(pe.platform, ''), 'Não informada') AS "Plataforma do evento",
             pe.store AS "Loja",
             pe.product_id AS "Produto",
             pe.amount_cents::float8 / 100 AS "Valor",
             pe.currency AS "Moeda",
             pe.created_at AS "Registrado em (UTC)",
             pe.expiration_at AS "Validade (UTC)"
      FROM premium_events pe
      ORDER BY pe.created_at DESC NULLS LAST, pe.id
    `,
  },
  {
    name: 'Solicitações Pix',
    sql: `
      SELECT id AS "ID da solicitação",
             user_id AS "ID da conta",
             status AS "Status",
             plan_tier AS "Plano",
             plan_label AS "Modalidade",
             amount_cents::float8 / 100 AS "Valor (BRL)",
             mp_payment_id AS "ID do pagamento Mercado Pago",
             manual_confirmation AS "Confirmação manual",
             created_at AS "Solicitado em (UTC)",
             expires_at AS "Expiração (UTC)",
             reviewed_at AS "Revisado em (UTC)"
      FROM pix_requests
      WHERE product_type = 'subscription'
      ORDER BY created_at DESC NULLS LAST, id
    `,
  },
  {
    name: 'Assinaturas Pix',
    sql: `
      SELECT id AS "ID da recorrência",
             user_id AS "ID da conta",
             plan_tier AS "Plano",
             plan_label AS "Modalidade",
             status AS "Status",
             amount_cents::float8 / 100 AS "Valor (BRL)",
             frequency_months AS "Intervalo em meses",
             mp_preapproval_id AS "ID da recorrência Mercado Pago",
             last_charge_at AS "Última cobrança (UTC)",
             created_at AS "Criada em (UTC)",
             updated_at AS "Atualizada em (UTC)"
      FROM pix_subscriptions
      ORDER BY created_at DESC NULLS LAST, id
    `,
  },
  {
    name: 'Cobranças Pix recorrente',
    sql: `
      SELECT c.id AS "ID da cobrança",
             c.subscription_id AS "ID da recorrência",
             s.user_id AS "ID da conta",
             c.mp_payment_id AS "ID do pagamento Mercado Pago",
             c.amount_cents::float8 / 100 AS "Valor (BRL)",
             c.status AS "Status",
             c.created_at AS "Registrada em (UTC)"
      FROM pix_subscription_charges c
      JOIN pix_subscriptions s ON s.id = c.subscription_id
      ORDER BY c.created_at DESC NULLS LAST, c.id
    `,
  },
  {
    name: 'Cadastros excluídos',
    sql: `
      SELECT user_id AS "ID da conta",
             company_name AS "Nome",
             deleted_at AS "Excluído em (UTC)"
      FROM deleted_users
      ORDER BY deleted_at DESC NULLS LAST, user_id
    `,
  },
];

export async function buildAdminRegistrationSubscriptionReport(): Promise<Buffer> {
  const client = await pool.connect();
  const sheets: Worksheet[] = [];
  let discardConnection = false;

  try {
    // The summary and the detail sheets must see the same database snapshot.
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    for (const { name, sql } of reportQueries) {
      const { fields, rows } = await client.query<SheetCell[]>({ text: sql, rowMode: 'array' });
      sheets.push({ name, columns: fields.map(field => field.name), rows });
    }
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discardConnection = true;
    }
    throw error;
  } finally {
    client.release(discardConnection);
  }

  return createWorkbook(sheets);
}
