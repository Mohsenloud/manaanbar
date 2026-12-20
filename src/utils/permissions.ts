import { AppUser, StoreSettings, UserRole } from '../types';

/**
 * Checks whether a given application navigation tab is permitted for the active user
 * and compliant with overall system store settings.
 */
export function isTabPermitted(
  tab: string,
  user?: AppUser | null,
  settings?: StoreSettings
): boolean {
  if (!user) return false;

  // انباردار فقط به داشبورد و بخش حواله‌های ورود/خروج و امانی/تعمیرات دسترسی دارد و هیچ دسترسی دیگری ندارد
  if (user.role === 'warehouse') {
    if (tab === 'dashboard') return true;
    if (tab === 'inventory') return settings?.enableInventory !== false;
    return false;
  }

  switch (tab) {
    case 'dashboard':
      return true; // Dashboard is universally accessible for all authenticated users to see overview and quick actions

    case 'new-invoice':
      return !isReadOnlyUser(user) && (user.role === 'admin' || Boolean(user.permissions.canAccessAdmin) || Boolean(user.permissions.canCreateInvoice));

    case 'invoices':
      return user.role === 'admin' || Boolean(user.permissions.canAccessAdmin) || Boolean(user.permissions.canViewInvoices);

    case 'purchases':
      if (settings?.enablePurchases === false) return false;
      if (user.role === 'admin' || user.permissions.canAccessAdmin) return true;
      if (user.permissions.canViewPurchaseInvoices !== undefined || user.permissions.canCreatePurchaseInvoice !== undefined) {
        return Boolean(
          user.permissions.canViewPurchaseInvoices ||
          user.permissions.canCreatePurchaseInvoice
        );
      }
      return Boolean(
        user.permissions.canManageInventory ||
        user.permissions.canViewInvoices
      );

    case 'inventory':
      return (
        settings?.enableInventory !== false &&
        (user.role === 'admin' || Boolean(user.permissions.canAccessAdmin) || Boolean(user.permissions.canManageInventory))
      );

    case 'customers':
      return (
        settings?.enableCustomers !== false &&
        (user.role === 'admin' || Boolean(user.permissions.canAccessAdmin) || Boolean(user.permissions.canManageCustomers))
      );

    case 'payments':
      if (settings?.enablePayments === false) return false;
      if (user.role === 'admin' || user.permissions.canAccessAdmin) return true;
      if (user.permissions.canViewPayments !== undefined) {
        return Boolean(user.permissions.canViewPayments);
      }
      return Boolean(
        user.permissions.canManageCustomers ||
          user.permissions.canViewReports ||
          user.permissions.canSettleInvoices
      );

    case 'reports':
      return (
        settings?.enableReports !== false &&
        (user.role === 'admin' || Boolean(user.permissions.canAccessAdmin) || Boolean(user.permissions.canViewReports))
      );

    case 'admin':
      return Boolean(
        user.role === 'admin' || user.permissions.canAccessAdmin || user.permissions.canManageUsers
      );

    case 'messages':
      return settings?.enableUserMessaging !== false;

    default:
      return false;
  }
}

/**
 * Checks whether the user is a warehouse operator (restricted exclusively to exit slips, inbound receipts & loan/repair transfers).
 */
export function isWarehouseUser(user?: AppUser | null): boolean {
  return user?.role === 'warehouse';
}

/**
 * Checks whether the user can record physical warehouse entry/exit operations (inbound receipt confirmation, exit slip delivery, loan/repair transfers).
 */
export function canUserOperateWarehouseVouchers(user?: AppUser | null): boolean {
  if (!user) return false;
  if (isReadOnlyUser(user)) return false;
  return (
    user.role === 'admin' ||
    user.role === 'warehouse' ||
    Boolean(user.permissions?.canAccessAdmin || user.permissions?.canManageInventory)
  );
}

/**
 * Checks whether the user is a strict read-only viewer (accountant — view & export only, no create/edit/delete/settle).
 */
export function isReadOnlyUser(user?: AppUser | null): boolean {
  return user?.role === 'accountant';
}

/**
 * Checks whether the user is allowed to create, edit, delete, import, or record transactions/follow-ups for customers.
 * Note: 'accountant' is read-only and 'warehouse' has no customer access.
 */
export function canUserModifyCustomers(user?: AppUser | null): boolean {
  if (!user || isReadOnlyUser(user) || isWarehouseUser(user)) return false;
  return user.role === 'admin' || Boolean(user.permissions?.canAccessAdmin) || Boolean(user.permissions?.canManageCustomers);
}

/**
 * Checks whether the user is allowed to create or edit purchase/service invoices.
 * Note: 'accountant' is strictly read-only and 'warehouse' cannot create/edit purchase invoices.
 */
export function canUserCreatePurchase(user?: AppUser | null): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.permissions?.canAccessAdmin) return true;
  if (isReadOnlyUser(user) || isWarehouseUser(user)) return false;
  if (user.permissions.canCreatePurchaseInvoice !== undefined) {
    return Boolean(user.permissions.canCreatePurchaseInvoice);
  }
  return Boolean(user.permissions.canManageInventory);
}

/**
 * Checks whether the user is allowed to view purchase/service invoices.
 */
export function canUserViewPurchases(user?: AppUser | null): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.permissions?.canAccessAdmin) return true;
  if (isWarehouseUser(user)) return false;
  if (user.permissions.canViewPurchaseInvoices !== undefined) {
    return Boolean(user.permissions.canViewPurchaseInvoices || user.permissions.canCreatePurchaseInvoice);
  }
  return Boolean(
    user.permissions.canViewInvoices ||
    user.permissions.canManageInventory
  );
}

/**
 * Checks whether the user is allowed to register payments / settle sales & purchase invoices.
 * Note: 'accountant' is strictly read-only and 'warehouse' has no financial settlement access.
 */
export function canUserSettleInvoice(user?: AppUser | null): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.permissions?.canAccessAdmin) return true;
  if (isReadOnlyUser(user) || isWarehouseUser(user)) return false;
  if (user.permissions.canSettleInvoices !== undefined) {
    return Boolean(user.permissions.canSettleInvoices);
  }
  return Boolean(
    user.permissions.canCreateInvoice ||
    user.permissions.canViewReports ||
    user.permissions.canManageCustomers
  );
}

/**
 * Checks whether the user is allowed to create or edit sales invoices / proformas.
 */
export function canUserCreateSalesInvoice(user?: AppUser | null): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.permissions?.canAccessAdmin) return true;
  if (isReadOnlyUser(user) || isWarehouseUser(user)) return false;
  return Boolean(user.permissions.canCreateInvoice);
}

/**
 * Checks whether the user is allowed to delete invoices.
 */
export function canUserDeleteInvoice(user?: AppUser | null): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.permissions?.canAccessAdmin) return true;
  if (isReadOnlyUser(user) || isWarehouseUser(user)) return false;
  return Boolean(user.permissions.canDeleteInvoice);
}

/**
 * Determines the optimal and most relevant landing tab for a user immediately upon login,
 * according to their role archetype and granted permissions.
 */
export function getDefaultTabForUser(
  user?: AppUser | null,
  settings?: StoreSettings
): string {
  if (!user) return 'dashboard';

  // Role-specific targeted landing tabs
  if (
    user.role === 'warehouse' &&
    isTabPermitted('inventory', user, settings)
  ) {
    return 'inventory';
  }

  // General dashboard provides immediate overview and 1-tap quick actions
  if (isTabPermitted('dashboard', user, settings)) return 'dashboard';

  // Ordered priority evaluation
  if (isTabPermitted('new-invoice', user, settings)) return 'new-invoice';
  if (isTabPermitted('inventory', user, settings)) return 'inventory';
  if (isTabPermitted('invoices', user, settings)) return 'invoices';
  if (isTabPermitted('purchases', user, settings)) return 'purchases';
  if (isTabPermitted('reports', user, settings)) return 'reports';
  if (isTabPermitted('customers', user, settings)) return 'customers';
  if (isTabPermitted('payments', user, settings)) return 'payments';
  if (isTabPermitted('admin', user, settings)) return 'admin';

  return 'dashboard';
}

/**
 * Returns list of all tab IDs currently allowed for the given user
 */
export function getAllowedTabsForUser(
  user?: AppUser | null,
  settings?: StoreSettings
): string[] {
  if (!user) return [];
  const allTabs = ['dashboard', 'new-invoice', 'invoices', 'purchases', 'inventory', 'customers', 'payments', 'reports', 'messages', 'admin'];
  return allTabs.filter((tab) => isTabPermitted(tab, user, settings));
}

/**
 * Visual styling and label for user role badge
 */
export function getRoleBadgeConfig(role: UserRole): {
  label: string;
  badgeBg: string;
  badgeText: string;
  borderColor: string;
} {
  switch (role) {
    case 'admin':
      return {
        label: 'مدیر کل سیستم',
        badgeBg: 'bg-emerald-100 dark:bg-emerald-950/70',
        badgeText: 'text-emerald-800 dark:text-emerald-300',
        borderColor: 'border-emerald-200 dark:border-emerald-800/70',
      };
    case 'supervisor':
      return {
        label: 'سرپرست فروش و عملیات',
        badgeBg: 'bg-teal-100 dark:bg-teal-950/70',
        badgeText: 'text-teal-800 dark:text-teal-300',
        borderColor: 'border-teal-200 dark:border-teal-800/70',
      };
    case 'cashier':
      return {
        label: 'صندوق‌دار و فروشنده',
        badgeBg: 'bg-blue-100 dark:bg-blue-950/70',
        badgeText: 'text-blue-800 dark:text-blue-300',
        borderColor: 'border-blue-200 dark:border-blue-800/70',
      };
    case 'warehouse':
      return {
        label: 'انباردار (ورود، خروج و امانی)',
        badgeBg: 'bg-amber-100 dark:bg-amber-950/70',
        badgeText: 'text-amber-800 dark:text-amber-300',
        borderColor: 'border-amber-200 dark:border-amber-800/70',
      };
    case 'accountant':
      return {
        label: 'حسابدار (فقط مشاهده)',
        badgeBg: 'bg-purple-100 dark:bg-purple-950/70',
        badgeText: 'text-purple-800 dark:text-purple-300',
        borderColor: 'border-purple-200 dark:border-purple-800/70',
      };
    default:
      return {
        label: 'دسترسی سفارشی',
        badgeBg: 'bg-slate-100 dark:bg-slate-800',
        badgeText: 'text-slate-800 dark:text-slate-200',
        borderColor: 'border-slate-200 dark:border-slate-700',
      };
  }
}

/**
 * Checks whether a user holds specific permission(s).
 * - If user is 'admin', returns true immediately.
 * - Supports single permission key or array of keys (either ANY or ALL based on requireAll).
 * - If user lacks permission, returns false so that UI elements can be completely hidden.
 */
export function hasPermission(
  user?: AppUser | null,
  permission?: keyof AppUser['permissions'] | (keyof AppUser['permissions'])[],
  requireAll: boolean = false
): boolean {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (!permission) return true;

  const isRestrictedRole = isWarehouseUser(user) || isReadOnlyUser(user);
  if (!isRestrictedRole && user.permissions?.canAccessAdmin) return true;

  const checkSingle = (p: keyof AppUser['permissions']): boolean => {
    if (isReadOnlyUser(user)) {
      const readOnlyAllowed: (keyof AppUser['permissions'])[] = [
        'canViewInvoices',
        'canViewPurchaseInvoices',
        'canViewPayments',
        'canViewReports',
        'canViewBuyPrices',
      ];
      return readOnlyAllowed.includes(p) && Boolean(user.permissions?.[p]);
    }
    if (isWarehouseUser(user)) {
      return p === 'canManageInventory' || p === 'canViewInvoices'
        ? Boolean(user.permissions?.[p])
        : false;
    }
    return Boolean(user.permissions?.[p]);
  };

  if (Array.isArray(permission)) {
    if (permission.length === 0) return true;
    return requireAll
      ? permission.every((p) => checkSingle(p))
      : permission.some((p) => checkSingle(p));
  }

  return checkSingle(permission);
}

