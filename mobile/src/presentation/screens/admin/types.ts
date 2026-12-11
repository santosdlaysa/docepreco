import type { AdminUserListFilters } from '../../../data/api/adminApi';

export type AdminStackParamList = {
  AdminDashboard: undefined;
  AdminUsers: (AdminUserListFilters & {
    subscriptionStatus?: 'active' | 'expiring' | 'expired';
  }) | undefined;
  AdminLogs: undefined;
  AdminUserDetail: { userId: string };
  AdminPix: undefined;
  AdminSupport: undefined;
  AdminSupportChat: { userId: string; companyName: string };
  AdminBanners: undefined;
  AdminNotifications: undefined;
  AdminCoupons: undefined;
  AdminCheckins: undefined;
};
