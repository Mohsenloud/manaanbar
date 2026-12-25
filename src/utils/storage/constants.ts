import {
  AppUser,
  PaymentMethod,
  PrintLayoutSettings,
  UserPermissions,
  UserRole,
} from '../../types';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cheque: 'چک (شماره، تاریخ و نام چک)',
  cash: 'نقدی',
  transfer: 'واریز به حساب',
  pos: 'کارتخوان فروشگاه (POS)',
  credit: 'حساب دفتری / نسیه',
};

export const STORAGE_KEYS = {
  PRODUCTS: 'factor_app_products_v1',
  CUSTOMERS: 'factor_app_customers_v1',
  INVOICES: 'factor_app_invoices_v1',
  PURCHASE_INVOICES: 'factor_app_purchase_invoices_v1',
  INBOUND_RECEIPTS: 'factor_app_inbound_receipts_v1',
  MOVEMENTS: 'factor_app_movements_v1',
  SETTINGS: 'factor_app_settings_v1',
  USERS: 'factor_app_users_v1',
  CURRENT_USER_ID: 'factor_app_current_user_id_v1',
  EXIT_SLIP_LOGS: 'factor_app_exit_slip_logs_v1',
  ACTIVITY_LOGS: 'factor_app_activity_logs_v1',
  DIRECT_TRANSFERS: 'factor_app_direct_transfers_v1',
  DELETED_INVOICES: 'factor_app_deleted_invoices_v1',
  TOMBSTONES: 'factor_app_tombstones_v1',
  SAVED_VEHICLES: 'factor_app_saved_vehicles_v1',
  CUSTOMER_TRANSACTIONS: 'factor_app_customer_transactions_v1',
  CATEGORIES: 'factor_app_categories_v1',
  USER_MESSAGES: 'factor_app_user_messages_v1',
  MESSAGE_RECIPIENTS: 'factor_app_message_recipients_v1',
  INVOICE_PRINT_PREFERENCES: 'factor_app_invoice_print_prefs_v1',
  EXIT_SLIP_PRINT_PREFERENCES: 'factor_app_exit_slip_print_prefs_v1',
  EXPORT_MODAL_PREFERENCES: 'factor_app_export_modal_prefs_v1',
};

export interface InvoicePrintPreferences {
  template: 'standard' | 'official' | 'thermal' | 'simple';
  pageSize: 'a4' | 'a5';
  orientation: 'portrait' | 'landscape';
}

export interface ExitSlipPrintPreferences {
  template: 'standard' | 'simple';
  pageSize: 'a4' | 'a5';
  orientation: 'portrait' | 'landscape';
  printLayout?: PrintLayoutSettings;
}

export interface ExportModalPreferences {
  pdfOrientation: 'landscape' | 'portrait';
  activePreviewTab: 'items' | 'invoices' | 'slips';
  docTypeFilter: 'all' | 'regular' | 'proforma';
  deliveryFilter: 'all' | 'delivered' | 'pending';
  reportType?: 'exit_slips' | 'invoices';
  itemTypeFilter?: 'all' | 'products' | 'services';
  selectedItemFilter?: string;
}

export interface AppTombstones {
  invoices: string[];
  products: string[];
  customers: string[];
  purchaseInvoices: string[];
  inboundReceipts: string[];
  directTransfers: string[];
  savedVehicles: string[];
  customerTransactions: string[];
  users: string[];
  categories: string[];
}

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, UserPermissions> = {
  admin: {
    canCreateInvoice: true,
    canViewInvoices: true,
    canCreatePurchaseInvoice: true,
    canViewPurchaseInvoices: true,
    canSettleInvoices: true,
    canDeleteInvoice: true,
    canManageInventory: true,
    canManageCustomers: true,
    canViewPayments: true,
    canViewReports: true,
    canViewBuyPrices: true,
    canAccessAdmin: true,
    canManageUsers: true,
  },
  supervisor: {
    canCreateInvoice: true,
    canViewInvoices: true,
    canCreatePurchaseInvoice: true,
    canViewPurchaseInvoices: true,
    canSettleInvoices: true,
    canDeleteInvoice: true,
    canManageInventory: true,
    canManageCustomers: true,
    canViewPayments: true,
    canViewReports: true,
    canViewBuyPrices: false,
    canAccessAdmin: false,
    canManageUsers: false,
  },
  cashier: {
    canCreateInvoice: true,
    canViewInvoices: true,
    canCreatePurchaseInvoice: false,
    canViewPurchaseInvoices: false,
    canSettleInvoices: true,
    canDeleteInvoice: false,
    canManageInventory: false,
    canManageCustomers: true,
    canViewPayments: true,
    canViewReports: false,
    canViewBuyPrices: false,
    canAccessAdmin: false,
    canManageUsers: false,
  },
  warehouse: {
    canCreateInvoice: false,
    canViewInvoices: false,
    canCreatePurchaseInvoice: false,
    canViewPurchaseInvoices: false,
    canSettleInvoices: false,
    canDeleteInvoice: false,
    canManageInventory: false,
    canManageCustomers: false,
    canViewPayments: false,
    canViewReports: false,
    canViewBuyPrices: false,
    canAccessAdmin: false,
    canManageUsers: false,
  },
  accountant: {
    canCreateInvoice: false,
    canViewInvoices: true,
    canCreatePurchaseInvoice: false,
    canViewPurchaseInvoices: true,
    canSettleInvoices: false,
    canDeleteInvoice: false,
    canManageInventory: false,
    canManageCustomers: true,
    canViewPayments: true,
    canViewReports: true,
    canViewBuyPrices: true,
    canAccessAdmin: false,
    canManageUsers: false,
  },
  custom: {
    canCreateInvoice: true,
    canViewInvoices: true,
    canCreatePurchaseInvoice: false,
    canViewPurchaseInvoices: true,
    canSettleInvoices: true,
    canDeleteInvoice: false,
    canManageInventory: false,
    canManageCustomers: false,
    canViewPayments: false,
    canViewReports: false,
    canViewBuyPrices: false,
    canAccessAdmin: false,
    canManageUsers: false,
  },
};

export function normalizeUserPermissions(
  role: UserRole,
  perms?: Partial<UserPermissions>
): UserPermissions {
  const roleDefaults = DEFAULT_ROLE_PERMISSIONS[role] || DEFAULT_ROLE_PERMISSIONS.custom;
  if (!perms) {
    return { ...roleDefaults };
  }

  // اگر نقش کاربر «انباردار» باشد، فقط دسترسی عملیاتی به حواله‌های ورود/خروج و امانی/تعمیرات دارد و هیچ دسترسی مالی/فاکتوری/مدیریتی ندارد
  if (role === 'warehouse') {
    return { ...DEFAULT_ROLE_PERMISSIONS.warehouse };
  }

  // در صورتی که نقش کاربر «حسابدار» (accountant) باشد، دسترسی صرفاً مشاهده است (بدون ثبت، ویرایش، تسویه یا حذف)
  const isStrictAccountant = role === 'accountant';
  const isAdmin = role === 'admin';
  const isRestrictedFromBuyPrices = role === 'cashier';

  if (isAdmin) {
    return { ...DEFAULT_ROLE_PERMISSIONS.admin };
  }

  return {
    canCreateInvoice: isStrictAccountant ? false : Boolean(perms.canCreateInvoice ?? roleDefaults.canCreateInvoice),
    canViewInvoices: Boolean(perms.canViewInvoices ?? roleDefaults.canViewInvoices),
    canCreatePurchaseInvoice: isStrictAccountant
      ? false
      : Boolean(perms.canCreatePurchaseInvoice ?? roleDefaults.canCreatePurchaseInvoice),
    canViewPurchaseInvoices: Boolean(
      perms.canViewPurchaseInvoices ??
        roleDefaults.canViewPurchaseInvoices ??
        (perms.canViewInvoices || perms.canManageInventory)
    ),
    canSettleInvoices: isStrictAccountant
      ? false
      : Boolean(
          perms.canSettleInvoices ??
            roleDefaults.canSettleInvoices ??
            (perms.canCreateInvoice || perms.canViewReports)
        ),
    canDeleteInvoice: isStrictAccountant ? false : Boolean(perms.canDeleteInvoice ?? roleDefaults.canDeleteInvoice),
    canManageInventory: isStrictAccountant ? false : Boolean(perms.canManageInventory ?? roleDefaults.canManageInventory),
    canManageCustomers: Boolean(perms.canManageCustomers ?? roleDefaults.canManageCustomers),
    canViewPayments: Boolean(
      perms.canViewPayments ??
        roleDefaults.canViewPayments ??
        (perms.canManageCustomers || perms.canViewReports || perms.canSettleInvoices)
    ),
    canViewReports: Boolean(perms.canViewReports ?? roleDefaults.canViewReports),
    canViewBuyPrices: isRestrictedFromBuyPrices
      ? false
      : isStrictAccountant
        ? true
        : Boolean(perms.canViewBuyPrices ?? roleDefaults.canViewBuyPrices),
    canAccessAdmin: isStrictAccountant ? false : Boolean(perms.canAccessAdmin ?? roleDefaults.canAccessAdmin),
    canManageUsers: isStrictAccountant ? false : Boolean(perms.canManageUsers ?? roleDefaults.canManageUsers),
  };
}

export function canUserViewBuyPrices(user?: AppUser | null): boolean {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'accountant' || user.permissions?.canAccessAdmin) return true;
  if (user.role === 'cashier' || user.role === 'warehouse') return false;
  return Boolean(user.permissions?.canViewBuyPrices);
}

/**
 * Normalizes Persian/Arabic characters (ي/ى -> ی, ك -> ک) and collapses whitespace
 * so category names never splinter into visual duplicates.
 */
export function normalizeCategoryName(raw?: string | null): string {
  return String(raw || '')
    .replace(/[\u200B\uFEFF]/g, '')
    .replace(/[يیى]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();
}

export function categoryKey(raw?: string | null): string {
  return normalizeCategoryName(raw).toLowerCase();
}

export const COMMON_PRODUCT_UNITS: string[] = [
  'عدد',
  'بسته',
  'کارتن',
  'کیلوگرم',
  'متر',
  'شاخه',
  'کیسه',
  'دستگاه',
  'ست',
  'لیتر',
  'حلقه',
  'جفت',
  'قوطی',
  'تن',
];

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'مدیر کل (دسترسی نامحدود)',
  supervisor: 'سرپرست (همه فعالیت‌ها بجز پنل و مدیریت کاربران)',
  cashier: 'صندوق‌دار و فروشنده',
  warehouse: 'انباردار (فقط حواله‌های ورود/خروج و امانی/تعمیرات)',
  accountant: 'حسابدار و تحلیلگر مالی (فقط مشاهده و گزارش‌گیری)',
  custom: 'سطح دسترسی سفارشی',
};

