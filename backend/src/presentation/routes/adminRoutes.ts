import { Router } from 'express';
import { AdminController } from '../controllers/AdminController';
import { ActivationController } from '../controllers/ActivationController';
import { listOnlineUsers } from '../controllers/PresenceController';
import { adminMiddleware } from '../middleware/adminMiddleware';
import { buildAdminRegistrationSubscriptionReport } from '../../infrastructure/services/adminReportService';

import { pool } from '../../infrastructure/database/connection';
import { getFreeRecipeLimit } from '../../domain/services/premium';
import { opportunitiesSql, conversionFunnelSql } from '../../infrastructure/services/conversionService';
import { getAssistantQuestions, getAssistantUsage } from '../../infrastructure/services/assistantUsageService';

const router = Router();
const controller = new AdminController();

router.use(adminMiddleware);
router.get('/activation', (req, res) => new ActivationController().report(req, res));

router.get('/conversion-opportunities', async (_req, res) => {
  try {
    const limit = await getFreeRecipeLimit();
    const [opportunities, funnel] = await Promise.all([
      pool.query(opportunitiesSql, [limit]), pool.query(conversionFunnelSql),
    ]);
    res.json({ success: true, data: { limit, ...opportunities.rows[0].data, funnel: funnel.rows } });
  } catch {
    res.status(500).json({ success: false, error: 'Não foi possível carregar as oportunidades.' });
  }
});
router.get('/stats', (req, res) => controller.getStats(req, res));
router.get('/online-users', listOnlineUsers);
router.get('/subscriptions', (req, res) => controller.getSubscriptionDashboard(req, res));
router.get('/reports/registrations-subscriptions', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const file = await buildAdminRegistrationSubscriptionReport();
    res.attachment('docepreco-cadastros-e-assinaturas.xlsx');
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(file);
  } catch (error) {
    console.error('[Admin] Registration and subscription report:', error);
    res.status(500).json({ success: false, error: 'Não foi possível gerar a planilha.' });
  }
});
router.get('/business-metrics', (req, res) => controller.getBusinessMetrics(req, res));
router.get('/assistant-questions', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const days = req.query.days === undefined ? 30 : Number(req.query.days);
  const page = req.query.page === undefined ? 1 : Number(req.query.page);
  if (![7, 30, 90].includes(days) || !Number.isSafeInteger(page) || page < 1 || page > 10000) {
    res.status(400).json({ success: false, error: 'Período ou página inválidos.' });
    return;
  }
  try {
    res.json({ success: true, data: await getAssistantQuestions(days, page) });
  } catch (error) {
    console.error('[Admin] Assistant questions:', error);
    res.status(500).json({ success: false, error: 'Não foi possível carregar as perguntas do assistente.' });
  }
});
router.get('/assistant-usage', async (req, res) => {
  const days = Number(req.query.days);
  const period = [7, 30, 90].includes(days) ? days : 30;
  try {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: await getAssistantUsage(period) });
  } catch (error) {
    console.error('[Admin] Assistant usage:', error);
    res.status(500).json({ success: false, error: 'Não foi possível carregar o uso do assistente.' });
  }
});
router.get('/users', (req, res) => controller.listUsers(req, res));
router.get('/users/inactive', (req, res) => controller.listInactiveUsers(req, res));
router.get('/users/deleted', (req, res) => controller.listDeletedUsers(req, res));
router.post('/users/:id/return-access', (req, res) => controller.sendReturnAccess(req, res));
router.get('/stores', (req, res) => controller.listStores(req, res));
router.get('/users/:id', (req, res) => controller.getUser(req, res));
router.delete('/users/:id', (req, res) => controller.deleteInactiveUser(req, res));
router.get('/logs', (req, res) => controller.getLogs(req, res));
router.get('/request-logs', (req, res) => controller.getRequestLogs(req, res));
router.get('/request-logs/routes', (req, res) => controller.getRouteSummary(req, res));
router.get('/security', (req, res) => controller.getSecurityOverview(req, res));
router.post('/users/:id/premium', (req, res) => controller.setPremium(req, res));
router.patch('/users/:id/signup-platform', (req, res) => controller.setSignupPlatform(req, res));
router.post('/users/:id/grant-trial', (req, res) => controller.grantTrial(req, res));
router.post('/users/:id/impersonate', (req, res) => controller.impersonateUser(req, res));
router.get('/users/:id/data', (req, res) => controller.getUserData(req, res));
router.put('/users/:id/ingredients/:ingredientId', (req, res) => controller.updateUserIngredient(req, res));
router.post('/users/:id/ingredients/merge-duplicates', (req, res) => controller.mergeUserDuplicateIngredients(req, res));
router.put('/users/:id/recipes/:recipeId', (req, res) => controller.updateUserRecipe(req, res));
router.post('/users/:id/reset-password', (req, res) => controller.resetUserPassword(req, res));
router.post('/users/:id/toggle-active', (req, res) => controller.toggleUserActive(req, res));
router.get('/users/:id/premium-history', (req, res) => controller.getPremiumHistory(req, res));
router.patch('/premium-events/:id', (req, res) => controller.updatePremiumEventAmount(req, res));
router.post('/send-update-email', (req, res) => controller.sendUpdateEmail(req, res));
router.get('/settings/daily-registration-goal', (req, res) => controller.getDailyRegistrationGoal(req, res));
router.put('/settings/daily-registration-goal', (req, res) => controller.setDailyRegistrationGoal(req, res));

router.post('/db/query', (req, res) => controller.executeQuery(req, res));

export default router;
