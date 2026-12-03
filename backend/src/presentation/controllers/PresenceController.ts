import { Request, Response } from 'express';
import { pool } from '../../infrastructure/database/connection';
import { AuthRequest } from '../middleware/authMiddleware';

const ONLINE_WINDOW_SECONDS = 60;

export async function recordPresence(req: AuthRequest, res: Response): Promise<void> {
  if (!req.userId || req.impersonated) {
    res.status(204).end();
    return;
  }

  try {
    await pool.query(
      `UPDATE users
       SET last_presence_at = NOW()
       WHERE id = $1 AND COALESCE(is_active, TRUE)
         AND (last_presence_at IS NULL OR last_presence_at <= NOW() - INTERVAL '10 seconds')`,
      [req.userId],
    );
    res.status(204).end();
  } catch (error) {
    console.error('[Presence] Erro ao registrar presença:', error);
    res.status(500).json({ success: false, error: 'Não foi possível registrar a presença.' });
  }
}

export async function listOnlineUsers(_req: Request, res: Response): Promise<void> {
  res.set('Cache-Control', 'no-store');
  try {
    const { rows } = await pool.query(
      `SELECT id, company_name AS "companyName", email, last_presence_at AS "lastSignalAt"
       FROM users
       WHERE last_presence_at > NOW() - ($1::integer * INTERVAL '1 second')
         AND COALESCE(is_active, TRUE)
       ORDER BY last_presence_at DESC, id ASC`,
      [ONLINE_WINDOW_SECONDS],
    );

    res.json({ success: true, data: { users: rows, windowSeconds: ONLINE_WINDOW_SECONDS } });
  } catch (error) {
    console.error('[Presence] Erro ao listar usuários online:', error);
    res.status(500).json({ success: false, error: 'Não foi possível consultar quem está online.' });
  }
}
