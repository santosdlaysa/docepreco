import { apiClient } from './client';
import { notifySalesChanges } from './salesChanges';
import { Sale, CreateSaleDTO } from '../../domain/entities/Sale';
import { analyticsEvents } from '../analytics/analytics';

export const saleApi = {
  getAll: async (period?: 'week' | 'month'): Promise<Sale[]> => {
    const params = period ? { period } : {};
    const response = await apiClient.get('/sales', { params });
    return response.data.data;
  },

  create: async (data: CreateSaleDTO): Promise<Sale> => {
    const response = await apiClient.post('/sales', data);
    notifySalesChanges();
    const sale: Sale = response.data.data;
    analyticsEvents.saleCreated({ id: sale?.id, quantitySold: data.quantitySold, paymentMethod: data.paymentMethod, recipeId: data.recipeId, orderId: sale?.orderId });
    return sale;
  },

  update: async (id: string, data: CreateSaleDTO): Promise<Sale> => {
    const response = await apiClient.put(`/sales/${id}`, data);
    notifySalesChanges();
    return response.data.data;
  },

  delete: async (id: string): Promise<void> => {
    await apiClient.delete(`/sales/${id}`);
    notifySalesChanges();
  },
};
