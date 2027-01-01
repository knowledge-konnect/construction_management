import type { FastifyInstance } from 'fastify';
import { registerStagesRoutes } from './projectResources/stages.js';
import { registerProgressRoutes } from './projectResources/progress.js';
import { registerAccessRoutes } from './projectResources/access.js';
import { registerExpensePaymentsRoutes } from './projectResources/expensePayments.js';
import { registerInvestorsRoutes } from './projectResources/investors.js';
import { registerPurchaseOrdersRoutes } from './projectResources/purchaseOrders.js';
import { registerWeeklyUpdateRoutes } from './projectResources/weeklyUpdate.js';
import { registerExtraWorkRoutes } from './projectResources/extraWorks.js';
import { registerPaymentPlanRoutes } from './projectResources/paymentPlan.js';
import { registerMaterialReceiptsRoutes } from './projectResources/materialReceipts.js';

/** Registers every project sub-resource route (stages, progress, access, payments, investors, POs, material receipts). */
export function registerProjectResourceRoutes(app: FastifyInstance) {
    registerStagesRoutes(app);
    registerProgressRoutes(app);
    registerAccessRoutes(app);
    registerExpensePaymentsRoutes(app);
    registerInvestorsRoutes(app);
    registerPurchaseOrdersRoutes(app);
    registerMaterialReceiptsRoutes(app);
    registerPaymentPlanRoutes(app);
    registerExtraWorkRoutes(app);
    registerWeeklyUpdateRoutes(app);
}
