import { pool } from './connection';

// Recupera as colunas usadas pela presença se a migração geral foi revertida.
export async function ensurePresenceColumns(): Promise<void> {
  await pool.query(`ALTER TABLE users
    ADD COLUMN IF NOT EXISTS last_presence_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE`);
}
