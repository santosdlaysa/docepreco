import { migrateWhatsAppSales } from './whatsappSalesMigration';
import { migrateConversions } from './conversionMigration';
import { migrateStorePayments } from './storePaymentsMigration';
import { migrateDeletedUsers } from './deletedUsersMigration';
import { migrateCheckins } from './checkinMigration';
import { migrateIndividualNotifications } from './individualNotificationsMigration';
import { pool } from './connection';
import dotenv from 'dotenv';

dotenv.config();

const migrations = `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  company_name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  is_premium BOOLEAN NOT NULL DEFAULT FALSE,
  plan_tier VARCHAR(20) NOT NULL DEFAULT 'free',
  premium_until TIMESTAMP NULL,
  premium_platform VARCHAR(20) NULL,
  last_seen_at TIMESTAMP DEFAULT NOW(),
  referral_code VARCHAR(8) UNIQUE
);

CREATE TABLE IF NOT EXISTS ingredients (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  purchase_quantity DECIMAL(10,3) NOT NULL,
  purchase_price DECIMAL(10,2) NOT NULL,
  unit VARCHAR(10) NOT NULL CHECK (unit IN ('g', 'kg', 'ml', 'l', 'unit')),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recipes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  yield INTEGER NOT NULL,
  yield_mode VARCHAR(20) NULL,
  yield_total_weight DECIMAL(10,3) NULL,
  yield_total_unit VARCHAR(10) NULL,
  yield_unit_weight DECIMAL(10,3) NULL,
  yield_unit_weight_unit VARCHAR(10) NULL,
  profit_margin DECIMAL(5,2) NOT NULL DEFAULT 30,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recipe_ingredients (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipe_id UUID NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  ingredient_id UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  quantity_used DECIMAL(10,3) NOT NULL,
  unit VARCHAR(10) NOT NULL
);

CREATE TABLE IF NOT EXISTS recipe_additional_costs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipe_id UUID NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  value DECIMAL(10,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS recipe_sub_recipes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipe_id UUID NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  sub_recipe_id UUID NOT NULL REFERENCES recipes(id) ON DELETE RESTRICT,
  quantity_used DECIMAL(10,3) NOT NULL,
  unit VARCHAR(10) NOT NULL DEFAULT 'un'
);

CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipe_id UUID REFERENCES recipes(id) ON DELETE CASCADE,
  product_name VARCHAR(255),
  quantity_sold INTEGER NOT NULL,
  sale_price DECIMAL(10,2) NOT NULL,
  total_revenue DECIMAL(10,2) NOT NULL,
  sale_date DATE NOT NULL,
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_reset_codes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code VARCHAR(6) NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  used BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS revenue_goals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount DECIMAL(10,2) NOT NULL,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  year INTEGER NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(user_id, month, year)
);

CREATE TABLE IF NOT EXISTS seasons (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  multiplier DECIMAL(6,4) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_name VARCHAR(255) NOT NULL,
  client_phone VARCHAR(40),
  recipe_id UUID,
  recipe_name VARCHAR(255) NOT NULL,
  quantity DECIMAL(10,3) NOT NULL DEFAULT 1,
  unit_price DECIMAL(10,2) NOT NULL DEFAULT 0,
  total_price DECIMAL(10,2) NOT NULL DEFAULT 0,
  delivery_date DATE,
  delivery_time VARCHAR(5),
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('draft', 'pending', 'in_progress', 'done', 'delivered', 'cancelled')),
  paid BOOLEAN NOT NULL DEFAULT false,
  paid_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
  payments JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  payment_method VARCHAR(20),
  change_for DECIMAL(10,2),
  order_number INTEGER,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

CREATE TABLE IF NOT EXISTS ingredient_price_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ingredient_id UUID NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
  price DECIMAL(10,2) NOT NULL,
  purchase_quantity DECIMAL(10,3) NOT NULL,
  unit VARCHAR(10) NOT NULL,
  recorded_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS request_logs (
  id BIGSERIAL PRIMARY KEY,
  method VARCHAR(10) NOT NULL,
  path TEXT NOT NULL,
  status_code INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  ip VARCHAR(45),
  error_message TEXT,
  ts TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assistant_usage_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type VARCHAR(10) NOT NULL CHECK (event_type IN ('open', 'question')),
  platform VARCHAR(10) NOT NULL CHECK (platform IN ('mobile', 'web')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS assistant_usage_events_created_at_idx ON assistant_usage_events (created_at);
CREATE INDEX IF NOT EXISTS assistant_usage_events_user_id_idx ON assistant_usage_events (user_id);
-- Existing events keep NULL text: their questions and replies were not stored.
ALTER TABLE assistant_usage_events ADD COLUMN IF NOT EXISTS question TEXT;
ALTER TABLE assistant_usage_events ADD COLUMN IF NOT EXISTS reply TEXT;

-- Cache de geolocalização de IP (área de Segurança). Preenchido sob demanda via
-- ip-api.com; ver infrastructure/services/geoService.ts. fetched_at controla o TTL.
CREATE TABLE IF NOT EXISTS ip_geo (
  ip VARCHAR(45) PRIMARY KEY,
  country_code VARCHAR(2),
  country VARCHAR(80),
  region VARCHAR(120),
  city VARCHAR(120),
  isp VARCHAR(160),
  org VARCHAR(160),
  fetched_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS banners (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  type VARCHAR(20) NOT NULL CHECK (type IN ('info', 'warning', 'promo', 'update')),
  action_url TEXT,
  starts_at TIMESTAMP NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMP,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS push_tokens (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  platform VARCHAR(10) NOT NULL CHECK (platform IN ('ios', 'android')),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title VARCHAR(255) NOT NULL,
  body TEXT NOT NULL,
  data_json TEXT,
  target VARCHAR(20) NOT NULL DEFAULT 'all' CHECK (target IN ('all', 'premium', 'free', 'master', 'expired')),
  scheduled_at TIMESTAMP,
  sent_at TIMESTAMP,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'scheduled', 'sent', 'failed')),
  recipients_count INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS motivational_tips (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  message TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_templates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug VARCHAR(50) NOT NULL UNIQUE,
  title VARCHAR(255) NOT NULL,
  body TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_settings (
  key VARCHAR(64) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS telegram_alerts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  key VARCHAR(50) NOT NULL UNIQUE,
  label VARCHAR(100) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  category VARCHAR(50) NOT NULL DEFAULT 'alerts',
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS global_ingredients (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(255) NOT NULL,
  price DECIMAL(10,2) NOT NULL,
  unit VARCHAR(10) NOT NULL CHECK (unit IN ('g', 'kg', 'ml', 'L', 'un')),
  package_amount DECIMAL(10,3) NOT NULL DEFAULT 1000,
  category VARCHAR(100) NOT NULL DEFAULT '',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS featured_recipes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(255) NOT NULL,
  recipe_yield INTEGER NOT NULL DEFAULT 1,
  profit_margin DECIMAL(5,2) NOT NULL DEFAULT 70,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS featured_recipe_ingredients (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipe_id UUID NOT NULL REFERENCES featured_recipes(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  quantity_used DECIMAL(10,3) NOT NULL,
  unit VARCHAR(10) NOT NULL CHECK (unit IN ('g', 'kg', 'ml', 'l', 'unit')),
  purchase_quantity DECIMAL(10,3) NOT NULL DEFAULT 1000,
  purchase_price DECIMAL(10,2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS recipe_categories (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(255) NOT NULL,
  icon VARCHAR(10) NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feature_flags (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  key VARCHAR(100) NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS faq_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  category VARCHAR(100) NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS coupons (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  code VARCHAR(50) NOT NULL UNIQUE,
  discount_percent INTEGER NOT NULL DEFAULT 10,
  max_uses INTEGER NOT NULL DEFAULT 0,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMP,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feedbacks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name VARCHAR(255) NOT NULL DEFAULT '',
  user_email VARCHAR(255) NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  rating INTEGER NOT NULL DEFAULT 5 CHECK (rating BETWEEN 1 AND 5),
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'read', 'replied')),
  reply TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS suggestions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name VARCHAR(255) NOT NULL DEFAULT '',
  user_email VARCHAR(255) NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'read', 'done')),
  admin_note TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS changelog_entries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  version VARCHAR(20) NOT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  features TEXT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS renewal_notifications_sent (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notified_at TIMESTAMP NOT NULL DEFAULT NOW(),
  premium_until TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_renewal_notif_user ON renewal_notifications_sent (user_id, notified_at);

CREATE TABLE IF NOT EXISTS onboarding_steps (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_url TEXT,
  icon VARCHAR(50),
  icon_color VARCHAR(20),
  icon_bg VARCHAR(20),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_type VARCHAR(10) NOT NULL CHECK (sender_type IN ('user', 'admin')),
  message TEXT NOT NULL,
  read_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_messages_user ON support_messages (user_id, created_at);

-- Créditos individuais ganhos em anúncios recompensados. Cada crédito libera
-- somente uma receita além do limite free e nunca vira acesso Premium.
CREATE TABLE IF NOT EXISTS rewarded_ad_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature VARCHAR(30) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  expires_at TIMESTAMP NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rewarded_ad_sessions_user ON rewarded_ad_sessions (user_id, feature, status);

CREATE TABLE IF NOT EXISTS rewarded_ad_credits (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feature VARCHAR(30) NOT NULL,
  session_id UUID UNIQUE REFERENCES rewarded_ad_sessions(id) ON DELETE SET NULL,
  ad_transaction_id VARCHAR(255) UNIQUE NOT NULL,
  consumed_for_recipe_id UUID NULL,
  expires_at TIMESTAMP NOT NULL,
  consumed_at TIMESTAMP NULL,
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rewarded_ad_credits_available ON rewarded_ad_credits (user_id, feature, expires_at) WHERE consumed_at IS NULL;

CREATE TABLE IF NOT EXISTS premium_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type VARCHAR(30) NOT NULL,
  source VARCHAR(20) NOT NULL DEFAULT 'webhook',
  platform VARCHAR(20),
  product_id VARCHAR(100),
  expiration_at TIMESTAMP,
  store VARCHAR(20),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_premium_events_user ON premium_events (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS pix_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  plan_label VARCHAR(100) NOT NULL DEFAULT 'Mensal',
  plan_tier VARCHAR(20) NOT NULL DEFAULT 'premium',
  amount_cents INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW(),
  reviewed_at TIMESTAMP,
  reviewed_by VARCHAR(100)
);

CREATE INDEX IF NOT EXISTS idx_pix_requests_status ON pix_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pix_requests_user ON pix_requests (user_id);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  description VARCHAR(255) NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  category VARCHAR(50) NOT NULL DEFAULT 'outros',
  cost_type VARCHAR(10) NOT NULL DEFAULT 'variable' CHECK (cost_type IN ('fixed', 'variable')),
  is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  recurrence_day INTEGER CHECK (recurrence_day BETWEEN 1 AND 31),
  expense_date DATE NOT NULL,
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_user_date ON expenses (user_id, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_user_category ON expenses (user_id, category);

CREATE TABLE IF NOT EXISTS purchase_invoices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  supplier VARCHAR(255) NOT NULL,
  document_number VARCHAR(100),
  purchase_date DATE NOT NULL,
  payment_method VARCHAR(30),
  payment_status VARCHAR(10) NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'pending')),
  subtotal DECIMAL(12,2) NOT NULL,
  discount DECIMAL(12,2) NOT NULL DEFAULT 0,
  freight DECIMAL(12,2) NOT NULL DEFAULT 0,
  total DECIMAL(12,2) NOT NULL,
  notes TEXT,
  attachment_url TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchase_invoices_user_date
  ON purchase_invoices (user_id, purchase_date DESC);

CREATE TABLE IF NOT EXISTS purchase_invoice_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  invoice_id UUID NOT NULL REFERENCES purchase_invoices(id) ON DELETE CASCADE,
  ingredient_id UUID NOT NULL REFERENCES ingredients(id) ON DELETE RESTRICT,
  description VARCHAR(255) NOT NULL,
  quantity DECIMAL(12,3) NOT NULL CHECK (quantity > 0),
  unit VARCHAR(10) NOT NULL,
  total DECIMAL(12,2) NOT NULL CHECK (total > 0),
  update_ingredient_price BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchase_items_invoice ON purchase_invoice_items (invoice_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_ingredient ON purchase_invoice_items (ingredient_id);

CREATE TABLE IF NOT EXISTS referrals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  referrer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referred_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referral_code VARCHAR(8) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'valid', 'rewarded', 'invalid')),
  activated_at TIMESTAMP NULL,
  rewarded_at TIMESTAMP NULL,
  reward_event_id UUID NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE (referred_id)
);

CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals (referrer_id, status);
CREATE INDEX IF NOT EXISTS idx_referrals_referred ON referrals (referred_id);

CREATE TABLE IF NOT EXISTS clients (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  phone VARCHAR(40),
  email VARCHAR(255),
  birthday VARCHAR(5),
  address TEXT,
  notes TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clients_user ON clients (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS stock_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ingredient_id UUID NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
  quantity DECIMAL(12,3) NOT NULL DEFAULT 0,
  min_quantity DECIMAL(12,3) NOT NULL DEFAULT 0,
  unit VARCHAR(10) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  UNIQUE (user_id, ingredient_id)
);

CREATE INDEX IF NOT EXISTS idx_stock_items_user ON stock_items (user_id);

CREATE TABLE IF NOT EXISTS stock_movements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ingredient_id UUID NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
  type VARCHAR(10) NOT NULL CHECK (type IN ('set', 'in', 'out')),
  quantity DECIMAL(12,3) NOT NULL,
  balance DECIMAL(12,3) NOT NULL,
  reason TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_moves_user ON stock_movements (user_id, created_at DESC);
`;

async function addColumnIfMissing(
  client: any,
  table: string,
  column: string,
  definition: string
) {
  const exists = await client.query(
    `SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`,
    [table, column]
  );
  if (exists.rows.length === 0) {
    console.log(`Adding ${column} to ${table}...`);
    await client.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function addUserIdColumn(client: any, table: string) {
  const exists = await client.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_name = $1 AND column_name = 'user_id'
  `, [table]);

  if (exists.rows.length === 0) {
    console.log(`Adding user_id to ${table}...`);
    // Add as nullable first
    await client.query(`ALTER TABLE ${table} ADD COLUMN user_id UUID REFERENCES users(id) ON DELETE CASCADE`);

    // Assign existing rows to the first user (or leave null if no users yet)
    await client.query(`
      UPDATE ${table} SET user_id = (SELECT id FROM users ORDER BY created_at ASC LIMIT 1)
      WHERE user_id IS NULL
    `);

    // Make it NOT NULL only if all rows have a value
    const nullCount = await client.query(`SELECT COUNT(*) FROM ${table} WHERE user_id IS NULL`);
    if (parseInt(nullCount.rows[0].count) === 0) {
      await client.query(`ALTER TABLE ${table} ALTER COLUMN user_id SET NOT NULL`);
    } else {
      console.log(`⚠️  ${table}: some rows have no user — column left nullable until a user is assigned`);
    }
  }
}

export async function runMigrations() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(migrations);
    await client.query(`ALTER TABLE recipe_additional_costs ADD COLUMN IF NOT EXISTS cost_type VARCHAR(10) NOT NULL DEFAULT 'recipe' CHECK (cost_type IN ('recipe', 'unit'))`);

    // Add user_id to pre-existing tables that didn't have it
    await addUserIdColumn(client, 'ingredients');
    await addUserIdColumn(client, 'recipes');
    await addUserIdColumn(client, 'sales');

    // Premium subscription columns (ALTER TABLE for existing DBs)
    // Expand push_tokens.token column for long FCM tokens
    await client.query(`ALTER TABLE push_tokens ALTER COLUMN token TYPE TEXT`);
    // Web Push: assinaturas do navegador ficam na mesma tabela (platform = 'web')
    await client.query(`ALTER TABLE push_tokens DROP CONSTRAINT IF EXISTS push_tokens_platform_check`);
    await client.query(`ALTER TABLE push_tokens ADD CONSTRAINT push_tokens_platform_check CHECK (platform IN ('ios', 'android', 'web'))`);

    await addColumnIfMissing(client, 'users', 'is_premium', 'BOOLEAN NOT NULL DEFAULT FALSE');
    await addColumnIfMissing(client, 'users', 'premium_until', 'TIMESTAMP NULL');
    await addColumnIfMissing(client, 'users', 'premium_platform', 'VARCHAR(20) NULL');
    await addColumnIfMissing(client, 'recipes', 'yield_mode', 'VARCHAR(20) NULL');
    await addColumnIfMissing(client, 'recipes', 'yield_total_weight', 'DECIMAL(10,3) NULL');
    await addColumnIfMissing(client, 'recipes', 'yield_total_unit', 'VARCHAR(10) NULL');
    await addColumnIfMissing(client, 'recipes', 'yield_unit_weight', 'DECIMAL(10,3) NULL');
    await addColumnIfMissing(client, 'recipes', 'yield_unit_weight_unit', 'VARCHAR(10) NULL');

    // 3 tiers (free/premium/master). Backfill existing premium users to the
    // 'premium' tier once; idempotent thanks to the `plan_tier = 'free'` guard.
    await addColumnIfMissing(client, 'users', 'plan_tier', "VARCHAR(20) NOT NULL DEFAULT 'free'");
    await client.query(`UPDATE users SET plan_tier = 'premium' WHERE is_premium = TRUE AND plan_tier = 'free'`);
    // Data fix: o cron de expiração zerava is_premium mas deixava plan_tier
    // sujo ('premium'/'master'), fazendo expirados aparecerem como pagos no
    // admin. O cron foi corrigido; isto limpa as linhas já afetadas.
    await client.query(`UPDATE users SET plan_tier = 'free' WHERE is_premium = FALSE AND plan_tier <> 'free'`);
    await addColumnIfMissing(client, 'pix_requests', 'plan_tier', "VARCHAR(20) NOT NULL DEFAULT 'premium'");
    await addColumnIfMissing(client, 'pix_requests', 'mp_payment_id', 'VARCHAR(100) NULL');
    await addColumnIfMissing(client, 'pix_requests', 'mp_qr_code', 'TEXT NULL');
    await addColumnIfMissing(client, 'pix_requests', 'mp_qr_code_base64', 'TEXT NULL');
    await addColumnIfMissing(client, 'pix_requests', 'expires_at', 'TIMESTAMPTZ NULL');
    await addColumnIfMissing(client, 'pix_requests', 'efi_cycle', 'VARCHAR(7) NULL');
    await addColumnIfMissing(client, 'pix_requests', 'manual_confirmation', 'BOOLEAN NOT NULL DEFAULT FALSE');
    await client.query(`ALTER TABLE pix_requests DROP CONSTRAINT IF EXISTS pix_requests_status_check`);
    await client.query(`ALTER TABLE pix_requests ADD CONSTRAINT pix_requests_status_check
      CHECK (status IN ('pending', 'approved', 'rejected', 'expired'))`);

    // Sponsored carousel banners — confeitarias pagam via PIX para anunciar na Home.
    // Reaproveita a tabela `banners`; `placement='carousel'` distingue dos avisos.
    await addColumnIfMissing(client, 'banners', 'placement', "VARCHAR(20) NOT NULL DEFAULT 'notification'");
    await addColumnIfMissing(client, 'banners', 'image_url', 'TEXT NULL');
    await addColumnIfMissing(client, 'banners', 'company_id', 'UUID NULL REFERENCES users(id) ON DELETE SET NULL');
    await addColumnIfMissing(client, 'banners', 'priority', 'INTEGER NOT NULL DEFAULT 0');
    await addColumnIfMissing(client, 'banners', 'paid_until', 'TIMESTAMP NULL');
    await addColumnIfMissing(client, 'banners', 'duration_days', 'INTEGER NOT NULL DEFAULT 0');
    // Banners institucionais do carrossel (placement='plan'): divulgam features por
    // público (audience) — ex.: upsell da Loja Online p/ não-Master e aviso p/ Master.
    await addColumnIfMissing(client, 'banners', 'audience', "VARCHAR(20) NOT NULL DEFAULT 'all'");
    // Planos que recebem banners informativos. Mantemos separado de `audience`,
    // usado pelos banners do carrossel legados.
    await addColumnIfMissing(client, 'banners', 'target_plans', "TEXT[] NOT NULL DEFAULT ARRAY['all']::TEXT[]");
    await addColumnIfMissing(client, 'banners', 'eyebrow', 'VARCHAR(60) NULL');
    await addColumnIfMissing(client, 'banners', 'cta_label', 'VARCHAR(40) NULL');
    // Visual dos banners 'plan' sem imagem (teal | pink | purple | violet).
    await addColumnIfMissing(client, 'banners', 'theme', "VARCHAR(20) NOT NULL DEFAULT 'teal'");
    // pix_requests genérico: 'subscription' (assinatura) | 'ad_banner' (compra de anúncio).
    await addColumnIfMissing(client, 'pix_requests', 'product_type', "VARCHAR(20) NOT NULL DEFAULT 'subscription'");
    await addColumnIfMissing(client, 'pix_requests', 'ref_id', 'UUID NULL');
    await addColumnIfMissing(client, 'pix_requests', 'efi_txid', 'VARCHAR(32) NULL');
    // Cupom de desconto aplicado nesta solicitação (o valor do QR já sai com o
    // desconto). Guardado para creditar o uso (used_count) só quando aprovado.
    await addColumnIfMissing(client, 'pix_requests', 'coupon_id', 'UUID NULL');

    // Permite segmentar notificações para Master e ex-assinantes com plano expirado (além de all/premium/free).
    await migrateIndividualNotifications(client);

    await addColumnIfMissing(client, 'users', 'last_seen_at', 'TIMESTAMP NULL');
    await addColumnIfMissing(client, 'users', 'last_presence_at', 'TIMESTAMPTZ NULL');
    await addColumnIfMissing(client, 'users', 'instagram_handle', 'VARCHAR(30) NULL');
    await addColumnIfMissing(client, 'users', 'phone', 'VARCHAR(20) NULL');
    await addColumnIfMissing(client, 'users', 'is_active', 'BOOLEAN NOT NULL DEFAULT TRUE');
    await addColumnIfMissing(client, 'users', 'referral_code', 'VARCHAR(8) UNIQUE');
    await addColumnIfMissing(client, 'users', 'trial_used_at', 'TIMESTAMP NULL');
    await addColumnIfMissing(client, 'users', 'signup_platform', "VARCHAR(20) NULL CHECK (signup_platform IN ('ios', 'android'))");
    // Amplia o CHECK de signup_platform para incluir 'web' (cadastro pela versão web).
    // Idempotente: recria a constraint a cada boot com o conjunto de valores atual.
    await client.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_signup_platform_check`);
    await client.query(`ALTER TABLE users ADD CONSTRAINT users_signup_platform_check CHECK (signup_platform IN ('ios', 'android', 'web'))`);
    await addColumnIfMissing(client, 'users', 'default_hourly_rate', 'NUMERIC(10,2) NULL');
    await addColumnIfMissing(client, 'users', 'lgpd_accepted_at', 'TIMESTAMP NULL');
    await addColumnIfMissing(client, 'users', 'lgpd_version', 'VARCHAR(10) NULL');
    await addColumnIfMissing(client, 'request_logs', 'error_message', 'TEXT');
    await addColumnIfMissing(client, 'request_logs', 'body_email', 'VARCHAR(255)');
    await addColumnIfMissing(client, 'request_logs', 'request_body', 'TEXT');
    await addColumnIfMissing(client, 'request_logs', 'response_body', 'TEXT');

    // Purchase unit fields (e.g. "lata" = 550g)
    await addColumnIfMissing(client, 'ingredients', 'purchase_unit_label', 'VARCHAR(50)');
    await addColumnIfMissing(client, 'ingredients', 'purchase_unit_weight', 'DECIMAL(10,3)');

    // Price history with unit weight for correct per-unit calculations
    await addColumnIfMissing(client, 'ingredient_price_history', 'purchase_unit_weight', 'DECIMAL(10,3)');

    await addColumnIfMissing(client, 'recipes', 'photo_url', 'TEXT NULL');
    // Produto final x receita-base (só sub-receita). Existentes viram produto.
    await addColumnIfMissing(client, 'recipes', 'is_product', 'BOOLEAN NOT NULL DEFAULT TRUE');

    // Recreate featured_recipes with correct schema if it has the old columns
    const hasOldSchema = await client.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'featured_recipes' AND column_name = 'description'`
    );
    if (hasOldSchema.rows.length > 0) {
      console.log('Recreating featured_recipes with correct schema...');
      await client.query('DROP TABLE IF EXISTS featured_recipe_ingredients');
      await client.query('DROP TABLE IF EXISTS featured_recipes');
      await client.query(`
        CREATE TABLE featured_recipes (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          name VARCHAR(255) NOT NULL,
          recipe_yield INTEGER NOT NULL DEFAULT 1,
          profit_margin DECIMAL(5,2) NOT NULL DEFAULT 70,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMP DEFAULT NOW()
        )
      `);
      await client.query(`
        CREATE TABLE featured_recipe_ingredients (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          recipe_id UUID NOT NULL REFERENCES featured_recipes(id) ON DELETE CASCADE,
          name VARCHAR(255) NOT NULL,
          quantity_used DECIMAL(10,3) NOT NULL,
          unit VARCHAR(10) NOT NULL CHECK (unit IN ('g', 'kg', 'ml', 'l', 'unit')),
          purchase_quantity DECIMAL(10,3) NOT NULL DEFAULT 1000,
          purchase_price DECIMAL(10,2) NOT NULL DEFAULT 0
        )
      `);
    }
    // Also ensure recipe_yield exists for fresh installs where CREATE TABLE already has it
    await addColumnIfMissing(client, 'featured_recipes', 'recipe_yield', 'INTEGER NOT NULL DEFAULT 1');
    await addColumnIfMissing(client, 'featured_recipes', 'profit_margin', 'DECIMAL(5,2) NOT NULL DEFAULT 70');

    // Schedule config for notification templates
    await addColumnIfMissing(client, 'notification_templates', 'schedule_type', "VARCHAR(20) NOT NULL DEFAULT 'daily'");
    await addColumnIfMissing(client, 'notification_templates', 'schedule_hour', 'INTEGER');
    await addColumnIfMissing(client, 'notification_templates', 'schedule_minute', 'INTEGER DEFAULT 0');
    await addColumnIfMissing(client, 'notification_templates', 'schedule_weekday', 'INTEGER');
    await addColumnIfMissing(client, 'notification_templates', 'schedule_interval_hours', 'INTEGER');

    // Encomendas (orders) — garante colunas em tabelas criadas em versões anteriores
    await addColumnIfMissing(client, 'orders', 'client_name', "VARCHAR(255) NOT NULL DEFAULT ''");
    await addColumnIfMissing(client, 'orders', 'client_phone', 'VARCHAR(40)');
    await addColumnIfMissing(client, 'orders', 'recipe_id', 'UUID');
    await addColumnIfMissing(client, 'orders', 'recipe_name', "VARCHAR(255) NOT NULL DEFAULT ''");
    await addColumnIfMissing(client, 'orders', 'quantity', 'DECIMAL(10,3) NOT NULL DEFAULT 1');
    await addColumnIfMissing(client, 'orders', 'unit_price', 'DECIMAL(10,2) NOT NULL DEFAULT 0');
    await addColumnIfMissing(client, 'orders', 'total_price', 'DECIMAL(10,2) NOT NULL DEFAULT 0');
    await addColumnIfMissing(client, 'orders', 'delivery_time', 'VARCHAR(5)');
    await addColumnIfMissing(client, 'orders', 'status', "VARCHAR(20) NOT NULL DEFAULT 'pending'");
    await addColumnIfMissing(client, 'orders', 'paid', 'BOOLEAN NOT NULL DEFAULT false');
    await addColumnIfMissing(client, 'orders', 'paid_amount', 'DECIMAL(10,2) NOT NULL DEFAULT 0');
    await addColumnIfMissing(client, 'orders', 'payments', "JSONB NOT NULL DEFAULT '[]'::jsonb");
    await addColumnIfMissing(client, 'orders', 'items', "JSONB NOT NULL DEFAULT '[]'::jsonb");
    await addColumnIfMissing(client, 'orders', 'notes', 'TEXT');
    await addColumnIfMissing(client, 'orders', 'source', "VARCHAR(20) NOT NULL DEFAULT 'manual'");
    await addColumnIfMissing(client, 'orders', 'delivery_address', 'TEXT');
    await addColumnIfMissing(client, 'orders', 'payment_method', 'VARCHAR(20)');
    await addColumnIfMissing(client, 'orders', 'change_for', 'DECIMAL(10,2)');
    await addColumnIfMissing(client, 'orders', 'order_number', 'INTEGER');
    // Numera pedidos antigos por usuário na ordem de criação
    await client.query(`
      UPDATE orders o SET order_number = t.rn
      FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at, id) AS rn FROM orders) t
      WHERE o.id = t.id AND o.order_number IS NULL
    `);
    await addColumnIfMissing(client, 'store_settings', 'delivery_fee', 'DECIMAL(10,2) DEFAULT 0');
    await addColumnIfMissing(client, 'store_settings', 'cover_image_url', 'TEXT');
    await addColumnIfMissing(client, 'store_settings', 'payment_methods', `JSONB NOT NULL DEFAULT '["pix","cash","credit","debit"]'::jsonb`);
    await addColumnIfMissing(client, 'store_settings', 'address', 'TEXT');
    // Versões antigas usavam "ready"; o app atual usa "done".
    // 'draft' (rascunho) foi adicionado depois — encomendas incompletas que o
    // confeiteiro salva para terminar mais tarde, inclusive sem data de entrega.
    await client.query(`ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check`);
    await client.query(`UPDATE orders SET status = 'done' WHERE status = 'ready'`);
    await client.query(`
      ALTER TABLE orders
      ADD CONSTRAINT orders_status_check
      CHECK (status IN ('draft', 'pending', 'in_progress', 'done', 'delivered', 'cancelled'))
    `);
    // Rascunhos podem não ter data de entrega ainda — remove o NOT NULL herdado
    // de versões anteriores (idempotente; ignora se a coluna já for nullable).
    await client.query(`ALTER TABLE orders ALTER COLUMN delivery_date DROP NOT NULL`);

    // Seed schedule config for existing templates (only if schedule_hour is null)
    await client.query(`UPDATE notification_templates SET schedule_type = 'interval', schedule_interval_hours = 48 WHERE slug = 'inactivity_2d' AND schedule_hour IS NULL`);
    await client.query(`UPDATE notification_templates SET schedule_type = 'interval', schedule_interval_hours = 120 WHERE slug = 'inactivity_5d' AND schedule_hour IS NULL`);
    await client.query(`UPDATE notification_templates SET schedule_type = 'daily', schedule_hour = 19, schedule_minute = 0 WHERE slug = 'daily_sales' AND schedule_hour IS NULL`);
    await client.query(`UPDATE notification_templates SET schedule_type = 'weekly', schedule_hour = 9, schedule_minute = 0, schedule_weekday = 2 WHERE slug = 'weekly_reminder' AND schedule_hour IS NULL`);

    // Templates dos resumos de vendas por push (12h/17h/19h) — enviados pelo servidor
    const salesSummaryTemplates = [
      { slug: 'sales_summary_midday', title: 'Parcial de vendas — 12h 🧁', body: '{nome}, até agora você registrou {vendas} hoje, somando {valor}. Continue assim!', hour: 12 },
      { slug: 'sales_summary_afternoon', title: 'Parcial de vendas — 17h 🧁', body: '{nome}, até agora você registrou {vendas} hoje, somando {valor}. Continue assim!', hour: 17 },
      { slug: 'sales_summary_evening', title: 'Resumo de vendas de hoje 🎉', body: '{nome}, você registrou {vendas} hoje, somando {valor}. Ótimo trabalho!', hour: 19 },
    ];
    for (const t of salesSummaryTemplates) {
      await client.query(
        `INSERT INTO notification_templates (slug, title, body, schedule_type, schedule_hour, schedule_minute)
         VALUES ($1, $2, $3, 'daily', $4, 0)
         ON CONFLICT (slug) DO NOTHING`,
        [t.slug, t.title, t.body, t.hour]
      );
    }

    await addColumnIfMissing(client, 'telegram_alerts', 'message_template', "TEXT");
    await addColumnIfMissing(client, 'telegram_alerts', 'schedule_cron', "VARCHAR(30)");
    await addColumnIfMissing(client, 'telegram_alerts', 'schedule_description', "VARCHAR(100)");

    // Add pix_request alert for existing DBs
    const pixAlertExists = await client.query(`SELECT 1 FROM telegram_alerts WHERE key = 'pix_request'`);
    if (pixAlertExists.rows.length === 0) {
      await client.query(
        `INSERT INTO telegram_alerts (key, label, description, is_enabled, category, message_template) VALUES ($1, $2, $3, TRUE, $4, $5)`,
        ['pix_request', 'Solicitação PIX', 'Notifica quando um usuário solicita pagamento via PIX', 'alerts',
         '🟡 Nova solicitação PIX!\n\n🏪 {{companyName}}\n📧 {{email}}\n📋 Plano: {{planLabel}}\n💰 Valor: {{value}}\n🕐 {{time}}\n\n⚠️ Verifique e aprove no painel admin.']
      );
    }

    // Add security_alert for existing DBs
    const secAlertExists = await client.query(`SELECT 1 FROM telegram_alerts WHERE key = 'security_alert'`);
    if (secAlertExists.rows.length === 0) {
      await client.query(
        `INSERT INTO telegram_alerts (key, label, description, is_enabled, category, message_template) VALUES ($1, $2, $3, TRUE, $4, NULL)`,
        ['security_alert', 'Alerta de segurança', 'Acesso suspeito: brute force, fuçada em rotas admin, rate limit estourado', 'alerts']
      );
    }

    // Aviso de deploy do web (webhook da Vercel)
    const webDeployAlertExists = await client.query(`SELECT 1 FROM telegram_alerts WHERE key = 'web_deploy'`);
    if (webDeployAlertExists.rows.length === 0) {
      await client.query(
        `INSERT INTO telegram_alerts (key, label, description, is_enabled, category, message_template) VALUES ($1, $2, $3, TRUE, $4, NULL)`,
        ['web_deploy', 'Deploy do web', 'Quando o deploy de produção do site (Vercel) termina, falha ou é cancelado', 'alerts']
      );
    }

    // Índice para acelerar as varreduras de segurança e o feed de request_logs
    // (filtram sempre por ts recente e frequentemente por status_code).
    await client.query(`CREATE INDEX IF NOT EXISTS idx_request_logs_ts ON request_logs (ts DESC)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_request_logs_status_ts ON request_logs (status_code, ts DESC)`);

    // Alerta de rota lenta foi removido do sistema
    await client.query(`DELETE FROM telegram_alerts WHERE key = 'slow_api'`);

    // Seed schedule for existing report alerts
    await client.query(`UPDATE telegram_alerts SET schedule_cron = '0 8 * * *', schedule_description = 'Todo dia às 8h' WHERE key = 'daily_report' AND schedule_cron IS NULL`);

    // Atualiza template new_user para incluir plataforma
    await client.query(`UPDATE telegram_alerts SET message_template = '🆕 Novo cadastro!\n\n🏪 {{companyName}}\n📧 {{email}}\n📱 {{platform}}\n🕐 {{time}}' WHERE key = 'new_user'`);
    await client.query(`UPDATE telegram_alerts SET schedule_cron = '0 9 * * 1', schedule_description = 'Segunda às 9h' WHERE key = 'weekly_report' AND schedule_cron IS NULL`);
    await client.query(`UPDATE telegram_alerts SET schedule_cron = '0 12,15,18,21 * * *', schedule_description = '12h, 15h, 18h e 21h' WHERE key = 'goal_progress' AND schedule_cron IS NULL`);

    // Seed message templates for existing telegram alerts (only if message_template is null)
    const templateUpdates: [string, string][] = [
      ['new_user', '🆕 Novo cadastro!\n\n🏪 {{companyName}}\n📧 {{email}}\n📱 {{platform}}\n🕐 {{time}}'],
      ['new_sale', '🧁 Nova venda!\n\n🏪 {{companyName}}\n🍰 {{recipeName}} × {{quantity}}\n💰 {{revenue}}\n🕐 {{time}}'],
      ['premium_event', '{{eventLabel}}\n\n🏪 {{companyName}}\n🕐 {{time}}'],
      ['user_milestone', '🎉 Marco atingido!\n\n👥 {{total}} usuários cadastrados!\n🕐 {{time}}'],
      ['error_alert', '🚨 Erro no servidor\n\n{{method}} {{path}}\nStatus: {{statusCode}}\nDuração: {{duration}}ms\n🕐 {{time}}'],
      ['daily_report', '📊 Relatório diário\n\n👥 Total de usuários: {{total}}\n⭐ Premium: {{premium}}\n🆕 Novos hoje: {{today}}\n🕐 {{time}}'],
      ['weekly_report', '📊 Relatório semanal\n\n🆕 Novos usuários: {{newUsers}}\n🍰 Receitas criadas: {{newRecipes}}\n🧁 Vendas registradas: {{totalSales}}\n💰 Receita total: {{revenue}}\n🕐 {{time}}'],
      ['goal_progress', '📈 Meta de cadastros\n\n{{progressBar}} {{percent}}%\n👥 {{today}}/{{goal}} hoje\n{{status}}\n🕐 {{time}}'],
    ];
    for (const [key, tpl] of templateUpdates) {
      await client.query(
        `UPDATE telegram_alerts SET message_template = $2 WHERE key = $1 AND message_template IS NULL`,
        [key, tpl]
      );
    }

    // Sub-recipe unit field (for existing DBs that lack it)
    await addColumnIfMissing(client, 'recipe_sub_recipes', 'unit', "VARCHAR(10) NOT NULL DEFAULT 'un'");

    await addColumnIfMissing(client, 'onboarding_steps', 'icon', "VARCHAR(50)");
    await addColumnIfMissing(client, 'onboarding_steps', 'icon_color', "VARCHAR(20)");
    await addColumnIfMissing(client, 'onboarding_steps', 'icon_bg', "VARCHAR(20)");

    // Seed motivational tips (only if table is empty)
    const tipCount = await client.query('SELECT COUNT(*) FROM motivational_tips');
    if (parseInt(tipCount.rows[0].count) === 0) {
      console.log('Seeding motivational tips...');
      const tips = [
        'Dica: revise seus preços a cada 15 dias para acompanhar a variação dos ingredientes!',
        'Você sabia? Embalar bem seus doces pode aumentar o valor percebido em até 30%!',
        'Lembre-se: seu tempo também é um ingrediente! Não esqueça de incluir a mão de obra.',
        'Dica: ofereça combos e kits para aumentar o ticket médio dos seus pedidos!',
        'Precificar corretamente é o primeiro passo para um negócio lucrativo. Você está no caminho certo!',
        'Dica: ingredientes comprados em atacado podem reduzir seus custos em até 40%!',
        'Você sabia? Clientes fiéis pagam mais por qualidade. Invista no seu diferencial!',
        'Dica: anote todas as vendas para entender quais doces dão mais lucro!',
      ];
      for (const msg of tips) {
        await client.query('INSERT INTO motivational_tips (message) VALUES ($1)', [msg]);
      }
    }

    // Seed dos banners de plano do carrossel (Loja Online) — só se ainda não houver nenhum.
    const planBannerCount = await client.query("SELECT COUNT(*) FROM banners WHERE placement = 'plan'");
    if (parseInt(planBannerCount.rows[0].count) === 0) {
      console.log('Seeding plan carousel banners...');
      await client.query(
        `INSERT INTO banners (title, message, type, placement, audience, eyebrow, cta_label, action_url, is_active)
         VALUES
           ($1,$2,'promo','plan','non_master',$3,$4,'app://Store',TRUE),
           ($5,$6,'promo','plan','master',$7,$8,'app://Store',TRUE)`,
        [
          'Receba pedidos pelo seu link',
          'Catálogo com fotos e preços, entrega ou retirada, e o pedido cai na hora aqui no app.',
          'SUA LOJA ONLINE',
          'Conhecer o Master',
          'Sua Loja Online chegou!',
          'Compartilhe seu link, receba pedidos pelo catálogo e acompanhe tudo aqui no app.',
          'NOVA FUNCIONALIDADE',
          'Abrir minha loja',
        ]
      );
    }

    // Banners de plano que antes eram fixos no app (3 dias grátis / Premium / Master)
    // viram cadastros editáveis no painel. Roda uma única vez (flag em app_settings),
    // para não recriar se o admin apagar algum.
    const upsellSeed = await client.query(`SELECT 1 FROM app_settings WHERE key = 'seed_plan_upsell_banners_v1'`);
    if (upsellSeed.rows.length === 0) {
      console.log('Seeding plan upsell carousel banners...');
      await client.query(
        `INSERT INTO banners (title, message, type, placement, audience, theme, priority, eyebrow, cta_label, action_url, is_active)
         VALUES
           ('Aproveite 3 dias grátis', 'Escolha seu plano e descubra os benefícios.', 'promo', 'plan', 'free', 'violet', 30, 'PREMIUM E MASTER', 'Ver planos', 'app://Paywall', TRUE),
           ('Faça sua confeitaria crescer', '{preco_premium}/mês', 'promo', 'plan', 'free', 'pink', 20, 'PLANO PREMIUM', 'Ver benefícios', 'app://Paywall', TRUE),
           ('Controle total do seu negócio', '{preco_master}/mês', 'promo', 'plan', 'free', 'purple', 10, 'PLANO MASTER', 'Conhecer o Master', 'app://Paywall?plano=master', TRUE)`
      );
      await client.query(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ('seed_plan_upsell_banners_v1', 'done', NOW())
         ON CONFLICT (key) DO NOTHING`
      );
    }

    // Seed notification templates (only if table is empty)
    const templateCount = await client.query('SELECT COUNT(*) FROM notification_templates');
    if (parseInt(templateCount.rows[0].count) === 0) {
      console.log('Seeding notification templates...');
      const templates = [
        { slug: 'inactivity_2d', title: 'Sentimos sua falta! 🧁', body: 'Suas receitas estão te esperando! Abra o DocePreço e confira seus cálculos.' },
        { slug: 'inactivity_5d', title: 'Faz tempo! 🍰', body: 'Faz tempo que você não aparece! Seus doces precisam de preços atualizados.' },
        { slug: 'daily_sales', title: 'Hora do registro! 📝', body: 'Já registrou as vendas de hoje? Mantenha seu controle em dia!' },
        { slug: 'weekly_reminder', title: 'Começo de semana! 📊', body: 'Confira se os preços dos ingredientes mudaram. Manter tudo atualizado é o segredo!' },
      ];
      for (const t of templates) {
        await client.query(
          'INSERT INTO notification_templates (slug, title, body) VALUES ($1, $2, $3)',
          [t.slug, t.title, t.body]
        );
      }
    }

    // Seed telegram alerts (only if table is empty)
    const telegramCount = await client.query('SELECT COUNT(*) FROM telegram_alerts');
    if (parseInt(telegramCount.rows[0].count) === 0) {
      console.log('Seeding telegram alerts...');
      const alerts = [
        { key: 'new_user', label: 'Novo cadastro', description: 'Notifica quando um novo usuário se registra', category: 'alerts' },
        { key: 'new_sale', label: 'Nova venda', description: 'Notifica quando um usuário registra uma venda', category: 'alerts' },
        { key: 'premium_event', label: 'Evento premium', description: 'Assinatura, renovação, cancelamento, expiração', category: 'alerts' },
        { key: 'user_milestone', label: 'Marco de usuários', description: 'Quando atinge 50, 100, 200, 500, 1000, 2000, 5000, 10000', category: 'alerts' },
        { key: 'error_alert', label: 'Erro no servidor', description: 'Quando uma rota retorna status 500+', category: 'alerts' },
        { key: 'security_alert', label: 'Alerta de segurança', description: 'Acesso suspeito: brute force, fuçada em rotas admin, rate limit estourado', category: 'alerts' },
        { key: 'pix_request', label: 'Solicitação PIX', description: 'Notifica quando um usuário solicita pagamento via PIX', category: 'alerts' },
        { key: 'support_message', label: 'Mensagem no suporte', description: 'Notifica quando um usuário envia mensagem no chat de suporte', category: 'alerts' },
        { key: 'daily_report', label: 'Relatório diário', description: 'Enviado todo dia às 8h com total de usuários', category: 'reports' },
        { key: 'weekly_report', label: 'Relatório semanal', description: 'Enviado toda segunda às 9h com resumo da semana', category: 'reports' },
        { key: 'goal_progress', label: 'Progresso da meta', description: 'Enviado às 12h, 15h, 18h e 21h com progresso de cadastros', category: 'reports' },
      ];
      const templates: Record<string, string> = {
        new_user: '🆕 Novo cadastro!\n\n🏪 {{companyName}}\n📧 {{email}}\n📱 {{platform}}\n🕐 {{time}}',
        new_sale: '🧁 Nova venda!\n\n🏪 {{companyName}}\n🍰 {{recipeName}} × {{quantity}}\n💰 {{revenue}}\n🕐 {{time}}',
        premium_event: '{{eventLabel}}\n\n🏪 {{companyName}}\n🕐 {{time}}',
        user_milestone: '🎉 Marco atingido!\n\n👥 {{total}} usuários cadastrados!\n🕐 {{time}}',
        error_alert: '🚨 Erro no servidor\n\n{{method}} {{path}}\nStatus: {{statusCode}}\nDuração: {{duration}}ms\n🕐 {{time}}',
        daily_report: '📊 Relatório diário\n\n👥 Total de usuários: {{total}}\n⭐ Premium: {{premium}}\n🆕 Novos hoje: {{today}}\n🕐 {{time}}',
        weekly_report: '📊 Relatório semanal\n\n🆕 Novos usuários: {{newUsers}}\n🍰 Receitas criadas: {{newRecipes}}\n🧁 Vendas registradas: {{totalSales}}\n💰 Receita total: {{revenue}}\n🕐 {{time}}',
        goal_progress: '📈 Meta de cadastros\n\n{{progressBar}} {{percent}}%\n👥 {{today}}/{{goal}} hoje\n{{status}}\n🕐 {{time}}',
        pix_request: '🟡 Nova solicitação PIX!\n\n🏪 {{companyName}}\n📧 {{email}}\n📋 Plano: {{planLabel}}\n💰 Valor: {{value}}\n🕐 {{time}}\n\n⚠️ Verifique e aprove no painel admin.',
        support_message: '💬 Nova mensagem no suporte!\n\n🏪 {{companyName}}\n📧 {{email}}\n\n📝 {{message}}\n🕐 {{time}}',
      };
      for (const a of alerts) {
        await client.query(
          `INSERT INTO telegram_alerts (key, label, description, is_enabled, category, message_template) VALUES ($1, $2, $3, TRUE, $4, $5)`,
          [a.key, a.label, a.description, a.category, templates[a.key] ?? null]
        );
      }
    }

    // Seed featured recipes from SUGGESTED_RECIPES (only if table is empty)
    const featuredCount = await client.query('SELECT COUNT(*) FROM featured_recipes');
    if (parseInt(featuredCount.rows[0].count) === 0) {
      console.log('Seeding featured recipes...');
      const recipes = [
        { name: 'Brigadeiro Gourmet', yield: 30, profitMargin: 100, ingredients: [
          { name: 'Leite condensado', quantityUsed: 395, unit: 'g', purchaseQuantity: 395, purchasePrice: 7.49 },
          { name: 'Chocolate em po', quantityUsed: 100, unit: 'g', purchaseQuantity: 200, purchasePrice: 8.99 },
          { name: 'Manteiga', quantityUsed: 15, unit: 'g', purchaseQuantity: 200, purchasePrice: 9.49 },
          { name: 'Creme de leite', quantityUsed: 200, unit: 'g', purchaseQuantity: 200, purchasePrice: 4.29 },
          { name: 'Granulado', quantityUsed: 100, unit: 'g', purchaseQuantity: 500, purchasePrice: 6.99 },
        ]},
        { name: 'Bolo de Cenoura com Cobertura', yield: 15, profitMargin: 70, ingredients: [
          { name: 'Cenoura', quantityUsed: 300, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.99 },
          { name: 'Oleo de soja', quantityUsed: 200, unit: 'ml', purchaseQuantity: 900, purchasePrice: 8.99 },
          { name: 'Ovos', quantityUsed: 3, unit: 'unit', purchaseQuantity: 12, purchasePrice: 14.99 },
          { name: 'Acucar', quantityUsed: 300, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.49 },
          { name: 'Farinha de trigo', quantityUsed: 300, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.99 },
          { name: 'Fermento em po', quantityUsed: 10, unit: 'g', purchaseQuantity: 100, purchasePrice: 5.49 },
          { name: 'Chocolate em po', quantityUsed: 80, unit: 'g', purchaseQuantity: 200, purchasePrice: 8.99 },
          { name: 'Leite', quantityUsed: 100, unit: 'ml', purchaseQuantity: 1000, purchasePrice: 6.49 },
        ]},
        { name: 'Bolo de Pote', yield: 10, profitMargin: 100, ingredients: [
          { name: 'Leite condensado', quantityUsed: 395, unit: 'g', purchaseQuantity: 395, purchasePrice: 7.49 },
          { name: 'Creme de leite', quantityUsed: 200, unit: 'g', purchaseQuantity: 200, purchasePrice: 4.29 },
          { name: 'Chocolate em po', quantityUsed: 50, unit: 'g', purchaseQuantity: 200, purchasePrice: 8.99 },
          { name: 'Farinha de trigo', quantityUsed: 200, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.99 },
          { name: 'Ovos', quantityUsed: 2, unit: 'unit', purchaseQuantity: 12, purchasePrice: 14.99 },
          { name: 'Acucar', quantityUsed: 150, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.49 },
          { name: 'Leite', quantityUsed: 200, unit: 'ml', purchaseQuantity: 1000, purchasePrice: 6.49 },
        ]},
        { name: 'Beijinho', yield: 30, profitMargin: 100, ingredients: [
          { name: 'Leite condensado', quantityUsed: 395, unit: 'g', purchaseQuantity: 395, purchasePrice: 7.49 },
          { name: 'Coco ralado', quantityUsed: 100, unit: 'g', purchaseQuantity: 100, purchasePrice: 5.49 },
          { name: 'Manteiga', quantityUsed: 15, unit: 'g', purchaseQuantity: 200, purchasePrice: 9.49 },
        ]},
        { name: 'Brownie', yield: 12, profitMargin: 100, ingredients: [
          { name: 'Chocolate meio amargo', quantityUsed: 200, unit: 'g', purchaseQuantity: 400, purchasePrice: 16.99 },
          { name: 'Manteiga', quantityUsed: 100, unit: 'g', purchaseQuantity: 200, purchasePrice: 9.49 },
          { name: 'Acucar', quantityUsed: 200, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.49 },
          { name: 'Ovos', quantityUsed: 3, unit: 'unit', purchaseQuantity: 12, purchasePrice: 14.99 },
          { name: 'Farinha de trigo', quantityUsed: 80, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.99 },
          { name: 'Chocolate em po', quantityUsed: 30, unit: 'g', purchaseQuantity: 200, purchasePrice: 8.99 },
        ]},
        { name: 'Palha Italiana', yield: 20, profitMargin: 100, ingredients: [
          { name: 'Leite condensado', quantityUsed: 395, unit: 'g', purchaseQuantity: 395, purchasePrice: 7.49 },
          { name: 'Chocolate em po', quantityUsed: 80, unit: 'g', purchaseQuantity: 200, purchasePrice: 8.99 },
          { name: 'Manteiga', quantityUsed: 30, unit: 'g', purchaseQuantity: 200, purchasePrice: 9.49 },
          { name: 'Biscoito maisena', quantityUsed: 200, unit: 'g', purchaseQuantity: 400, purchasePrice: 5.99 },
        ]},
        { name: 'Trufa de Chocolate', yield: 20, profitMargin: 100, ingredients: [
          { name: 'Chocolate meio amargo', quantityUsed: 300, unit: 'g', purchaseQuantity: 400, purchasePrice: 16.99 },
          { name: 'Creme de leite', quantityUsed: 200, unit: 'g', purchaseQuantity: 200, purchasePrice: 4.29 },
          { name: 'Chocolate em po', quantityUsed: 100, unit: 'g', purchaseQuantity: 200, purchasePrice: 8.99 },
        ]},
        { name: 'Bolo Red Velvet', yield: 15, profitMargin: 100, ingredients: [
          { name: 'Farinha de trigo', quantityUsed: 280, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.99 },
          { name: 'Acucar', quantityUsed: 250, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.49 },
          { name: 'Ovos', quantityUsed: 2, unit: 'unit', purchaseQuantity: 12, purchasePrice: 14.99 },
          { name: 'Chocolate em po', quantityUsed: 20, unit: 'g', purchaseQuantity: 200, purchasePrice: 8.99 },
          { name: 'Oleo de soja', quantityUsed: 240, unit: 'ml', purchaseQuantity: 900, purchasePrice: 8.99 },
          { name: 'Corante vermelho', quantityUsed: 30, unit: 'ml', purchaseQuantity: 60, purchasePrice: 7.99 },
          { name: 'Cream cheese', quantityUsed: 300, unit: 'g', purchaseQuantity: 300, purchasePrice: 12.99 },
          { name: 'Manteiga', quantityUsed: 60, unit: 'g', purchaseQuantity: 200, purchasePrice: 9.49 },
          { name: 'Leite', quantityUsed: 240, unit: 'ml', purchaseQuantity: 1000, purchasePrice: 6.49 },
        ]},
        { name: 'Mousse de Maracuja', yield: 8, profitMargin: 70, ingredients: [
          { name: 'Leite condensado', quantityUsed: 395, unit: 'g', purchaseQuantity: 395, purchasePrice: 7.49 },
          { name: 'Creme de leite', quantityUsed: 200, unit: 'g', purchaseQuantity: 200, purchasePrice: 4.29 },
          { name: 'Suco de maracuja concentrado', quantityUsed: 200, unit: 'ml', purchaseQuantity: 500, purchasePrice: 9.99 },
          { name: 'Gelatina sem sabor', quantityUsed: 12, unit: 'g', purchaseQuantity: 12, purchasePrice: 2.99 },
        ]},
        { name: 'Cookie Americano', yield: 15, profitMargin: 100, ingredients: [
          { name: 'Farinha de trigo', quantityUsed: 280, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.99 },
          { name: 'Manteiga', quantityUsed: 115, unit: 'g', purchaseQuantity: 200, purchasePrice: 9.49 },
          { name: 'Acucar', quantityUsed: 100, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.49 },
          { name: 'Acucar mascavo', quantityUsed: 100, unit: 'g', purchaseQuantity: 500, purchasePrice: 7.99 },
          { name: 'Ovos', quantityUsed: 1, unit: 'unit', purchaseQuantity: 12, purchasePrice: 14.99 },
          { name: 'Gotas de chocolate', quantityUsed: 200, unit: 'g', purchaseQuantity: 300, purchasePrice: 11.99 },
          { name: 'Fermento em po', quantityUsed: 5, unit: 'g', purchaseQuantity: 100, purchasePrice: 5.49 },
        ]},
        { name: 'Coxinha Gourmet', yield: 20, profitMargin: 70, ingredients: [
          { name: 'Peito de frango', quantityUsed: 500, unit: 'g', purchaseQuantity: 1000, purchasePrice: 19.99 },
          { name: 'Cream cheese', quantityUsed: 150, unit: 'g', purchaseQuantity: 300, purchasePrice: 12.99 },
          { name: 'Farinha de trigo', quantityUsed: 500, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.99 },
          { name: 'Caldo de galinha', quantityUsed: 20, unit: 'g', purchaseQuantity: 45, purchasePrice: 3.49 },
          { name: 'Leite', quantityUsed: 500, unit: 'ml', purchaseQuantity: 1000, purchasePrice: 6.49 },
          { name: 'Ovos', quantityUsed: 2, unit: 'unit', purchaseQuantity: 12, purchasePrice: 14.99 },
          { name: 'Farinha de rosca', quantityUsed: 200, unit: 'g', purchaseQuantity: 500, purchasePrice: 5.99 },
        ]},
        { name: 'Pudim de Leite', yield: 10, profitMargin: 70, ingredients: [
          { name: 'Leite condensado', quantityUsed: 395, unit: 'g', purchaseQuantity: 395, purchasePrice: 7.49 },
          { name: 'Leite', quantityUsed: 400, unit: 'ml', purchaseQuantity: 1000, purchasePrice: 6.49 },
          { name: 'Ovos', quantityUsed: 3, unit: 'unit', purchaseQuantity: 12, purchasePrice: 14.99 },
          { name: 'Acucar', quantityUsed: 200, unit: 'g', purchaseQuantity: 1000, purchasePrice: 5.49 },
        ]},
      ];
      for (let i = 0; i < recipes.length; i++) {
        const r = recipes[i];
        const res = await client.query(
          `INSERT INTO featured_recipes (name, recipe_yield, profit_margin, is_active, sort_order) VALUES ($1, $2, $3, TRUE, $4) RETURNING id`,
          [r.name, r.yield, r.profitMargin, i]
        );
        const recipeId = res.rows[0].id;
        for (const ing of r.ingredients) {
          await client.query(
            `INSERT INTO featured_recipe_ingredients (recipe_id, name, quantity_used, unit, purchase_quantity, purchase_price) VALUES ($1, $2, $3, $4, $5, $6)`,
            [recipeId, ing.name, ing.quantityUsed, ing.unit, ing.purchaseQuantity, ing.purchasePrice]
          );
        }
      }
    }

    // Seed onboarding steps (only if table is empty)
    const onboardingCount = await client.query('SELECT COUNT(*) FROM onboarding_steps');
    if (parseInt(onboardingCount.rows[0].count) === 0) {
      console.log('Seeding onboarding steps...');
      const steps = [
        { title: 'Você sabe se está lucrando?', description: 'Muitas confeiteiras vendem muito, mas no final do mês o dinheiro some. O problema está no preço — calculado no "achismo", sem considerar todos os custos.', icon: 'sad-outline', iconColor: '#E91E8C', iconBg: '#F8BBD9' },
        { title: 'Calcule o custo real de cada receita', description: 'Cadastre seus ingredientes com preço e quantidade. O DocePreço calcula automaticamente quanto custa cada grama, cada unidade e cada receita completa.', icon: 'calculator-outline', iconColor: '#8B4513', iconBg: '#F5E6D0' },
        { title: 'Defina sua margem de lucro', description: 'Escolha quanto quer lucrar — 30%, 50%, 100% ou mais. O app mostra o preço de venda ideal para você nunca mais trabalhar no prejuízo.', icon: 'trending-up-outline', iconColor: '#4CAF50', iconBg: '#E8F5E9' },
        { title: 'Acompanhe suas vendas', description: 'Registre o que vendeu, em qual quantidade e por qual preço. Veja seu faturamento por dia, semana ou mês e entenda quando seu negócio cresce.', icon: 'cash-outline', iconColor: '#FF9800', iconBg: '#FFF3E0' },
      ];
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i];
        await client.query(
          `INSERT INTO onboarding_steps (title, description, icon, icon_color, icon_bg, sort_order, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, TRUE)`,
          [s.title, s.description, s.icon, s.iconColor, s.iconBg, i]
        );
      }
    }

    // Seed feature flags from existing premium features (only if table is empty)
    const flagCount = await client.query('SELECT COUNT(*) FROM feature_flags');
    if (parseInt(flagCount.rows[0].count) === 0) {
      console.log('Seeding feature flags...');
      const flags = [
        { key: 'pdfCustomBranding', description: 'PDF personalizado — logo, cores e sem marca DocePreço nos orçamentos' },
        { key: 'advancedReports', description: 'Relatórios completos — gráficos de faturamento, receitas mais vendidas e margem real' },
        { key: 'clientsManagement', description: 'Gestão de clientes — cadastro, histórico e aniversários' },
        { key: 'ordersManagement', description: 'Agenda de encomendas — pedidos, status de produção e lembretes de entrega' },
        { key: 'laborCostCalc', description: 'Cálculo profissional — mão de obra e custos fixos no preço real da receita' },
        { key: 'smartShoppingList', description: 'Lista de compras inteligente — calcula o que precisa comprar pras encomendas' },
        { key: 'ingredientPriceHistory', description: 'Histórico de preços — evolução do custo dos ingredientes ao longo do tempo' },
        { key: 'seasonalPricing', description: 'Precificação por temporada — ajuste automático no Natal, Páscoa e datas especiais' },
        { key: 'suggestedRecipes', description: 'Receitas sugeridas — receitas prontas como base para usuários premium' },
      ];
      for (const f of flags) {
        await client.query(
          'INSERT INTO feature_flags (key, description, is_enabled) VALUES ($1, $2, TRUE)',
          [f.key, f.description]
        );
      }
    }

    // RevenueCat alias mapping: maps RevenueCat IDs (including $RCAnonymousID) to our user UUIDs
    await client.query(`
      CREATE TABLE IF NOT EXISTS revenuecat_aliases (
        rc_id VARCHAR(255) PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_revenuecat_aliases_user ON revenuecat_aliases (user_id)`);

    // ── Caixa (abertura/fechamento de caixa) ──
    await client.query(`
      CREATE TABLE IF NOT EXISTS cash_sessions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        opened_at TIMESTAMP NOT NULL DEFAULT NOW(),
        closed_at TIMESTAMP NULL,
        opening_amount DECIMAL(10,2) NOT NULL DEFAULT 0,
        closing_counted DECIMAL(10,2) NULL,
        status VARCHAR(10) NOT NULL DEFAULT 'open',
        notes TEXT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_cash_sessions_user ON cash_sessions (user_id, status)`);

    await client.query(`
      CREATE TABLE IF NOT EXISTS cash_movements (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        session_id UUID NOT NULL REFERENCES cash_sessions(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type VARCHAR(12) NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        reason TEXT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_cash_movements_session ON cash_movements (session_id)`);

    // Vincula vendas ao caixa e registra a forma de pagamento
    await addColumnIfMissing(client, 'sales', 'payment_method', 'VARCHAR(20) NULL');
    await addColumnIfMissing(client, 'sales', 'session_id', 'UUID NULL REFERENCES cash_sessions(id) ON DELETE SET NULL');

    // Integra encomendas e vendas: ao marcar uma encomenda como entregue,
    // a venda é registrada automaticamente e fica vinculada pela order_id.
    await addColumnIfMissing(client, 'sales', 'order_id', 'UUID NULL REFERENCES orders(id) ON DELETE SET NULL');
    // Vendas de produtos da loja sem receita vinculada: recipe_id vira opcional
    // e o nome do produto fica registrado em product_name.
    await addColumnIfMissing(client, 'sales', 'product_name', 'VARCHAR(255) NULL');
    await client.query(`ALTER TABLE sales ALTER COLUMN recipe_id DROP NOT NULL`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_sales_order ON sales (order_id)`);

    // Desconto aplicado na venda (valor em R$ já resolvido, subtraído do total_revenue).
    await addColumnIfMissing(client, 'sales', 'discount', 'DECIMAL(10,2) NOT NULL DEFAULT 0');

    // Cliente da venda (opcional): "vendido para fulano".
    await addColumnIfMissing(client, 'sales', 'client_name', 'VARCHAR(255) NULL');

    // Índices para acelerar listagem/carregamento de receitas e suas relações
    await client.query(`CREATE INDEX IF NOT EXISTS idx_recipes_user ON recipes (user_id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_recipe_ingredients_recipe ON recipe_ingredients (recipe_id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_recipe_additional_costs_recipe ON recipe_additional_costs (recipe_id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_recipe_sub_recipes_recipe ON recipe_sub_recipes (recipe_id)`);

    // Índices em user_id de sales e ingredients: o painel admin de usuários calcula
    // COUNT/SUM por usuário via subqueries correlacionadas. Sem estes índices, cada
    // linha da lista dispara um sequential scan na tabela inteira (sales cresce muito),
    // deixando a listagem lenta no mobile e na web.
    await client.query(`CREATE INDEX IF NOT EXISTS idx_sales_user ON sales (user_id)`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_ingredients_user ON ingredients (user_id)`);

    // Valor pago por evento de assinatura — alimenta o histórico financeiro no admin.
    await addColumnIfMissing(client, 'premium_events', 'amount_cents', 'INTEGER');
    await addColumnIfMissing(client, 'premium_events', 'currency', "VARCHAR(3) NOT NULL DEFAULT 'BRL'");

    await addColumnIfMissing(client, 'support_messages', 'image_url', 'TEXT NULL');

    // Quando a confeiteira pede atendimento humano, as próximas mensagens dela
    // deixam de receber respostas automáticas e passam a avisar a equipe no Telegram.
    await addColumnIfMissing(client, 'users', 'support_human_requested_at', 'TIMESTAMP NULL');

    // Cliente do Stripe, para abrir o portal de cobrança sem depender de busca por e-mail.
    await addColumnIfMissing(client, 'users', 'stripe_customer_id', 'VARCHAR(100) NULL');
    // Preferências sincronizadas entre app e web (moeda, unidades, idioma, PDF)
    await addColumnIfMissing(client, 'users', 'preferences', "JSONB NOT NULL DEFAULT '{}'::jsonb");

    // Até aqui o pagamento por PIX era gravado como 'manual' — o mesmo valor que o
    // admin usa ao liberar acesso de cortesia —, então a tela de plano não teria como
    // saber onde a pessoa deve cancelar. Quem tem um pagamento PIX no histórico passa
    // a ser marcado como 'pix'; o restante segue como cortesia.
    await client.query(`
      UPDATE users u SET premium_platform = 'pix'
       WHERE u.premium_platform = 'manual'
         AND EXISTS (
           SELECT 1 FROM premium_events pe
            WHERE pe.user_id = u.id AND pe.source IN ('pix', 'pix_premium', 'pix_master')
         )
    `);

    // Loja Online (plano Master)
    await client.query(`
      CREATE TABLE IF NOT EXISTS store_settings (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        active BOOLEAN NOT NULL DEFAULT FALSE,
        store_name VARCHAR(255) NOT NULL,
        slug VARCHAR(100) NOT NULL UNIQUE,
        description TEXT NULL,
        accepts_delivery BOOLEAN NOT NULL DEFAULT TRUE,
        accepts_pickup BOOLEAN NOT NULL DEFAULT TRUE,
        min_order_value DECIMAL(10,2) NULL,
        cover_image_url TEXT NULL,
        payment_methods JSONB NOT NULL DEFAULT '["pix","cash","credit","debit"]'::jsonb,
        address TEXT NULL,
        city VARCHAR(120) NULL,
        category VARCHAR(30) NULL,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);

    // Marketplace (vitrine pública de lojas) — toda loja com active = TRUE aparece, sem opt-in separado.
    await addColumnIfMissing(client, 'store_settings', 'city', 'VARCHAR(120) NULL');
    await addColumnIfMissing(client, 'store_settings', 'category', 'VARCHAR(30) NULL');

    // Logo/foto de perfil da loja — exibida nas listas do marketplace (a capa fica só na página da loja).
    await addColumnIfMissing(client, 'store_settings', 'logo_url', 'TEXT NULL');

    // Coordenadas geocodificadas do endereço da loja — usadas na ordenação por distância do marketplace.
    await addColumnIfMissing(client, 'store_settings', 'latitude', 'DOUBLE PRECISION NULL');
    await addColumnIfMissing(client, 'store_settings', 'longitude', 'DOUBLE PRECISION NULL');

    // Horário de funcionamento: liga/desliga a loja automaticamente conforme o horário cadastrado.
    await addColumnIfMissing(client, 'store_settings', 'use_business_hours', 'BOOLEAN NOT NULL DEFAULT FALSE');
    await addColumnIfMissing(client, 'store_settings', 'business_hours', "JSONB NOT NULL DEFAULT '[]'::jsonb");

    // Toggle manual de pedidos: a loja continua publicada (active) e visível,
    // mas fechada para novos pedidos quando accepting_orders = FALSE.
    await addColumnIfMissing(client, 'store_settings', 'accepting_orders', 'BOOLEAN NOT NULL DEFAULT TRUE');

    // Cartão fidelidade da loja: o cliente acumula pedidos entregues até a meta
    // e recebe o benefício cadastrado pelo empresário.
    await addColumnIfMissing(client, 'store_settings', 'loyalty_enabled', 'BOOLEAN NOT NULL DEFAULT FALSE');
    await addColumnIfMissing(client, 'store_settings', 'loyalty_goal', 'INTEGER NOT NULL DEFAULT 10');
    await addColumnIfMissing(client, 'store_settings', 'loyalty_reward', 'VARCHAR(255) NULL');

    // PIX estático de recebimento da loja: chave do confeiteiro. O checkout gera
    // o copia-e-cola/QR com o valor do pedido e o cliente paga direto na conta do
    // dono (o DocePreço não intermedia o dinheiro). Confirmação manual pelo dono.
    await addColumnIfMissing(client, 'store_settings', 'pix_key', 'TEXT NULL');
    await addColumnIfMissing(client, 'store_settings', 'pix_key_type', 'VARCHAR(10) NULL');
    await addColumnIfMissing(client, 'store_settings', 'pix_receiver_name', 'VARCHAR(120) NULL');
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_store_settings_marketplace
      ON store_settings (store_name)
      WHERE active = TRUE
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS store_products (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        description TEXT NULL,
        photo_url TEXT NULL,
        public_price DECIMAL(10,2) NOT NULL,
        available BOOLEAN NOT NULL DEFAULT TRUE,
        recipe_id UUID NULL REFERENCES recipes(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_store_products_user ON store_products (user_id)`);

    // Desconto configurado por produto da loja online (percentual ou valor fixo).
    await addColumnIfMissing(client, 'store_products', 'discount_type', 'VARCHAR(10) NULL');
    await addColumnIfMissing(client, 'store_products', 'discount_value', 'DECIMAL(10,2) NULL');

    // Limite de estoque por produto do cardápio online (opcional). NULL = ilimitado
    // (comportamento padrão). Com número, o pedido online dá baixa e o produto some do
    // catálogo ao zerar; a reposição é manual (o dono edita o produto e informa o novo saldo).
    await addColumnIfMissing(client, 'store_products', 'stock', 'INTEGER NULL');

    // Categoria do produto no cardápio online (texto livre digitado pelo dono, ex.:
    // "Bolos", "Tortas", "Doces"). NULL/vazio = produto sem categoria (agrupado em
    // "Outros" no fim do cardápio). Só organiza a exibição — não afeta preço/estoque.
    await addColumnIfMissing(client, 'store_products', 'category', 'VARCHAR(60) NULL');

    // Ordem de exibição dos produtos e adicionais no cardápio (0 = padrão/topo).
    await addColumnIfMissing(client, 'store_products', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');
    await addColumnIfMissing(client, 'store_addons', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');

    // Limpeza de segurança: logs antigos de rotas de auth gravaram senhas em claro no
    // request_body (e tokens no response_body) antes da redação ser implementada.
    await client.query(`
      UPDATE request_logs SET request_body = NULL, response_body = NULL
      WHERE path IN ('/api/auth/login', '/api/auth/register', '/api/auth/forgot-password', '/api/auth/reset-password')
        AND (request_body IS NOT NULL OR response_body IS NOT NULL)
    `);

    // Itens adicionais da loja online (ex.: cobertura extra, embalagem para presente) —
    // o cliente escolhe na tela de detalhes do produto ao montar o pedido.
    await client.query(`
      CREATE TABLE IF NOT EXISTS store_addons (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL,
        price DECIMAL(10,2) NOT NULL DEFAULT 0,
        available BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_store_addons_user ON store_addons (user_id)`);

    // Ofertas de win-back: desconto individual para ex-assinantes voltarem.
    // O desconto é aplicado automaticamente no valor do PIX enquanto a oferta
    // estiver ativa; ao aprovar o pagamento a oferta vira 'redeemed'.
    await client.query(`
      CREATE TABLE IF NOT EXISTS winback_offers (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        discount_percent INTEGER NOT NULL DEFAULT 50 CHECK (discount_percent BETWEEN 1 AND 90),
        status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'redeemed', 'cancelled')),
        expires_at TIMESTAMP NOT NULL,
        push_sent BOOLEAN NOT NULL DEFAULT FALSE,
        email_sent BOOLEAN NOT NULL DEFAULT FALSE,
        whatsapp_sent BOOLEAN NOT NULL DEFAULT FALSE,
        pix_request_id UUID,
        redeemed_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_winback_user_status ON winback_offers (user_id, status)`);

    // Consentimento explícito para campanhas de marketing via WhatsApp. Registros
    // antigos ficam sem opt-in por padrão e, portanto, não recebem campanhas.
    await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_marketing_opt_in BOOLEAN NOT NULL DEFAULT FALSE`);
    await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS whatsapp_marketing_opted_in_at TIMESTAMP NULL`);

    // IDs e status oficiais da Cloud API, persistidos para sobreviver a reinícios.
    await client.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_messages (
        provider_message_id VARCHAR(255) PRIMARY KEY,
        recipient_phone VARCHAR(32),
        status VARCHAR(64) NOT NULL,
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_updated_at ON whatsapp_messages (updated_at DESC)`);

    // Assinaturas recorrentes via Pix Automático (Mercado Pago preapproval).
    // O usuário autoriza uma vez pelo init_point; cada cobrança aprovada chega
    // pelo webhook 'subscription_authorized_payment' e estende o premium.
    await client.query(`
      CREATE TABLE IF NOT EXISTS pix_subscriptions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        mp_preapproval_id VARCHAR(100),
        plan_tier VARCHAR(20) NOT NULL DEFAULT 'premium',
        plan_label VARCHAR(100) NOT NULL DEFAULT 'Mensal',
        amount_cents INTEGER NOT NULL,
        frequency_months INTEGER NOT NULL DEFAULT 1,
        status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'authorized', 'paused', 'cancelled')),
        init_point TEXT,
        last_charge_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_pix_subscriptions_user ON pix_subscriptions (user_id, created_at DESC)`);
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_pix_subscriptions_preapproval ON pix_subscriptions (mp_preapproval_id) WHERE mp_preapproval_id IS NOT NULL`);

    // Cobranças individuais da recorrência. O UNIQUE em mp_payment_id garante
    // que webhooks reenviados pelo MP não estendam o premium duas vezes.
    await client.query(`
      CREATE TABLE IF NOT EXISTS pix_subscription_charges (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        subscription_id UUID NOT NULL REFERENCES pix_subscriptions(id) ON DELETE CASCADE,
        mp_payment_id VARCHAR(100) NOT NULL UNIQUE,
        amount_cents INTEGER,
        status VARCHAR(30) NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_pix_sub_charges_sub ON pix_subscription_charges (subscription_id, created_at DESC)`);

    // Backfill idempotente dos valores já registrados (só toca linhas sem valor).
    // Stripe: o product_id codifica tier+plano (ex.: 'stripe_premium_monthly') → preço fixo conhecido.
    await client.query(`
      UPDATE premium_events SET amount_cents = CASE product_id
        WHEN 'stripe_premium_monthly' THEN 1490
        WHEN 'stripe_premium_annual'  THEN 12000
        WHEN 'stripe_master_monthly'  THEN 3000
        WHEN 'stripe_master_annual'   THEN 30000
      END
      WHERE source = 'stripe' AND amount_cents IS NULL
        AND product_id IN ('stripe_premium_monthly','stripe_premium_annual','stripe_master_monthly','stripe_master_annual')
    `);

    // PIX: o valor exato está em pix_requests, casado por usuário + aprovação mais próxima no tempo.
    await client.query(`
      UPDATE premium_events pe SET amount_cents = (
        SELECT p.amount_cents FROM pix_requests p
        WHERE p.user_id = pe.user_id AND p.status = 'approved' AND p.amount_cents > 0
        ORDER BY ABS(EXTRACT(EPOCH FROM (p.reviewed_at - pe.created_at)))
        LIMIT 1
      )
      WHERE pe.source = 'pix' AND pe.amount_cents IS NULL
    `);

    // RevenueCat: o Premium MENSAL de loja sempre custou R$ 14,90 (confirmado pelo cliente).
    // Anual e Master de loja não têm preço histórico definido — ficam para preenchimento manual.
    await client.query(`
      UPDATE premium_events SET amount_cents = 1490
      WHERE source = 'webhook' AND amount_cents IS NULL
        AND event_type IN ('INITIAL_PURCHASE', 'RENEWAL', 'NON_RENEWING_PURCHASE', 'UNCANCELLATION', 'PRODUCT_CHANGE')
        AND product_id IS NOT NULL
        AND product_id NOT ILIKE '%master%'
        AND product_id NOT ILIKE '%anual%'
        AND product_id NOT ILIKE '%annual%'
        AND product_id NOT ILIKE '%year%'
    `);

    // Para eventos sem product_id, preencher com default baseado na plataforma (iOS/Android = R$ 14,90)
    await client.query(`
      UPDATE premium_events SET amount_cents = 1490
      WHERE source IN ('webhook', 'app_sync') AND amount_cents IS NULL
        AND event_type IN ('INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'PRODUCT_CHANGE', 'NON_RENEWING_PURCHASE')
        AND platform IN ('ios', 'android')
    `);

    // Aumenta o campo purchase_quantity para acomodar valores grandes se necessário
    await client.query(`ALTER TABLE ingredients ALTER COLUMN purchase_quantity TYPE DECIMAL(15,3)`).catch(() => {});

    // Mesmo alargamento no histórico de preços (evita numeric field overflow ao salvar quantidades grandes)
    await client.query(`ALTER TABLE ingredient_price_history ALTER COLUMN purchase_quantity TYPE DECIMAL(15,3)`).catch(() => {});
    await client.query(`ALTER TABLE ingredient_price_history ALTER COLUMN purchase_unit_weight TYPE DECIMAL(15,3)`).catch(() => {});

    // Identidades Google/Apple são aditivas: usuários existentes mantêm email e senha.
    await client.query(`
      CREATE TABLE IF NOT EXISTS auth_identities (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider VARCHAR(20) NOT NULL CHECK (provider IN ('google', 'apple')),
        provider_subject VARCHAR(255) NOT NULL,
        provider_email VARCHAR(255),
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE (provider, provider_subject),
        UNIQUE (user_id, provider)
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_auth_identities_user ON auth_identities (user_id)`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS social_auth_nonces (
        nonce_hash VARCHAR(64) PRIMARY KEY,
        expires_at TIMESTAMP NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);

    await migrateConversions(client);
    await migrateStorePayments(client);
    await migrateDeletedUsers(client);
    await migrateCheckins(client);
    await migrateWhatsAppSales(client);
    await client.query(`CREATE TABLE IF NOT EXISTS recipe_slot_purchases (
      checkout_session_id TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount_cents INTEGER NOT NULL CHECK (amount_cents = 1099),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    await client.query('CREATE INDEX IF NOT EXISTS recipe_slot_purchases_user ON recipe_slot_purchases(user_id)');
    await client.query('COMMIT');
    console.log('\n✨ Migrations applied successfully');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Migration failed:', error);
    throw error;
  } finally {
    client.release();
  }
}

// Run standalone when called directly (npm run migrate)
if (require.main === module) {
  runMigrations()
    .then(() => pool.end())
    .catch(() => pool.end().then(() => process.exit(1)));
}
