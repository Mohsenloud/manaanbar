import { 
  Product, 
  Customer, 
  Invoice, 
  InvoiceItem,
  StockMovement, 
  StockMovementType,
  StoreSettings, 
  AppUser, 
  UserRole, 
  UserPermissions, 
  ExitSlipData, 
  ExitSlipPrintRecord, 
  ExitSlipDeliveryBatch,
  ExitSlipDeliveryItemQty,
  PaymentMethod,
  PurchaseInvoice,
  InboundReceipt,
  InvoiceShareLink,
  ActivityLog,
  ActivityLogSeverity,
  ActivityActionCategory,
  ServerBackupInfo,
  DirectTransfer,
  DirectTransferItem,
  DirectTransferReturnRecord,
  SavedVehicle,
  CustomerTransaction,
  CustomerLedgerEntry,
  PublicCustomerRemittance,
  PublicCustomerDeposit,
  PublicCustomerLedger,
  DEFAULT_PRINT_LAYOUT,
  PrintLayoutSettings,
  UserMessage,
  MessageRecipientOption
} from '../types';
import { getCurrentJalaliDate, getCurrentJalaliTime, jalaliToGregorian, toEnglishDigits } from './jalali';
import {
  ensureProductCodesAndBarcodes,
  generateNextProductCode,
  generateProductBarcode,
  generateVariantCode,
  generateVariantBarcode,
  generateNextInvoiceNumber,
  generateNextExitSlipNumber,
  generateNextInboundReceiptNumber,
  generateNextPurchaseInvoiceNumber,
  generateNextTransferNumber,
  renameCategoryCode,
} from './codeGenerator';
import { apiFetch, hasAuthToken, waitForSessionReady } from './authClient';
import { normalizeSearchText } from './searchHelper';
import { hasPhysicalGoods, isPureServiceInvoice } from './serviceHelper';
import { getExitSlipItemProgress, roundExitQty } from './exitSlipHelper';

function isReadOnlyRole(role?: string): boolean {
  return role === 'accountant';
}

function safeLocalStorageSet(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err: any) {
    // Handle QuotaExceededError by trimming old activity logs and retrying once
    if (
      err &&
      (err.name === 'QuotaExceededError' ||
        err.code === 22 ||
        err.code === 1014 ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED')
    ) {
      try {
        const logsRaw = localStorage.getItem('factor_app_activity_logs_v1');
        if (logsRaw) {
          const parsed = JSON.parse(logsRaw);
          if (Array.isArray(parsed) && parsed.length > 80) {
            localStorage.setItem('factor_app_activity_logs_v1', JSON.stringify(parsed.slice(0, 80)));
          }
        }
        localStorage.setItem(key, value);
        return true;
      } catch {
        console.warn(`[Storage] Quota exceeded while writing key "${key}". Data will still sync to server.`);
      }
    }
    return false;
  }
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cheque: 'چک (شماره، تاریخ و نام چک)',
  cash: 'نقدی',
  transfer: 'واریز به حساب',
  pos: 'کارتخوان فروشگاه (POS)',
  credit: 'حساب دفتری / نسیه',
};

const STORAGE_KEYS = {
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

const initialUsers: AppUser[] = [
  {
    id: 'user-1',
    username: 'admin',
    fullName: 'حمیدرضا سپهری',
    role: 'admin',
    roleTitle: 'مدیر کل سیستم',
    permissions: { ...DEFAULT_ROLE_PERMISSIONS.admin },
    isActive: true,
    avatarColor: 'emerald',
    phone: '۰۹۱۲۳۴۵۶۷۸۹',
    hasPassword: true,
    createdAt: getCurrentJalaliDate(),
  },
  {
    id: 'user-2',
    username: 'cashier1',
    fullName: 'سارا محمدی',
    role: 'cashier',
    roleTitle: 'صندوق‌دار شیفت صبح',
    permissions: { ...DEFAULT_ROLE_PERMISSIONS.cashier },
    isActive: true,
    avatarColor: 'blue',
    phone: '۰۹۳۵۱۱۱۲۲۳۳',
    hasPassword: true,
    createdAt: getCurrentJalaliDate(),
  },
  {
    id: 'user-3',
    username: 'warehouse1',
    fullName: 'علی رضایی',
    role: 'warehouse',
    roleTitle: 'سرپرست انبار مرکزی',
    permissions: { ...DEFAULT_ROLE_PERMISSIONS.warehouse },
    isActive: true,
    avatarColor: 'amber',
    phone: '۰۹۱۹۷۷۷۸۸۹۹',
    hasPassword: true,
    createdAt: getCurrentJalaliDate(),
  },
  {
    id: 'user-4',
    username: 'accountant1',
    fullName: 'مریم احمدی',
    role: 'accountant',
    roleTitle: 'حسابدار و تحلیلگر مالی',
    permissions: { ...DEFAULT_ROLE_PERMISSIONS.accountant },
    isActive: true,
    avatarColor: 'purple',
    phone: '۰۹۱۲۸۸۸۹۹۰۰',
    hasPassword: true,
    createdAt: getCurrentJalaliDate(),
  },
  {
    id: 'user-5',
    username: 'supervisor1',
    fullName: 'کامران امینی',
    role: 'supervisor',
    roleTitle: 'سرپرست فروش و عملیات',
    permissions: { ...DEFAULT_ROLE_PERMISSIONS.supervisor },
    isActive: true,
    avatarColor: 'teal',
    phone: '۰۹۱۲۰۱۱۴۴۵۵',
    hasPassword: true,
    createdAt: getCurrentJalaliDate(),
  },
];

const initialProducts: Product[] = [
  {
    id: 'prod-hardener-1',
    code: '1000',
    barcode: '2100000010009',
    name: 'پودر سخت کننده خشک پاش صنعتی',
    category: 'مصالح بتن و کفسازی',
    unit: 'کیسه ۲۵ کیلویی',
    buyPrice: 2800000,
    sellPrice: 3500000,
    wholesalePrice: 3250000,
    stock: 155,
    minStockAlert: 20,
    description: 'پودر سخت کننده ضدسایش پایه سیمانی و سیلیسی ویژه کفسازی بتنی',
    updatedAt: getCurrentJalaliDate(),
    priceHistory: [
      {
        id: 'ph-init-1',
        date: '1403/09/10',
        buyPrice: 2550000,
        sellPrice: 3200000,
        wholesalePrice: 2980000,
        supplierName: 'کارخانه شیمی‌بتن البرز',
        invoiceNumber: 'P-101',
        note: 'خرید پارت اول پاییز',
      },
      {
        id: 'ph-init-2',
        date: getCurrentJalaliDate(),
        buyPrice: 2800000,
        sellPrice: 3500000,
        wholesalePrice: 3250000,
        supplierName: 'کارخانه شیمی‌بتن البرز',
        invoiceNumber: 'P-104',
        note: 'بروزرسانی نرخ خرید کارخانه',
      },
    ],
    hasVariants: true,
    variants: [
      {
        id: 'var-hardener-grey',
        name: 'طوسی',
        code: '1000-GR',
        barcode: '2110000100011',
        buyPrice: 2800000,
        sellPrice: 3500000,
        wholesalePrice: 3250000,
        stock: 80,
        minStockAlert: 15,
      },
      {
        id: 'var-hardener-red',
        name: 'قرمز',
        code: '1000-RD',
        barcode: '2110000100028',
        buyPrice: 2950000,
        sellPrice: 3750000,
        wholesalePrice: 3480000,
        stock: 45,
        minStockAlert: 10,
      },
      {
        id: 'var-hardener-green',
        name: 'سبز',
        code: '1000-GN',
        barcode: '2110000100035',
        buyPrice: 3200000,
        sellPrice: 4100000,
        wholesalePrice: 3800000,
        stock: 30,
        minStockAlert: 10,
      },
    ],
  },
  {
    id: 'prod-1',
    code: '1001',
    barcode: '2100000010016',
    name: 'لپ‌تاپ ایسوس Vivobook 15 (Core i5/16GB/512SSD)',
    category: 'رایانه و لپ‌تاپ',
    unit: 'دستگاه',
    buyPrice: 28500000,
    sellPrice: 33200000,
    wholesalePrice: 31500000,
    stock: 6,
    minStockAlert: 2,
    description: 'رنگ نقره‌ای، گارانتی ۲۴ ماهه سازگار',
    updatedAt: getCurrentJalaliDate(),
  },
  {
    id: 'prod-2',
    code: '1002',
    barcode: '2100000010023',
    name: 'ماوس بی‌سیم لاجیتک مدل M185',
    category: 'لوازم جانبی',
    unit: 'عدد',
    buyPrice: 430000,
    sellPrice: 590000,
    wholesalePrice: 525000,
    stock: 18,
    minStockAlert: 5,
    description: 'اتصال دانگل USB نانو، رنگ مشکی/خاکستری',
    updatedAt: getCurrentJalaliDate(),
  },
  {
    id: 'prod-3',
    code: '1003',
    barcode: '2100000010030',
    name: 'کیبورد مکانیکی گیمینگ تسکو GK 8128',
    category: 'لوازم جانبی',
    unit: 'عدد',
    buyPrice: 1350000,
    sellPrice: 1890000,
    stock: 2, // هشدار موجودی کم!
    minStockAlert: 4,
    description: 'سوئیچ آبی، نورپردازی RGB قابل تنظیم',
    updatedAt: getCurrentJalaliDate(),
  },
  {
    id: 'prod-4',
    code: '1004',
    barcode: '2100000010047',
    name: 'هارد اکسترنال وسترن دیجیتال Elements ظرفیت 1TB',
    category: 'ذخیره‌سازی',
    unit: 'عدد',
    buyPrice: 2900000,
    sellPrice: 3650000,
    stock: 9,
    minStockAlert: 3,
    description: 'پورت USB 3.0، مقاوم در برابر شوک',
    updatedAt: getCurrentJalaliDate(),
  },
  {
    id: 'prod-5',
    code: '1005',
    barcode: '2100000010054',
    name: 'بسته کاغذ A4 دابل ای Double A (۵۰۰ برگی ۸۰ گرم)',
    category: 'ملزومات اداری',
    unit: 'بسته',
    buyPrice: 195000,
    sellPrice: 245000,
    stock: 42,
    minStockAlert: 10,
    description: 'کاغذ درجه یک اداری مناسب پرینترهای لیزری',
    updatedAt: getCurrentJalaliDate(),
  },
  {
    id: 'prod-6',
    code: '1006',
    barcode: '2100000010061',
    name: 'فلش مموری سن‌دیسک Ultra Flair 64GB',
    category: 'ذخیره‌سازی',
    unit: 'عدد',
    buyPrice: 310000,
    sellPrice: 420000,
    stock: 0, // ناموجود
    minStockAlert: 5,
    description: 'بدنه فلزی ضد خش سرعت خواندن 150MB/s',
    updatedAt: getCurrentJalaliDate(),
  },
  {
    id: 'prod-7',
    code: '1007',
    barcode: '2100000010078',
    name: 'کابل تبدیل چندکاره Type-C به HDMI و USB3',
    category: 'کابل و رابط',
    unit: 'عدد',
    buyPrice: 250000,
    sellPrice: 390000,
    stock: 14,
    minStockAlert: 4,
    description: 'کیفیت 4K، مناسب اتصال موبایل و لپ‌تاپ به تلویزیون',
    updatedAt: getCurrentJalaliDate(),
  },
];

const initialCustomers: Customer[] = [
  {
    id: 'cust-1',
    name: 'شرکت فناوران داده‌پرداز پایتخت',
    phone: '۰۲۱-۸۸۹۹۰۰۱۱',
    nationalId: '۱۰۱۰۴۵۶۷۸۹۰',
    address: 'تهران، خیابان میرداماد، برج آرین، طبقه ۷ واحد ۱۴',
    notes: 'مشتری حقوقی معتبر - طرف قرارداد پشتیبانی و خرید عمده',
    customerType: 'colleague',
    createdAt: getCurrentJalaliDate(),
  },
  {
    id: 'cust-2',
    name: 'مهندس آرش رستمی',
    phone: '۰۹۱۲۱۱۱۴۴۵۵',
    nationalId: '۰۰۱۴۸۷۲۲۳۱',
    address: 'تهران، سعادت‌آباد، میدان کاج، خ سرو غربی',
    notes: 'مشتری دائمی تجهیزات اداری',
    customerType: 'regular',
    createdAt: getCurrentJalaliDate(),
  },
  {
    id: 'cust-3',
    name: 'دکتر نرگس حسینی',
    phone: '۰۹۳۵۴۵۶۷۸۹۰',
    nationalId: '۱۲۸۹۳۴۴۵۶۱',
    address: 'اصفهان، خیابان شیخ بهایی، مجتمع پزشکی سینا',
    notes: '',
    createdAt: getCurrentJalaliDate(),
  },
];

const initialInvoices: Invoice[] = [];

const initialPurchaseInvoices: PurchaseInvoice[] = [];

const initialInboundReceipts: InboundReceipt[] = [];

const initialMovements: StockMovement[] = [];

const initialSettings: StoreSettings = {
  appName: 'مافی',
  showStoreEditionBadge: true,
  storeName: 'بازرگانی و سیستم‌های دیجیتال سپهر',
  tagline: 'توزیع‌کننده مستقیم کالای دیجیتال، تجهیزات اداری و شبکه',
  sellerName: 'حمیدرضا سپهری',
  phone: '۰۲۱-۸۸۲۲۳۳۴۴',
  mobile: '۰۹۱۲۳۴۵۶۷۸۹',
  economicCode: '۴۱۱۴۸۷۹۵۴۳۲۱',
  nationalCode: '۱۰۱۰۹۸۷۶۵۴۳',
  registrationNumber: '۵۴۳۲۱۰',
  address: 'تهران، خیابان ولیعصر، تقاطع طالقانی، مجتمع نور، واحد ۲۰۴',
  postalCode: '۱۴۱۵۸۳۳۶۵۴',
  invoiceFooterText: 'از خرید و حسن اعتماد شما صمیمانه سپاسگزاریم.',
  currency: 'تومان',

  // کنترل ماژول‌های سامانه
  enableInventory: true,
  enableCustomers: true,
  enableReports: true,
  enablePurchases: true,
  enablePayments: true,
  enableProforma: true,
  enableDirectTransfers: true,
  enableUserMessaging: true,
  allowAllUsersToSendMessages: true,
  webInvoiceEnabled: true,
  showLowStockAlerts: true,
  showHeaderClock: true,

  // رفتار فاکتورساز
  autoDeductStock: true,
  allowNegativeStock: false,
  enableItemDiscount: true,
  enableInvoiceDiscount: true,
  taxEnabled: false,
  taxPercent: 10,
  officialTaxPercent: 10,
  autoApplyOfficialTax: true,
  enableDueDate: true,
  enableInvoiceNotes: true,
  autoPrintAfterSave: false,

  // قالب‌های چاپ
  enableStandardTemplate: true,
  enableOfficialTemplate: true,
  enableThermalTemplate: true,
  enableSimpleTemplate: true,
  defaultTemplate: 'standard',
  enableSimpleExitSlipTemplate: true,
  defaultExitSlipTemplate: 'standard',

  // روش‌های پرداخت
  enableChequePayment: true,
  enableCashPayment: true,
  enableTransferPayment: true,
  enablePosPayment: true,
  enableCreditPayment: true,

  // شبکه اجتماعی و پیام‌رسان‌ها جهت ارسال حواله‌ها و فاکتورها (تعیین شده توسط مدیر)
  socialShareUrl: '',
  socialChannelTitle: 'کانال هماهنگی و انبارداری',
  telegramUsername: '',
  whatsappNumber: '',
  eitaaChannel: '',
  baleChannel: '',
  warehouses: [
    { id: 'wh-1', name: 'انبار مرکزی', code: 'WH-01', address: 'تهران، جاده مخصوص، کیلومتر ۱۲، سوله شماره ۴', phone: '۰۲۱-۵۵۴۴۳۳۲۲', managerName: 'مرتضی اکبری', isDefault: true },
    { id: 'wh-2', name: 'انبار شعبه ۱', code: 'WH-02', address: 'تهران، خیابان امیرکبیر، کوچه بهار، پلاک ۲۴', phone: '۰۲۱-۳۳۴۴۵۵۶۶', managerName: 'علی رضایی', isDefault: false },
    { id: 'wh-3', name: 'انبار ضایعات و رزرو', code: 'WH-03', address: 'تهران، انتهای جاده قدیم، پلاک ۸', phone: '۰۲۱-۲۲۳۳۴۴۵۵', managerName: 'حسن مرادی', isDefault: false },
  ],
  defaultWarehouseId: 'wh-1',
  originWarehouseName: 'انبار مرکزی سپهر',
  originWarehouseCode: 'WH-01',
  originWarehouseAddress: 'تهران، جاده مخصوص، کیلومتر ۱۲، خیابان بهار، سوله شماره ۴',
  originWarehousePhone: '۰۲۱-۵۵۴۴۳۳۲۲',
  originWarehouseManager: 'مرتضی اکبری (انباردار مرکزی)',

  // کیفیت و وضوح فایل‌های خروجی PDF (فاکتور و حواله خروج انبار)
  pdfInvoiceQuality: 'standard',
  pdfExitSlipQuality: 'high',
  pdfSyncQuality: false,

  // تنظیمات ربات تلگرام
  telegramBotEnabled: false,
  telegramBotToken: '',
  telegramChatId: '',
  telegramApiUrl: 'https://api.telegram.org',
  telegramProxyUrl: '',
  telegramSendMode: 'text_only',
  telegramAutoSendInvoice: false,
  telegramAutoSendProforma: false,
  telegramAutoSendPurchaseInvoice: false,
  telegramAutoSendCustomerPayment: true,
  telegramAutoSendSupplierPayment: true,
  telegramAutoSendOnlyConfirmed: true,
  telegramAutoSendOnProformaConvert: true,
  telegramAutoSendProformaReminder: true,
  telegramAutoSendChequeReminder: true,
  telegramAutoSendExitSlip: false,
  telegramAutoSendExitSlipIssue: false,
  telegramAutoSendExitSlipConfirm: false,
  telegramAutoSendInboundReceipt: false,
  telegramAutoSendInboundReceiptIssue: false,
  telegramAutoSendInboundReceiptConfirm: false,
  telegramAutoSendCustomerDirect: true,
  telegramInvoicePageSize: 'a4',
  telegramInvoiceOrientation: 'portrait',
  telegramInvoiceTemplate: 'standard',
  telegramExitSlipPageSize: 'a4',
  telegramExitSlipOrientation: 'portrait',
  telegramExitSlipTemplate: 'standard',
  telegramCaptionTemplate: '',

  // تنظیمات هوش مصنوعی و ویس تلگرام
  aiProvider: 'gemini',
  aiApiKey: '',
  aiModel: 'gemini-4-hydrogen',
  aiBaseUrl: '',
  aiProfiles: [],
  activeAiProfileId: '',
  aiVoiceInboundEnabled: true,
  aiVoiceAutoMatchProducts: true,
  aiVoiceRequireAdminApproval: true,
  aiPlateOcrEnabled: true,
  aiCustomPrompt: '',
  aiVoiceAllowedChatIds: '',
  telegramWebhookSecret: '',

  // تنظیمات ابعاد، فونت‌ها و جدول چاپ و خروجی PDF
  printLayout: DEFAULT_PRINT_LAYOUT,
};

const initialActivityLogs: ActivityLog[] = [];

function detectClientDeviceInfo(): string {
  if (typeof navigator === 'undefined') return 'مرورگر وب';
  const ua = navigator.userAgent || '';
  if (!ua) return 'مرورگر وب';

  let os = 'نامشخص';
  let form = typeof window !== 'undefined' && window.innerWidth < 768 ? 'موبایل' : 'رایانه';
  if (/Android/i.test(ua)) {
    os = 'Android';
    form = 'موبایل';
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    os = 'iOS';
    form = /iPad/i.test(ua) ? 'تبلت' : 'موبایل';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
  } else if (/Mac OS X|Macintosh/i.test(ua)) {
    os = 'macOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser = 'مرورگر';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return `${browser} • ${os} (${form})`;
}

export function inferClientLogSeverity(actionType?: string, category?: string): ActivityLogSeverity {
  const act = String(actionType || '').toLowerCase();
  const cat = String(category || '').toLowerCase();
  if (
    act.includes('delete') ||
    act.includes('restore') ||
    act.includes('clear_logs') ||
    act.includes('import_sql') ||
    act.includes('lockout') ||
    act.includes('recovery_reset') ||
    act.includes('return')
  ) {
    return 'critical';
  }
  if (
    act.includes('failed_login') ||
    act.includes('edit') ||
    act.includes('update') ||
    act.includes('adjust') ||
    act.includes('recovery_request') ||
    act.includes('share_link') ||
    act.includes('prune') ||
    cat === 'settings' ||
    cat === 'users'
  ) {
    return 'warning';
  }
  return 'info';
}

function isLegacyDemoSeedLogClient(log: any): boolean {
  if (!log || typeof log !== 'object') return false;
  const id = String(log.id || '');
  if (!['log-1', 'log-2', 'log-3', 'log-4'].includes(id)) return false;
  const details = String(log.details || '');
  return (
    details.includes('شماره INV-1001 برای مشتری شرکت فناوران') ||
    details.includes('REC-1001 مربوط به فاکتور خرید PUR-1001') ||
    details.includes('احراز هویت مدیر ارشد') ||
    details.includes('کسر خودکار موجودی انبار هنگام صدور فاکتور')
  );
}

function computeLogSortMsClient(log: Partial<ActivityLog>): number {
  if (typeof log.createdAtMs === 'number' && Number.isFinite(log.createdAtMs) && log.createdAtMs > 0) {
    return log.createdAtMs;
  }
  const idMatch = String(log.id || '').match(/^log-(\d{12,15})(?:-|$)/);
  if (idMatch) {
    return Number(idMatch[1]);
  }
  const ts = toEnglishDigits(String(log.timestamp || log.dateOnly || ''));
  const m = ts.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\D+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (m) {
    const [gy, gm, gd] = jalaliToGregorian(Number(m[1]), Number(m[2]), Number(m[3]));
    return (
      Date.UTC(gy, gm - 1, gd, Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)) -
      3.5 * 3600 * 1000
    );
  }
  return 0;
}

function mergeActivityLogsClient(existing: ActivityLog[], incoming: ActivityLog[], maxItems = 2000): ActivityLog[] {
  const map = new Map<string, ActivityLog>();
  const add = (list: ActivityLog[]) => {
    for (const raw of Array.isArray(list) ? list : []) {
      if (!raw || typeof raw !== 'object' || !raw.id || isLegacyDemoSeedLogClient(raw)) continue;
      const prev = map.get(raw.id);
      const normalized: ActivityLog = {
        ...raw,
        severity: raw.severity || inferClientLogSeverity(raw.actionType, raw.category),
      };
      if (!prev) {
        map.set(raw.id, normalized);
      } else {
        map.set(raw.id, {
          ...prev,
          ...normalized,
          ipAddress: normalized.ipAddress || prev.ipAddress,
          source: prev.source === 'server' || normalized.source === 'server' ? 'server' : (normalized.source || prev.source),
          createdAtMs: normalized.createdAtMs || prev.createdAtMs,
        });
      }
    }
  };
  add(existing);
  add(incoming);
  return Array.from(map.values())
    .sort((a, b) => computeLogSortMsClient(b) - computeLogSortMsClient(a))
    .slice(0, maxItems);
}

const initialDirectTransfers: DirectTransfer[] = [];

export const initialSavedVehicles: SavedVehicle[] = [
  {
    id: 'veh-1',
    vehicleType: 'وانت نیسان',
    vehicleInfo: 'وانت نیسان - (آبی) - پلاک: ۲۴ ع ۵۶۷ ایران ۶۸',
    driverName: 'علی رضایی',
    driverPhone: '۰۹۱۲۳۴۵۶۷۸۹',
    plateNumber: '۲۴ ع ۵۶۷ ایران ۶۸',
    colorDesc: 'آبی',
    notes: 'باربری اختصاصی انبار مرکزی',
    createdAt: '۱۴۰۳/۰۶/۰۱',
  },
  {
    id: 'veh-2',
    vehicleType: 'خاور / ایسوزو',
    vehicleInfo: 'خاور / ایسوزو - (سفید) - پلاک: ۸۸ ع ۲۱۴ ایران ۱۱',
    driverName: 'محمد کاظمی',
    driverPhone: '۰۹۳۵۱۱۱۲۲۳۳',
    plateNumber: '۸۸ ع ۲۱۴ ایران ۱۱',
    colorDesc: 'سفید',
    notes: 'حمل بارهای سنگین و حجیم',
    createdAt: '۱۴۰۳/۰۶/۰۵',
  },
  {
    id: 'veh-3',
    vehicleType: 'وانت پراید',
    vehicleInfo: 'وانت پراید - (سفید) - پلاک: ۶۳ ب ۹۱۵ ایران ۲۱',
    driverName: 'رضا کریمی',
    driverPhone: '۰۹۱۲۹۸۷۶۵۴۳',
    plateNumber: '۶۳ ب ۹۱۵ ایران ۲۱',
    colorDesc: 'سفید',
    notes: 'ارسال سریع درون‌شهری',
    createdAt: '۱۴۰۳/۰۶/۱۰',
  },
];

export const StorageService = {
  _listeners: [] as Array<() => void>,
  _lastServerRevision: 0,
  _lastServerChecksum: '',
  _sessionEpoch: 0,
  _lastLocalSettingsSaveTime: 0,
  _lastLocalExitSlipSaveTime: 0,
  _inFlightPushCount: 0,
  _pushChain: Promise.resolve(true) as Promise<boolean>,
  _pendingPushPayload: {} as Record<string, any>,
  _pushTimer: null as any,

  getSessionEpoch(): number {
    return this._sessionEpoch;
  },

  subscribe(fn: () => void) {
    this._listeners.push(fn);
    return () => {
      this._listeners = this._listeners.filter((l) => l !== fn);
    };
  },

  notifyChange() {
    this._listeners.forEach((fn) => {
      try {
        fn();
      } catch (err) {
        console.error('Listener notify error:', err);
      }
    });
  },

  // Track deleted items across all entities to prevent zombie rebirth during sync
  getDeletedTombstones(): AppTombstones {
    const emptyTombstones: AppTombstones = {
      invoices: [],
      products: [],
      customers: [],
      purchaseInvoices: [],
      inboundReceipts: [],
      directTransfers: [],
      savedVehicles: [],
      customerTransactions: [],
      users: [],
      categories: [],
    };

    try {
      const raw = localStorage.getItem(STORAGE_KEYS.TOMBSTONES);
      let tombstones: AppTombstones = emptyTombstones;
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          tombstones = { ...emptyTombstones, ...parsed };
        }
      }

      // Backward compatibility with DELETED_INVOICES key
      const legacyInvoices = localStorage.getItem(STORAGE_KEYS.DELETED_INVOICES);
      if (legacyInvoices) {
        const arr = JSON.parse(legacyInvoices);
        if (Array.isArray(arr)) {
          const set = new Set([...(tombstones.invoices || []), ...arr]);
          tombstones.invoices = Array.from(set);
        }
      }

      return tombstones;
    } catch {
      return emptyTombstones;
    }
  },

  getDeletedInvoiceIds(): Set<string> {
    const tombstones = this.getDeletedTombstones();
    return new Set<string>(tombstones.invoices || []);
  },

  recordTombstone(entityType: keyof AppTombstones, id: string | string[]) {
    try {
      const ids = (Array.isArray(id) ? id : [id]).filter(Boolean).map((i) => String(i).trim());
      if (ids.length === 0) return;

      const current = this.getDeletedTombstones();
      const list = new Set(current[entityType] || []);
      ids.forEach((item) => list.add(item));
      current[entityType] = Array.from(list).slice(-2000);

      safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(current));

      if (entityType === 'invoices') {
        safeLocalStorageSet(STORAGE_KEYS.DELETED_INVOICES, JSON.stringify(current.invoices));
      }

      // Fire dedicated instant delete API to central server
      const apiTypeMap: Record<keyof AppTombstones, string> = {
        invoices: 'invoice',
        products: 'product',
        customers: 'customer',
        purchaseInvoices: 'purchaseInvoice',
        inboundReceipts: 'inboundReceipt',
        directTransfers: 'directTransfer',
        savedVehicles: 'savedVehicle',
        customerTransactions: 'customerTransaction',
        users: 'user',
        categories: 'category',
      };

      const activeRole = this.getCurrentUser()?.role;
      if (isReadOnlyRole(activeRole) || activeRole === 'warehouse') {
        return;
      }

      ids.forEach((itemId) => {
        apiFetch('/api/db/delete-item', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
          body: JSON.stringify({ type: apiTypeMap[entityType] || entityType, id: itemId }),
        })
          .then((res) => res.json())
          .then((json) => {
            if (json?.revision && typeof json.revision === 'number') {
              const prevRev = this._lastServerRevision;
              if (prevRev > 0 && json.revision === prevRev + 1) {
                this._lastServerRevision = json.revision;
                if (json?.checksum) {
                  this._lastServerChecksum = json.checksum;
                }
              } else {
                this._lastServerChecksum = '';
                setTimeout(() => {
                  this.syncFromServer(true);
                }, 0);
              }
            }
          })
          .catch(() => {});
      });
    } catch (e) {
      console.error('Failed to record tombstone:', e);
    }
  },

  markInvoiceDeleted(invoiceIds: string | string[]) {
    try {
      const ids = (Array.isArray(invoiceIds) ? invoiceIds : [invoiceIds]).filter(Boolean).map((i) => String(i).trim());
      this.recordTombstone('invoices', ids);

      const delSet = this.getDeletedInvoiceIds();
      const remaining = this.getInvoices().filter((inv) => !delSet.has(inv.id));
      safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(remaining));

      // Also clean up local exit slips
      const logs = this.getExitSlipLogs();
      let logsChanged = false;
      ids.forEach((id) => {
        if (logs[id]) {
          delete logs[id];
          logsChanged = true;
        }
      });
      if (logsChanged) {
        safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(logs));
      }

      this.pushToServer({
        deletedInvoiceIds: Array.from(delSet),
        tombstones: this.getDeletedTombstones(),
        invoices: remaining,
        ...(logsChanged ? { exitSlipLogs: logs } : {}),
      });
      this.notifyChange();
    } catch {}
  },

  // Coalesced / debounced push to server for rapid sequential updates
  queuePushToServer(partialPayload?: Record<string, any>) {
    if (partialPayload) {
      this._pendingPushPayload = {
        ...this._pendingPushPayload,
        ...partialPayload,
      };
    }
    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
    }
    this._pushTimer = setTimeout(() => {
      this._pushTimer = null;
      const toSend = { ...this._pendingPushPayload };
      this._pendingPushPayload = {};
      this.pushToServer(toSend);
    }, 60);
  },

  // Atomic multi-entity save for invoice workflows (Invoice + Stock deduction + Kardex movements + Exit Slips + Logs)
  saveInvoiceTransaction(params: {
    invoices: Invoice[];
    products?: Product[];
    movements?: StockMovement[];
    customers?: Customer[];
    activityLogs?: ActivityLog[];
    exitSlipLogs?: Record<string, ExitSlipData>;
  }) {
    const effectiveProducts = params.products || this.getProducts();
    let finalInvoices = params.invoices;

    if (params.products) {
      const { products: ensuredProducts } = ensureProductCodesAndBarcodes(params.products);
      safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(ensuredProducts));
      params.products = ensuredProducts;
    }

    // Reconcile exitSlipLogs & invoice.exitSlip atomically alongside invoices
    let resolvedExitSlipLogs = params.exitSlipLogs
      ? { ...params.exitSlipLogs }
      : { ...this.getExitSlipLogs() };

    if (finalInvoices) {
      const delSet = this.getDeletedInvoiceIds();
      let exitLogsChanged = Boolean(params.exitSlipLogs);

      // Remove slips for deleted or proforma or pure-service invoices
      const activeIds = new Set(finalInvoices.map((i) => i.id));
      for (const existingId of Object.keys(resolvedExitSlipLogs)) {
        if (delSet.has(existingId) || !activeIds.has(existingId)) {
          delete resolvedExitSlipLogs[existingId];
          exitLogsChanged = true;
        }
      }

      const physicalRegularInvoices = finalInvoices.filter(
        (inv) => !inv.isProforma && !delSet.has(inv.id) && hasPhysicalGoods(inv, effectiveProducts)
      );

      finalInvoices = finalInvoices.map((inv) => {
        if (inv.isProforma || delSet.has(inv.id) || !hasPhysicalGoods(inv, effectiveProducts)) {
          if (resolvedExitSlipLogs[inv.id]) {
            delete resolvedExitSlipLogs[inv.id];
            exitLogsChanged = true;
          }
          if (inv.exitSlip) {
            const { exitSlip: _removed, ...restInv } = inv;
            return restInv;
          }
          return inv;
        }

        const existingLog = resolvedExitSlipLogs[inv.id];
        const slipNum =
          existingLog?.slipNumber ||
          inv.exitSlip?.slipNumber ||
          generateNextExitSlipNumber(resolvedExitSlipLogs, physicalRegularInvoices);
        const mergedLog: ExitSlipData = {
          ...(inv.exitSlip || {}),
          ...(existingLog || {}),
          invoiceId: inv.id,
          slipNumber: slipNum,
          printCount: existingLog?.printCount ?? inv.exitSlip?.printCount ?? 0,
          history: existingLog?.history ?? inv.exitSlip?.history ?? [],
        };
        if (
          !existingLog ||
          existingLog.slipNumber !== mergedLog.slipNumber ||
          inv.exitSlip?.slipNumber !== mergedLog.slipNumber
        ) {
          resolvedExitSlipLogs[inv.id] = mergedLog;
          exitLogsChanged = true;
        }
        return {
          ...inv,
          exitSlip: mergedLog,
        };
      });

      safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(finalInvoices));
      if (exitLogsChanged || params.exitSlipLogs) {
        safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(resolvedExitSlipLogs));
        this._lastLocalExitSlipSaveTime = Date.now();
      }
    } else if (params.exitSlipLogs) {
      safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(resolvedExitSlipLogs));
      this._lastLocalExitSlipSaveTime = Date.now();
    }

    if (params.movements) {
      safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(params.movements));
    }
    if (params.customers) {
      safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(params.customers));
    }
    if (params.activityLogs) {
      safeLocalStorageSet(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(params.activityLogs));
    }

    // Cancel any debounced partial pushes and perform one consolidated atomic push
    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
      this._pushTimer = null;
    }
    const deletedArr = Array.from(this.getDeletedInvoiceIds());
    const payload: Record<string, any> = {
      invoices: finalInvoices,
      exitSlipLogs: resolvedExitSlipLogs,
      deletedInvoiceIds: deletedArr,
      ...this._pendingPushPayload,
    };
    if (params.products) payload.products = params.products;
    if (params.movements) payload.movements = params.movements;
    if (params.customers) payload.customers = params.customers;
    if (params.activityLogs) payload.activityLogs = params.activityLogs;
    this._pendingPushPayload = {};

    this.pushToServer(payload);
    this.notifyChange();
  },

  // Atomic multi-entity save for purchase & inbound receipt workflows (Categories + Products + Movements + Receipts + Purchases + Tombstones)
  saveInboundTransaction(params: {
    categories?: string[];
    revivedCategoryNames?: string[];
    products?: Product[];
    movements?: StockMovement[];
    inboundReceipts?: InboundReceipt[];
    purchaseInvoices?: PurchaseInvoice[];
    deletedInboundReceiptIds?: string[];
    deletedPurchaseInvoiceIds?: string[];
  }) {
    const tombstones = this.getDeletedTombstones();
    let tombstonesChanged = false;

    const normalizedRevived = (params.revivedCategoryNames || [])
      .map((n) => normalizeCategoryName(n))
      .filter(Boolean);
    if (normalizedRevived.length > 0 && Array.isArray(tombstones.categories) && tombstones.categories.length > 0) {
      const reviveKeySet = new Set(normalizedRevived.map((n) => categoryKey(n)));
      const filteredCatTombstones = tombstones.categories.filter((c) => !reviveKeySet.has(categoryKey(c)));
      if (filteredCatTombstones.length !== tombstones.categories.length) {
        tombstones.categories = filteredCatTombstones;
        tombstonesChanged = true;
      }
    }

    const delReceiptIds = (params.deletedInboundReceiptIds || []).map((id) => String(id).trim()).filter(Boolean);
    if (delReceiptIds.length > 0) {
      const receiptDelSet = new Set(tombstones.inboundReceipts || []);
      delReceiptIds.forEach((id) => receiptDelSet.add(id));
      tombstones.inboundReceipts = Array.from(receiptDelSet).slice(-2000);
      tombstonesChanged = true;
    }

    const delPurchaseIds = (params.deletedPurchaseInvoiceIds || []).map((id) => String(id).trim()).filter(Boolean);
    if (delPurchaseIds.length > 0) {
      const purchaseDelSet = new Set(tombstones.purchaseInvoices || []);
      delPurchaseIds.forEach((id) => purchaseDelSet.add(id));
      tombstones.purchaseInvoices = Array.from(purchaseDelSet).slice(-2000);
      tombstonesChanged = true;
    }

    let cleanCategories: string[] | undefined;
    if (params.categories) {
      const defaultKey = categoryKey('عمومی');
      const catDelSet = new Set(
        (tombstones.categories || [])
          .map((c) => categoryKey(c))
          .filter((k) => Boolean(k) && k !== defaultKey)
      );
      const seenLower = new Set<string>();
      cleanCategories = [];
      for (const rawCat of params.categories) {
        const trimmed = normalizeCategoryName(rawCat);
        if (!trimmed) continue;
        const lower = trimmed.toLowerCase();
        if (lower !== defaultKey && catDelSet.has(lower)) continue;
        if (seenLower.has(lower)) continue;
        seenLower.add(lower);
        cleanCategories.push(lower === defaultKey ? 'عمومی' : trimmed);
      }
      if (!seenLower.has(defaultKey)) {
        cleanCategories.unshift('عمومی');
      }
    }

    let ensuredProducts: Product[] | undefined;
    if (params.products) {
      const prodDelSet = new Set(tombstones.products || []);
      const cleanProducts = params.products.filter((p) => !prodDelSet.has(p.id));
      ensuredProducts = ensureProductCodesAndBarcodes(cleanProducts).products;
    }

    let cleanReceipts: InboundReceipt[] | undefined;
    if (params.inboundReceipts) {
      const inbDelSet = new Set(tombstones.inboundReceipts || []);
      cleanReceipts = params.inboundReceipts.filter((r) => !inbDelSet.has(r.id));
    }

    let cleanPurchases: PurchaseInvoice[] | undefined;
    if (params.purchaseInvoices) {
      const purchDelSet = new Set(tombstones.purchaseInvoices || []);
      cleanPurchases = params.purchaseInvoices.filter((p) => !purchDelSet.has(p.id));
    }

    if (tombstonesChanged) {
      safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(tombstones));
    }
    if (cleanCategories) {
      safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(cleanCategories));
    }
    if (ensuredProducts) {
      safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(ensuredProducts));
    }
    if (params.movements) {
      safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(params.movements));
    }
    if (cleanReceipts) {
      safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(cleanReceipts));
    }
    if (cleanPurchases) {
      safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(cleanPurchases));
    }

    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
      this._pushTimer = null;
    }

    const payload: Record<string, any> = {
      ...this._pendingPushPayload,
      tombstones,
    };
    if (cleanCategories) payload.categories = cleanCategories;
    if (normalizedRevived.length > 0) payload.reviveCategories = normalizedRevived;
    if (ensuredProducts) payload.products = ensuredProducts;
    if (params.movements) payload.movements = params.movements;
    if (cleanReceipts) payload.inboundReceipts = cleanReceipts;
    if (cleanPurchases) payload.purchaseInvoices = cleanPurchases;
    this._pendingPushPayload = {};

    this.pushToServer(payload);
    this.notifyChange();
  },

  // Pure in-memory helpers for atomic inbound/purchase workflows (zero intermediate localStorage or server writes)
  prepareProductUpsert(
    state: { products: Product[]; categories: string[]; revivedCategoryNames: string[] },
    productData: Partial<Product> & { name: string },
    priceNote = 'ویرایش و بروزرسانی قیمت خرید کالا'
  ): Product {
    const cleanName = String(productData.name || '').replace(/\s+/g, ' ').trim();
    const cleanCatRaw = normalizeCategoryName(productData.category) || 'عمومی';
    const existingCat = state.categories.find((c) => categoryKey(c) === categoryKey(cleanCatRaw));
    const cleanCat = existingCat || cleanCatRaw;
    if (!existingCat) {
      state.categories = [...state.categories, cleanCat];
    }
    if (!state.revivedCategoryNames.some((c) => categoryKey(c) === categoryKey(cleanCat))) {
      state.revivedCategoryNames = [...state.revivedCategoryNames, cleanCat];
    }

    const nowShamsi = getCurrentJalaliDate();
    if (productData.id) {
      const idx = state.products.findIndex((p) => p.id === productData.id);
      if (idx >= 0) {
        const existing = state.products[idx];
        const hasVars = Boolean(existing.hasVariants && existing.variants && existing.variants.length > 0);
        const oldBuy = Number(existing.buyPrice ?? existing.purchasePrice) || 0;
        const oldSell = Number(existing.sellPrice) || 0;
        const oldWholesale = Number(existing.wholesalePrice) || 0;

        const newBuy =
          productData.buyPrice !== undefined ? Math.max(0, Number(productData.buyPrice) || 0) : oldBuy;
        const newSell =
          productData.sellPrice !== undefined ? Math.max(0, Number(productData.sellPrice) || 0) : oldSell;
        const newWholesale =
          productData.wholesalePrice !== undefined
            ? Math.max(0, Number(productData.wholesalePrice) || 0) || undefined
            : existing.wholesalePrice;

        const newStock = hasVars
          ? (Array.isArray(productData.variants) ? productData.variants : existing.variants || []).reduce(
              (sum, v) => sum + (Number(v.stock) || 0),
              0
            )
          : Math.max(0, Number(productData.stock ?? existing.stock) || 0);

        const prevHistory = Array.isArray(existing.priceHistory) ? [...existing.priceHistory] : [];
        const priceChanged =
          newBuy !== oldBuy || newSell !== oldSell || (newWholesale || 0) !== oldWholesale;
        if (priceChanged && (newBuy > 0 || newSell > 0)) {
          prevHistory.unshift({
            id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            date: nowShamsi,
            buyPrice: newBuy,
            sellPrice: newSell,
            wholesalePrice: newWholesale,
            note: priceNote,
          });
        }

        const otherProducts = state.products.filter((p) => p.id !== existing.id);
        let nextCode = (productData.code !== undefined ? productData.code : existing.code || '').trim();
        if (!nextCode) {
          nextCode = generateNextProductCode(otherProducts, cleanCat, state.categories);
        }
        let nextBarcode = (productData.barcode !== undefined ? productData.barcode : existing.barcode || '').trim();
        if (!nextBarcode) {
          nextBarcode = generateProductBarcode(nextCode, otherProducts);
        }

        const savedProduct: Product = {
          ...existing,
          ...productData,
          code: nextCode,
          barcode: nextBarcode,
          name: cleanName || existing.name,
          category: cleanCat,
          unit: normalizeCategoryName(productData.unit || existing.unit || 'عدد') || 'عدد',
          buyPrice: newBuy,
          purchasePrice: newBuy,
          sellPrice: newSell,
          wholesalePrice: newWholesale,
          stock: newStock,
          minStockAlert: Math.max(0, Number(productData.minStockAlert ?? existing.minStockAlert) || 0),
          priceHistory: prevHistory.slice(0, 30),
          updatedAt: nowShamsi,
        };

        state.products = state.products.map((p, i) => (i === idx ? savedProduct : p));
        return savedProduct;
      }
    }

    const initBuy = Math.max(0, Number(productData.buyPrice) || 0);
    const initSell = Math.max(0, Number(productData.sellPrice) || 0);
    const initWholesale = productData.wholesalePrice ? Math.max(0, Number(productData.wholesalePrice)) : undefined;
    const initStock = Math.max(0, Number(productData.stock) || 0);
    const finalCode =
      (productData.code || '').trim() || generateNextProductCode(state.products, cleanCat, state.categories);
    const finalBarcode =
      (productData.barcode || '').trim() || generateProductBarcode(finalCode, state.products);

    let finalVariants = productData.variants;
    if (productData.hasVariants && Array.isArray(productData.variants) && productData.variants.length > 0) {
      finalVariants = productData.variants.map((v, vIdx) => ({
        ...v,
        code: v.code && v.code.trim() ? v.code.trim() : generateVariantCode(finalCode, vIdx + 1, v.name),
        barcode: v.barcode && v.barcode.trim() ? v.barcode.trim() : generateVariantBarcode(finalCode, vIdx + 1, state.products),
      }));
    }

    const newProduct: Product = {
      id: productData.id || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      code: finalCode,
      barcode: finalBarcode,
      name: cleanName,
      category: cleanCat,
      unit: normalizeCategoryName(productData.unit || 'عدد') || 'عدد',
      buyPrice: initBuy,
      purchasePrice: initBuy,
      sellPrice: initSell,
      wholesalePrice: initWholesale,
      hasVariants: productData.hasVariants,
      variants: finalVariants,
      stock: initStock,
      minStockAlert: Math.max(0, Number(productData.minStockAlert ?? 5) || 0),
      description: productData.description || '',
      priceHistory:
        initBuy > 0 || initSell > 0
          ? [
              {
                id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                date: nowShamsi,
                buyPrice: initBuy,
                sellPrice: initSell,
                wholesalePrice: initWholesale,
                note: 'ثبت اولیه در تعریف سریع کالا',
              },
            ]
          : [],
      updatedAt: nowShamsi,
    };

    state.products = [newProduct, ...state.products];
    return newProduct;
  },

  prepareStockAdjustment(
    state: { products: Product[]; movements: StockMovement[] },
    productId: string,
    type: StockMovementType,
    quantity: number,
    note?: string,
    referenceInvoice?: string,
    variantId?: string,
    variantName?: string
  ): boolean {
    const absQuantity = Math.abs(Number(quantity) || 0);
    if (absQuantity === 0) return false;

    const prodIdx = state.products.findIndex((p) => p.id === productId);
    if (prodIdx < 0) return false;

    const prod = { ...state.products[prodIdx] };
    const isAdding = type === 'purchase' || type === 'return' || (type === 'adjustment' && quantity > 0);
    const hasVars = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
    const today = getCurrentJalaliDate();

    let newStock = Number(prod.stock) || 0;
    let actualDelta = 0;
    let matchedVariantId: string | undefined;
    let matchedVariantName: string | undefined;

    if (hasVars && prod.variants) {
      let targetIdx = variantId ? prod.variants.findIndex((v) => v.id === variantId) : -1;
      if (targetIdx === -1 && !variantId && prod.variants.length === 1) {
        targetIdx = 0;
      }
      if (targetIdx === -1 && variantName && variantName.trim()) {
        const normalized = variantName.trim().toLowerCase();
        targetIdx = prod.variants.findIndex((v) => String(v.name || '').trim().toLowerCase() === normalized);
      }
      if (targetIdx === -1) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('sepehr-toast', {
              detail: { message: `⚠️ تنوع کالای «${prod.name}» مشخص یا یافت نشد و موجودی تغییر نکرد.` },
            })
          );
        }
        return false;
      }
      const targetVariant = prod.variants[targetIdx];
      const oldVStock = Number(targetVariant.stock) || 0;
      const newVStock = isAdding ? oldVStock + absQuantity : Math.max(0, oldVStock - absQuantity);
      actualDelta = newVStock - oldVStock;
      matchedVariantId = targetVariant.id;
      matchedVariantName = targetVariant.name;

      prod.variants = prod.variants.map((v, idx) =>
        idx === targetIdx ? { ...v, stock: newVStock } : v
      );
      newStock = prod.variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
    } else {
      const oldStock = Number(prod.stock) || 0;
      newStock = isAdding ? oldStock + absQuantity : Math.max(0, oldStock - absQuantity);
      actualDelta = newStock - oldStock;
    }

    prod.stock = newStock;
    prod.updatedAt = today;
    state.products = state.products.map((p, idx) => (idx === prodIdx ? prod : p));

    if (actualDelta !== 0) {
      const newMovement: StockMovement = {
        id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: prod.id,
        productName: matchedVariantName ? `${prod.name} (${matchedVariantName})` : prod.name,
        variantId: matchedVariantId,
        variantName: matchedVariantName,
        type,
        quantity: actualDelta,
        remainingStock: newStock,
        date: today,
        note:
          note ||
          `${actualDelta > 0 ? 'ورود به انبار' : 'خروج از انبار'}${
            matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''
          }`,
        invoiceId: referenceInvoice,
      };
      state.movements = [newMovement, ...state.movements];
    }

    return true;
  },

  // Asynchronously sync local changes to centralized server database (strictly serialized queue to prevent revision races)
  async pushToServer(customPayload?: any): Promise<boolean> {
    if (!hasAuthToken()) {
      const ready = await waitForSessionReady();
      if (!ready) {
        return false;
      }
    }
    // Read-only accountant & warehouse roles must never push mutations to the server
    if (isReadOnlyRole(this.getCurrentUser()?.role)) {
      return false;
    }

    const executePush = async (): Promise<boolean> => {
      this._inFlightPushCount++;
      try {
        const tombstones = this.getDeletedTombstones();
        const baseRevision = this._lastServerRevision > 0 ? this._lastServerRevision : undefined;
        const payload = customPayload
          ? { deletedInvoiceIds: tombstones.invoices, tombstones, ...(baseRevision ? { baseRevision } : {}), ...customPayload }
          : {
              products: this.getProducts(),
              customers: this.getCustomers(),
              invoices: this.getInvoices(),
              purchaseInvoices: this.getPurchaseInvoices(),
              inboundReceipts: this.getInboundReceipts(),
              movements: this.getMovements(),
              settings: this.getSettings(),
              users: this.getUsers(),
              exitSlipLogs: this.getExitSlipLogs(),
              activityLogs: this.getActivityLogs(),
              directTransfers: this.getDirectTransfers(),
              savedVehicles: this.getSavedVehicles(),
              customerTransactions: this.getCustomerTransactions(),
              categories: this.getCategories(),
              deletedInvoiceIds: tombstones.invoices,
              tombstones,
              ...(baseRevision ? { baseRevision } : {}),
            };
        const res = await apiFetch('/api/db', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
          body: JSON.stringify(payload),
        });
        const json = await res.json().catch(() => null);
        if (res.ok && json && json.success) {
          if (json.mergedConcurrentWrite) {
            this._lastServerChecksum = '';
            setTimeout(() => {
              this.syncFromServer(true);
            }, 0);
          } else {
            if (typeof json.revision === 'number') this._lastServerRevision = json.revision;
            if (json.checksum) this._lastServerChecksum = json.checksum;
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('sepehr-server-sync-success'));
          }
          return true;
        }
        if (typeof window !== 'undefined' && (res.status === 400 || res.status === 403) && json?.message) {
          window.dispatchEvent(
            new CustomEvent('sepehr-server-sync-error', {
              detail: { status: res.status, message: String(json.message) },
            })
          );
        }
        return false;
      } catch {
        // Local copy is safe in localStorage when offline or server unreachable
        return false;
      } finally {
        this._inFlightPushCount = Math.max(0, this._inFlightPushCount - 1);
      }
    };

    const queued = this._pushChain.then(executePush, executePush);
    this._pushChain = queued.catch(() => false);
    return queued;
  },

  // Fetch updated records from server and sync into local storage with Zero-Loss Protection & Cache Busting
  async syncFromServer(force: boolean = false, isRestore: boolean = false): Promise<boolean> {
    const requestEpoch = this._sessionEpoch;
    if (!hasAuthToken()) {
      const ready = await waitForSessionReady();
      if (!ready || requestEpoch !== this._sessionEpoch) {
        return false;
      }
    }
    // Skip background sync while a local write is actively in flight (unless forced or restoring)
    if (!force && !isRestore && this._inFlightPushCount > 0) {
      return false;
    }
    try {
      const canUseDeltaCheck =
        !force &&
        !isRestore &&
        this._lastServerRevision > 0 &&
        Boolean(this._lastServerChecksum);
      const syncParams = new URLSearchParams({ _t: String(Date.now()) });
      if (canUseDeltaCheck) {
        syncParams.set('knownRev', String(this._lastServerRevision));
        syncParams.set('knownChecksum', this._lastServerChecksum);
      }
      const res = await apiFetch(`/api/db?${syncParams.toString()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
          'Pragma': 'no-cache',
        },
      });
      if (!res.ok || requestEpoch !== this._sessionEpoch) return false;
      const json = await res.json();
      if (requestEpoch !== this._sessionEpoch) return false;
      if (json && json.success && json.unchanged) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('sepehr-server-sync-success'));
        }
        return false;
      }
      if (json && json.success && json.data) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('sepehr-server-sync-success'));
        }
        const d = json.data;
        const serverRevision = typeof d.revision === 'number' ? d.revision : 0;
        const serverChecksum = d.checksum || '';

        // If server data hasn't changed since last sync or local push, skip overwrite (unless forced on restore)
        if (
          !force &&
          !isRestore &&
          this._lastServerRevision > 0 &&
          serverRevision > 0 &&
          serverRevision === this._lastServerRevision &&
          serverChecksum === this._lastServerChecksum
        ) {
          return false;
        }

        // Protect local settings if recently saved (e.g. within last 10 seconds), unless forced or restoring
        const isRecentSave = !force && !isRestore && Date.now() - this._lastLocalSettingsSaveTime < 10000;
        const isRecentExitSlipSave = !force && !isRestore && (this._inFlightPushCount > 0 || Date.now() - this._lastLocalExitSlipSaveTime < 10000);

        let hasAnyUpdate = false;

        // 1. Synchronize server-wide tombstones across all entities
        // On restore (isRestore = true), replace local tombstones with server tombstones and strip any active IDs in restored data
        const localTombstones: AppTombstones = isRestore
          ? {
              invoices: [],
              products: [],
              customers: [],
              purchaseInvoices: [],
              inboundReceipts: [],
              directTransfers: [],
              savedVehicles: [],
              customerTransactions: [],
              users: [],
              categories: [],
            }
          : this.getDeletedTombstones();
        let tombstonesUpdated = isRestore;

        const activeIdsInServer = {
          invoices: new Set(Array.isArray(d.invoices) ? d.invoices.map((x: any) => x?.id).filter(Boolean) : []),
          products: new Set(Array.isArray(d.products) ? d.products.map((x: any) => x?.id).filter(Boolean) : []),
          customers: new Set(Array.isArray(d.customers) ? d.customers.map((x: any) => x?.id).filter(Boolean) : []),
          purchaseInvoices: new Set(Array.isArray(d.purchaseInvoices) ? d.purchaseInvoices.map((x: any) => x?.id).filter(Boolean) : []),
          inboundReceipts: new Set(Array.isArray(d.inboundReceipts) ? d.inboundReceipts.map((x: any) => x?.id).filter(Boolean) : []),
          directTransfers: new Set(Array.isArray(d.directTransfers) ? d.directTransfers.map((x: any) => x?.id).filter(Boolean) : []),
          savedVehicles: new Set(Array.isArray(d.savedVehicles) ? d.savedVehicles.map((x: any) => x?.id).filter(Boolean) : []),
          customerTransactions: new Set(Array.isArray(d.customerTransactions) ? d.customerTransactions.map((x: any) => x?.id).filter(Boolean) : []),
          users: new Set(Array.isArray(d.users) ? d.users.map((x: any) => x?.id).filter(Boolean) : []),
          categories: new Set(Array.isArray(d.categories) ? d.categories.map((c: string) => String(c).trim().toLowerCase()) : []),
        };

        const mergeList = (key: keyof AppTombstones, serverList: any) => {
          const activeSet = activeIdsInServer[key];
          const set = new Set(
            (localTombstones[key] || []).filter((id) =>
              key === 'categories' ? !activeSet.has(id.trim().toLowerCase()) : !activeSet.has(id.trim())
            )
          );
          if (Array.isArray(serverList)) {
            serverList.forEach((id: string) => {
              if (typeof id === 'string' && id.trim()) {
                const cleanId = id.trim();
                const isAlive = key === 'categories' ? activeSet.has(cleanId.toLowerCase()) : activeSet.has(cleanId);
                if (!isAlive && !set.has(cleanId)) {
                  set.add(cleanId);
                  tombstonesUpdated = true;
                }
              }
            });
          }
          const finalArr = Array.from(set).slice(-2000);
          if (finalArr.length !== (localTombstones[key] || []).length) {
            tombstonesUpdated = true;
          }
          localTombstones[key] = finalArr;
        };

        if (d.tombstones && typeof d.tombstones === 'object') {
          mergeList('invoices', d.tombstones.invoices);
          mergeList('products', d.tombstones.products);
          mergeList('customers', d.tombstones.customers);
          mergeList('purchaseInvoices', d.tombstones.purchaseInvoices);
          mergeList('inboundReceipts', d.tombstones.inboundReceipts);
          mergeList('directTransfers', d.tombstones.directTransfers);
          mergeList('savedVehicles', d.tombstones.savedVehicles);
          mergeList('customerTransactions', d.tombstones.customerTransactions);
          mergeList('users', d.tombstones.users);
          mergeList('categories', d.tombstones.categories);
        } else {
          // Still purify against active server entities
          (Object.keys(activeIdsInServer) as Array<keyof AppTombstones>).forEach((k) => mergeList(k, []));
        }

        if (Array.isArray(d.deletedInvoiceIds)) {
          mergeList('invoices', d.deletedInvoiceIds);
        }

        if (tombstonesUpdated) {
          safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(localTombstones));
          safeLocalStorageSet(STORAGE_KEYS.DELETED_INVOICES, JSON.stringify(localTombstones.invoices));
        }

        const invDelSet = new Set(localTombstones.invoices);
        const prodDelSet = new Set(localTombstones.products);
        const custDelSet = new Set(localTombstones.customers);
        const purchDelSet = new Set(localTombstones.purchaseInvoices);
        const inbDelSet = new Set(localTombstones.inboundReceipts);
        const transDelSet = new Set(localTombstones.directTransfers);
        const vehDelSet = new Set(localTombstones.savedVehicles);
        const txnDelSet = new Set(localTombstones.customerTransactions || []);
        const usrDelSet = new Set(localTombstones.users);
        const catDelSet = new Set(localTombstones.categories.map((c) => c.toLowerCase()));

        // 2. Authoritative Data Synchronization with Tombstone Filtering
        if (Array.isArray(d.products)) {
          const cleanProducts = d.products.filter((p: Product) => !prodDelSet.has(p.id));
          safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(cleanProducts));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.customers)) {
          const cleanCustomers = d.customers.filter((c: Customer) => !custDelSet.has(c.id));
          safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(cleanCustomers));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.invoices)) {
          const finalInvoices = d.invoices.filter((inv: Invoice) => !invDelSet.has(inv.id));
          safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(finalInvoices));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.purchaseInvoices)) {
          const cleanPurchases = d.purchaseInvoices.filter((p: PurchaseInvoice) => !purchDelSet.has(p.id));
          safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(cleanPurchases));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.inboundReceipts)) {
          const cleanInbound = d.inboundReceipts.filter((r: InboundReceipt) => !inbDelSet.has(r.id));
          safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(cleanInbound));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.movements)) {
          safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(d.movements));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.users)) {
          const cleanUsers = d.users.filter((u: AppUser) => !usrDelSet.has(u.id));
          safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(cleanUsers));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.userMessages)) {
          safeLocalStorageSet(STORAGE_KEYS.USER_MESSAGES, JSON.stringify(d.userMessages));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.messageRecipients)) {
          safeLocalStorageSet(STORAGE_KEYS.MESSAGE_RECIPIENTS, JSON.stringify(d.messageRecipients));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.directTransfers)) {
          const cleanTransfers = d.directTransfers.filter((t: DirectTransfer) => !transDelSet.has(t.id));
          safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify(cleanTransfers));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.savedVehicles)) {
          const cleanVehicles = d.savedVehicles.filter((v: any) => !vehDelSet.has(v.id));
          safeLocalStorageSet(STORAGE_KEYS.SAVED_VEHICLES, JSON.stringify(cleanVehicles));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.customerTransactions)) {
          const cleanTransactions = d.customerTransactions.filter((t: CustomerTransaction) => !txnDelSet.has(t.id));
          safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify(cleanTransactions));
          hasAnyUpdate = true;
        }

        if (d.settings && typeof d.settings === 'object') {
          const currentLocal = this.getSettings();
          const localUpdated = currentLocal.updatedAt ? new Date(currentLocal.updatedAt).getTime() : 0;
          const remoteUpdated = d.settings.updatedAt ? new Date(d.settings.updatedAt).getTime() : 0;

          const logged = this.getLoggedInUser();
          const canPushGlobalSettings = Boolean(
            logged && (logged.role === 'admin' || logged.permissions?.canAccessAdmin)
          );

          // Never revert genuinely newer local modifications back to older server defaults,
          // AND never let redacted/empty local secrets overwrite non-empty server secrets!
          if (!isRestore && (isRecentSave || (localUpdated > remoteUpdated && localUpdated > 0))) {
            const preservedSettings: StoreSettings = {
              ...initialSettings,
              ...d.settings,
              ...currentLocal,
              telegramBotToken: currentLocal.telegramBotToken?.trim()
                ? currentLocal.telegramBotToken
                : (d.settings.telegramBotToken || ''),
              aiApiKey: currentLocal.aiApiKey?.trim()
                ? currentLocal.aiApiKey
                : (d.settings.aiApiKey || ''),
              aiProfiles:
                canPushGlobalSettings && Array.isArray(currentLocal.aiProfiles)
                  ? currentLocal.aiProfiles
                  : Array.isArray(currentLocal.aiProfiles) && currentLocal.aiProfiles.length > 0
                  ? currentLocal.aiProfiles
                  : (Array.isArray(d.settings.aiProfiles) ? d.settings.aiProfiles : []),
              telegramBotTokenConfigured:
                d.settings.telegramBotTokenConfigured ??
                Boolean(currentLocal.telegramBotToken?.trim() || d.settings.telegramBotToken?.trim()),
              aiApiKeyConfigured:
                d.settings.aiApiKeyConfigured ??
                Boolean(currentLocal.aiApiKey?.trim() || d.settings.aiApiKey?.trim()),
            };
            if (Array.isArray(currentLocal.warehouses) && currentLocal.warehouses.length > 0) {
              preservedSettings.warehouses = currentLocal.warehouses;
            }
            safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(preservedSettings));
            if (!isRecentSave && canPushGlobalSettings) {
              this.pushToServer({ settings: preservedSettings });
            }
          } else {
            const mergedSettings: StoreSettings = {
              ...initialSettings,
              ...currentLocal,
              ...d.settings,
            };
            if (Array.isArray(d.settings.warehouses) && d.settings.warehouses.length > 0) {
              mergedSettings.warehouses = d.settings.warehouses;
            } else if (Array.isArray(currentLocal.warehouses) && currentLocal.warehouses.length > 0) {
              mergedSettings.warehouses = currentLocal.warehouses;
            }
            safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(mergedSettings));
            hasAnyUpdate = true;
          }
        }

        if (d.exitSlipLogs && typeof d.exitSlipLogs === 'object' && !Array.isArray(d.exitSlipLogs)) {
          const remoteLogs = (d.exitSlipLogs || {}) as Record<string, ExitSlipData>;
          const currentLocalLogs: Record<string, ExitSlipData> = isRecentExitSlipSave ? this.getExitSlipLogs() : {};
          const cleaned: Record<string, ExitSlipData> = {};
          // Only keep exit slips that belong to non-deleted invoices
          for (const [invId, slip] of Object.entries(remoteLogs)) {
            if (!invDelSet.has(invId)) {
              cleaned[invId] = slip;
            }
          }
          // Preserve any recently-issued local exit slip logs during concurrent sync
          if (isRecentExitSlipSave) {
            for (const [invId, localSlip] of Object.entries(currentLocalLogs)) {
              if (!invDelSet.has(invId) && !cleaned[invId]) {
                cleaned[invId] = localSlip;
              }
            }
          }
          safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(cleaned));
          hasAnyUpdate = true;
        }

        if (Array.isArray(d.activityLogs)) {
          const active = this.getLoggedInUser();
          const canViewServerLogs = active && (active.role === 'admin' || active.permissions?.canAccessAdmin || active.permissions?.canManageUsers);
          if (canViewServerLogs) {
            const cleaned = mergeActivityLogsClient([], d.activityLogs);
            safeLocalStorageSet(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(cleaned));
            hasAnyUpdate = true;
          }
        }

        if (Array.isArray(d.categories)) {
          const cleanCats = d.categories.filter((c: string) => !catDelSet.has(String(c).trim().toLowerCase()));
          safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(cleanCats));
          hasAnyUpdate = true;
        }

        this._lastServerRevision = serverRevision;
        this._lastServerChecksum = serverChecksum;
        if (hasAnyUpdate) {
          this.notifyChange();
        }
        return hasAnyUpdate;
      }
      return false;
    } catch {
      return false;
    }
  },

  // -------------------------------------------------------------
  // SERVER AUTOMATED & MANUAL BACKUP METHODS
  // -------------------------------------------------------------
  async getServerBackups(): Promise<{
    success: boolean;
    total: number;
    autoBackupIntervalHours: number;
    backups: ServerBackupInfo[];
  }> {
    try {
      const res = await apiFetch('/api/backups', { cache: 'no-store' });
      if (!res.ok) return { success: false, total: 0, autoBackupIntervalHours: 4, backups: [] };
      return await res.json();
    } catch {
      return { success: false, total: 0, autoBackupIntervalHours: 4, backups: [] };
    }
  },

  async inspectServerBackup(filename: string): Promise<{
    success: boolean;
    filename?: string;
    label?: string;
    trigger?: string;
    createdAt?: string;
    sizeBytes?: number;
    checksum?: string;
    checksumValid?: boolean;
    stats?: ServerBackupInfo['stats'];
    storeName?: string;
    message?: string;
  }> {
    try {
      const res = await apiFetch(`/api/backups/inspect/${encodeURIComponent(filename)}`, { cache: 'no-store' });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در بررسی مشخصات نسخه پشتیبان' };
    }
  },

  async pruneServerBackups(keepAutoCount = 5): Promise<{
    success: boolean;
    deletedCount?: number;
    message?: string;
    backups?: ServerBackupInfo[];
  }> {
    try {
      const res = await apiFetch('/api/backups/prune', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keepAutoCount }),
      });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در پاکسازی نسخه‌های قدیمی' };
    }
  },

  async createServerBackup(label?: string): Promise<{ success: boolean; message?: string; filename?: string; backups?: ServerBackupInfo[] }> {
    try {
      // First push latest client state so the server backup has 100% up-to-date data
      try {
        await this.pushToServer();
      } catch {}

      const res = await apiFetch('/api/backups/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label }),
      });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در برقراری ارتباط با سرور' };
    }
  },

  async restoreServerBackup(
    filename: string,
    modules?: string[]
  ): Promise<{ success: boolean; message?: string; warnings?: string[]; reauthRequired?: boolean; backups?: ServerBackupInfo[] }> {
    try {
      const res = await apiFetch('/api/backups/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename, modules }),
      });
      const data = await res.json().catch(() => ({ success: false, message: 'پاسخ نامعتبر از سرور دریافت شد.' }));
      if (data.success && !data.reauthRequired) {
        await this.syncFromServer(true, true);
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در بازیابی نسخه پشتیبان' };
    }
  },

  async deleteServerBackup(filename: string): Promise<{ success: boolean; message?: string; backups?: ServerBackupInfo[] }> {
    try {
      const res = await apiFetch(`/api/backups/${encodeURIComponent(filename)}`, {
        method: 'DELETE',
      });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در حذف نسخه پشتیبان' };
    }
  },

  async uploadServerBackup(
    fileContent: string,
    restoreNow: boolean,
    label?: string,
    modules?: string[]
  ): Promise<{ success: boolean; message?: string; warnings?: string[]; reauthRequired?: boolean; backups?: ServerBackupInfo[] }> {
    try {
      const res = await apiFetch('/api/backups/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backupContent: fileContent, restoreNow, label, modules }),
      });
      const data = await res.json().catch(() => ({ success: false, message: 'پاسخ نامعتبر از سرور دریافت شد.' }));
      if (data.success && restoreNow && !data.reauthRequired) {
        await this.syncFromServer(true, true);
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در بارگذاری فایل پشتیبان' };
    }
  },

  async downloadServerJsonBackup(): Promise<{ success: boolean; message?: string; filename?: string }> {
    try {
      const res = await apiFetch('/api/backup', {
        method: 'GET',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => null);
        return {
          success: false,
          message: errorData?.message || 'خطا در دریافت فایل پشتیبان کامل JSON از سرور.',
        };
      }

      let filename = `mana_backup_${new Date().toISOString().slice(0, 10)}.json`;
      const disposition = res.headers.get('content-disposition');
      if (disposition && disposition.includes('filename=')) {
        const match = disposition.match(/filename="?([^"]+)"?/);
        if (match?.[1]) filename = match[1];
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => window.URL.revokeObjectURL(url), 1000);
      return {
        success: true,
        filename,
        message: `فایل پشتیبان کامل JSON (${filename}) با اطلاعات کامل کاربران با موفقیت دانلود شد.`,
      };
    } catch (e: any) {
      return {
        success: false,
        message: e?.message || 'خطا در ارتباط با سرور برای دانلود فایل پشتیبان JSON.',
      };
    }
  },

  async sendDatabaseBackupToTelegram(optionsOrFilename?: string | {
    filename?: string;
    botToken?: string;
    chatId?: string;
  }): Promise<{
    success: boolean;
    message?: string;
    error?: string;
    sqlSent?: boolean;
    jsonSent?: boolean;
    sqlError?: string;
    jsonError?: string;
  }> {
    try {
      const isSpecificArchive =
        typeof optionsOrFilename === 'string'
          ? Boolean(optionsOrFilename.trim())
          : Boolean(optionsOrFilename?.filename?.trim());

      // For live backups, sync client changes to server first so Telegram receives the newest authoritative DB state
      if (!isSpecificArchive) {
        try {
          await this.pushToServer();
        } catch (pushErr) {
          console.warn('[Sync Before Telegram Backup]:', pushErr);
        }
      }

      const payload: Record<string, any> = {};
      if (typeof optionsOrFilename === 'string') {
        if (optionsOrFilename.trim()) payload.filename = optionsOrFilename.trim();
      } else if (optionsOrFilename && typeof optionsOrFilename === 'object') {
        if (optionsOrFilename.filename?.trim()) payload.filename = optionsOrFilename.filename.trim();
        if (optionsOrFilename.botToken?.trim()) payload.botToken = optionsOrFilename.botToken.trim();
        if (optionsOrFilename.chatId?.trim()) payload.chatId = optionsOrFilename.chatId.trim();
      }

      const res = await apiFetch('/api/telegram/send-backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          success: false,
          error: data?.error || data?.message || `خطا در ارسال فایل پشتیبان به تلگرام (کد ${res.status}).`,
        };
      }
      return data || { success: false, error: 'پاسخ خالی از سرور دریافت شد.' };
    } catch (e: any) {
      return {
        success: false,
        error: 'خطا در ارتباط با سرور: ' + (e?.message || ''),
      };
    }
  },

  // -------------------------------------------------------------
  // POSTGRESQL & DATABASE STATUS / TEST APIS
  // -------------------------------------------------------------
  async getDatabaseStatus(): Promise<any> {
    try {
      const res = await apiFetch('/api/database/status');
      if (!res.ok) return { success: false, message: 'عدم پاسخگویی سرور' };
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در برقراری ارتباط با سرور' };
    }
  },

  async testDatabaseConnection(): Promise<any> {
    try {
      const res = await apiFetch('/api/database/test', { method: 'POST' });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در تست اتصال دیتابیس' };
    }
  },

  async forceSyncToPostgres(): Promise<{ success: boolean; message: string }> {
    try {
      const res = await apiFetch('/api/database/force-sync', { method: 'POST' });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در اجرای همگام‌سازی با PostgreSQL' };
    }
  },

  async downloadPostgresSqlDump(): Promise<{ success: boolean; message?: string }> {
    try {
      // Use the dedicated non-blocking dump endpoint with fallback to export-sql
      let res = await apiFetch('/api/database/dump-sql', {
        method: 'GET',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) {
        res = await apiFetch('/api/database/export-sql', {
          method: 'GET',
          headers: { 'Cache-Control': 'no-cache' },
        });
      }
      if (!res.ok) {
        const errorData = await res.json().catch(() => null);
        throw new Error(errorData?.message || 'خطا در دریافت فایل خروجی پشتیبان SQL از سرور');
      }

      // Extract filename from header or fallback
      let filename = `mana_db_${new Date().toISOString().slice(0, 10)}.sql`;
      const disposition = res.headers.get('content-disposition');
      if (disposition && disposition.includes('filename=')) {
        const match = disposition.match(/filename="?([^"]+)"?/);
        if (match?.[1]) filename = match[1];
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => window.URL.revokeObjectURL(url), 1500);
      document.body.removeChild(a);
      return { success: true, message: 'فایل پشتیبان کامل SQL دیتابیس با موفقیت دانلود شد.' };
    } catch (e: any) {
      console.error('[StorageService] downloadPostgresSqlDump error:', e);
      return { success: false, message: e.message || 'خطا در دانلود فایل دیتابیس' };
    }
  },

  async importPostgresSqlFile(sqlContent: string): Promise<{ success: boolean; message: string }> {
    try {
      if (!sqlContent || typeof sqlContent !== 'string' || sqlContent.trim().length === 0) {
        return { success: false, message: 'فایل اسکریپت SQL خالی است.' };
      }

      // Safety guard against accidental drop database commands
      if (/DROP\s+DATABASE/i.test(sqlContent)) {
        return { success: false, message: 'عملیات نامعتبر: فایل حاوی دستور حذف کل دیتابیس (DROP DATABASE) است و به دلایل امنیتی مسدود گردید.' };
      }

      const res = await apiFetch('/api/database/import-sql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/sql',
          'x-confirm-sql-import': 'true',
        },
        body: sqlContent,
      });
      const data = await res.json();
      if (data.success) {
        // Sync local client storage with authoritative server state (forced)
        await this.syncFromServer(true);
      }
      return data;
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در بارگذاری و اجرای اسکریپت SQL' };
    }
  },

  async createPostgresSnapshot(label?: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await apiFetch('/api/database/snapshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: label || 'نسخه پشتیبان دستی دیتابیس PostgreSQL' }),
      });
      return await res.json();
    } catch (e: any) {
      return { success: false, message: e.message || 'خطا در ثبت اسنپ‌شات در دیتابیس' };
    }
  },

  getProducts(): Product[] {
    const data = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
    const tombstones = this.getDeletedTombstones();
    const prodDelSet = new Set(tombstones.products || []);

    let list: Product[] = [];
    if (!data) {
      list = initialProducts.filter((p) => !prodDelSet.has(p.id));
    } else {
      try {
        const parsed: Product[] = JSON.parse(data);
        list = Array.isArray(parsed) ? parsed.filter((p) => !prodDelSet.has(p.id)) : [];
      } catch {
        list = initialProducts.filter((p) => !prodDelSet.has(p.id));
      }
    }

    // تضمین خودکار کد و بارکد کالاها و تنوع‌ها توسط سیستم
    const { products: ensuredProducts, changed } = ensureProductCodesAndBarcodes(list);
    if (changed || !data) {
      safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(ensuredProducts));
    }
    return ensuredProducts;
  },

  saveProducts(products: Product[]) {
    const tombstones = this.getDeletedTombstones();
    const prodDelSet = new Set(tombstones.products || []);
    const clean = products.filter((p) => !prodDelSet.has(p.id));

    // پیش از ذخیره‌سازی، اطمینان از تکمیل بودن کد و بارکد تمام اقلام توسط سیستم
    const { products: ensuredProducts } = ensureProductCodesAndBarcodes(clean);
    safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(ensuredProducts));
    this.queuePushToServer({ products: ensuredProducts });
  },

  deleteProduct(productId: string) {
    const cleanId = String(productId).trim();
    this.recordTombstone('products', cleanId);

    const remaining = this.getProducts().filter((p) => p.id !== cleanId);
    safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(remaining));
    this.queuePushToServer({ products: remaining });
    this.notifyChange();
  },

  // -------------------------------------------------------------
  // CATEGORIES MANAGEMENT (دسته‌بندی‌های محصولات)
  // -------------------------------------------------------------
  getCategories(): string[] {
    const defaultCategories = [
      'عمومی',
      'قطعات',
      'لوازم جانبی',
      'مواد اولیه',
      'ابزارآلات',
      'ملزومات اداری',
      'ذخیره‌سازی',
      'کابل و رابط',
    ];
    const defaultKey = categoryKey('عمومی');

    const dedupeNormalized = (list: string[], delSet: Set<string>): string[] => {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const rawItem of list) {
        const clean = normalizeCategoryName(rawItem);
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (key !== defaultKey && delSet.has(key)) continue;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(key === defaultKey ? 'عمومی' : clean);
      }
      if (!seen.has(defaultKey)) {
        out.unshift('عمومی');
      }
      return out;
    };

    try {
      const tombstones = this.getDeletedTombstones();
      const catDelSet = new Set<string>(
        (tombstones.categories || [])
          .map((c: string) => categoryKey(c))
          .filter((k: string) => Boolean(k) && k !== defaultKey)
      );

      const products = this.getProducts();
      const productCategories: string[] = products
        .map((p) => normalizeCategoryName(p.category))
        .filter((c): c is string => Boolean(c) && !catDelSet.has(c.toLowerCase()));
      const raw = localStorage.getItem(STORAGE_KEYS.CATEGORIES);

      if (!raw) {
        const merged = dedupeNormalized([...defaultCategories, ...productCategories], catDelSet);
        safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(merged));
        return merged;
      }

      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const merged = dedupeNormalized(
          [...parsed.map((c) => String(c || '')), ...productCategories],
          catDelSet
        );
        const changed =
          merged.length !== parsed.length ||
          merged.some((item, idx) => item !== parsed[idx]);
        if (changed) {
          safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(merged));
        }
        return merged;
      }
      return dedupeNormalized([...defaultCategories, ...productCategories], catDelSet);
    } catch {
      return defaultCategories;
    }
  },

  unrecordCategoryTombstone(categoryNames: string | string[]) {
    try {
      const names = (Array.isArray(categoryNames) ? categoryNames : [categoryNames])
        .map((c) => normalizeCategoryName(c))
        .filter(Boolean);
      if (names.length === 0) return;

      const keySet = new Set(names.map((n) => n.toLowerCase()));
      const current = this.getDeletedTombstones();
      const before = current.categories || [];
      const after = before.filter((c) => !keySet.has(categoryKey(c)));
      if (after.length !== before.length) {
        current.categories = after;
        safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(current));
      }
      this.queuePushToServer({ reviveCategories: names, tombstones: current });
    } catch (e) {
      console.error('Failed to unrecord category tombstone:', e);
    }
  },

  saveCategories(categories: string[], revivedNames?: string[]) {
    const normalizedRevived = (revivedNames || []).map((n) => normalizeCategoryName(n)).filter(Boolean);
    if (normalizedRevived.length > 0) {
      this.unrecordCategoryTombstone(normalizedRevived);
    }
    const defaultKey = categoryKey('عمومی');
    const tombstones = this.getDeletedTombstones();
    const catDelSet = new Set(
      (tombstones.categories || [])
        .map((c) => categoryKey(c))
        .filter((k) => Boolean(k) && k !== defaultKey)
    );
    const seenLower = new Set<string>();
    const clean: string[] = [];
    for (const rawCat of categories) {
      const trimmed = normalizeCategoryName(rawCat);
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      if (lower !== defaultKey && catDelSet.has(lower)) continue;
      if (seenLower.has(lower)) continue;
      seenLower.add(lower);
      clean.push(lower === defaultKey ? 'عمومی' : trimmed);
    }
    if (!seenLower.has(defaultKey)) {
      clean.unshift('عمومی');
    }
    safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(clean));
    this.queuePushToServer({
      categories: clean,
      ...(normalizedRevived.length > 0 ? { reviveCategories: normalizedRevived } : {}),
    });
    this.notifyChange();
  },

  reorderCategories(newOrderedCategories: string[]): void {
    this.saveCategories(newOrderedCategories);
  },

  batchAssignCategory(productIds: string[], targetCategory: string): number {
    const cleanCategory = normalizeCategoryName(targetCategory) || 'عمومی';
    const targetKey = cleanCategory.toLowerCase();
    this.unrecordCategoryTombstone(cleanCategory);
    const currentCats = this.getCategories();
    const canonicalCategory =
      currentCats.find((c) => categoryKey(c) === targetKey) || cleanCategory;
    if (!currentCats.some((c) => categoryKey(c) === targetKey)) {
      this.saveCategories([...currentCats, canonicalCategory], [canonicalCategory]);
    }

    const products = this.getProducts();
    const idSet = new Set(productIds);
    let updatedCount = 0;
    const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const updatedProducts = products.map((p) => {
      if (idSet.has(p.id) && categoryKey(p.category || 'عمومی') !== targetKey) {
        updatedCount++;
        return { ...p, category: canonicalCategory, updatedAt: nowShamsi };
      }
      return p;
    });

    if (updatedCount > 0) {
      this.saveProducts(updatedProducts);
      this.logActivity({
        category: 'warehouse',
        actionType: 'edit_product',
        actionTitle: 'تغییر گروهی دسته‌بندی کالاها',
        details: `انتقال ${updatedCount} قلم کالا به دسته‌بندی «${canonicalCategory}»`,
        severity: 'info',
        entityType: 'category',
        entityId: canonicalCategory,
        entityLabel: canonicalCategory,
        metadata: { targetCategory: canonicalCategory, updatedCount },
      });
      this.notifyChange();
    }
    return updatedCount;
  },

  batchUpdateProductsAttributes(
    productIds: string[],
    updates: { category?: string; unit?: string; minStockAlert?: number }
  ): number {
    const idSet = new Set(productIds);
    if (idSet.size === 0) return 0;

    let canonicalCat: string | undefined;
    if (updates.category !== undefined) {
      const cleanCat = normalizeCategoryName(updates.category) || 'عمومی';
      this.unrecordCategoryTombstone(cleanCat);
      const currentCats = this.getCategories();
      canonicalCat = currentCats.find((c) => categoryKey(c) === cleanCat.toLowerCase()) || cleanCat;
      if (!currentCats.some((c) => categoryKey(c) === cleanCat.toLowerCase())) {
        this.saveCategories([...currentCats, canonicalCat], [canonicalCat]);
      }
    }

    const products = this.getProducts();
    let updatedCount = 0;
    const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const cleanUnit = updates.unit !== undefined ? normalizeCategoryName(updates.unit) : undefined;
    const cleanMinStock =
      updates.minStockAlert !== undefined && !isNaN(updates.minStockAlert)
        ? Math.max(0, Number(updates.minStockAlert))
        : undefined;

    const updatedProducts = products.map((p) => {
      if (!idSet.has(p.id)) return p;
      updatedCount++;
      return {
        ...p,
        ...(canonicalCat !== undefined ? { category: canonicalCat } : {}),
        ...(cleanUnit ? { unit: cleanUnit } : {}),
        ...(cleanMinStock !== undefined ? { minStockAlert: cleanMinStock } : {}),
        updatedAt: nowShamsi,
      };
    });

    if (updatedCount > 0) {
      this.saveProducts(updatedProducts);
      const changedParts: string[] = [];
      if (canonicalCat !== undefined) changedParts.push(`دسته: ${canonicalCat}`);
      if (cleanUnit) changedParts.push(`واحد: ${cleanUnit}`);
      if (cleanMinStock !== undefined) changedParts.push(`حد هشدار: ${cleanMinStock}`);
      this.logActivity({
        category: 'warehouse',
        actionType: 'edit_product',
        actionTitle: 'ویرایش گروهی مشخصات کالاها',
        details: `بروزرسانی ${updatedCount} قلم کالا (${changedParts.join(' • ')})`,
        severity: 'info',
        entityType: 'product',
        entityId: 'batch_update',
        entityLabel: `${updatedCount} کالا`,
        metadata: {
          updatedCount,
          category: canonicalCat ?? null,
          unit: cleanUnit ?? null,
          minStockAlert: cleanMinStock ?? null,
        },
      });
      this.notifyChange();
    }
    return updatedCount;
  },

  quickSaveProduct(productData: Partial<Product> & { name: string }): Product {
    const cleanName = productData.name.replace(/\s+/g, ' ').trim();
    const cleanCatRaw = normalizeCategoryName(productData.category) || 'عمومی';
    this.unrecordCategoryTombstone(cleanCatRaw);
    const currentCats = this.getCategories();
    const cleanCat =
      currentCats.find((c) => categoryKey(c) === cleanCatRaw.toLowerCase()) || cleanCatRaw;
    if (!currentCats.some((c) => categoryKey(c) === cleanCatRaw.toLowerCase())) {
      this.saveCategories([...currentCats, cleanCat], [cleanCat]);
    }

    const products = this.getProducts();
    const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    let savedProduct: Product;
    if (productData.id) {
      const idx = products.findIndex((p) => p.id === productData.id);
      if (idx !== -1) {
        const existing = products[idx];
        const hasVars = Boolean(existing.hasVariants && existing.variants && existing.variants.length > 0);
        const oldBuy = Number(existing.buyPrice ?? existing.purchasePrice) || 0;
        const oldSell = Number(existing.sellPrice) || 0;
        const oldWholesale = Number(existing.wholesalePrice) || 0;

        const newBuy =
          productData.buyPrice !== undefined ? Math.max(0, Number(productData.buyPrice) || 0) : oldBuy;
        const newSell =
          productData.sellPrice !== undefined ? Math.max(0, Number(productData.sellPrice) || 0) : oldSell;
        const newWholesale =
          productData.wholesalePrice !== undefined
            ? Math.max(0, Number(productData.wholesalePrice) || 0) || undefined
            : existing.wholesalePrice;

        // Protect variant stock integrity: variant-based products derive stock from their variants
        const newStock = hasVars
          ? (existing.variants || []).reduce((sum, v) => sum + (Number(v.stock) || 0), 0)
          : Math.max(0, Number(productData.stock ?? existing.stock) || 0);

        const prevHistory = Array.isArray(existing.priceHistory) ? [...existing.priceHistory] : [];
        const priceChanged =
          newBuy !== oldBuy || newSell !== oldSell || (newWholesale || 0) !== oldWholesale;
        if (priceChanged && (newBuy > 0 || newSell > 0)) {
          prevHistory.unshift({
            id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            date: nowShamsi,
            buyPrice: newBuy,
            sellPrice: newSell,
            wholesalePrice: newWholesale,
            note: 'ویرایش سریع در مرکز مدیریت کالا و دسته‌بندی',
          });
        }

        savedProduct = {
          ...existing,
          ...productData,
          code: (productData.code !== undefined ? productData.code : existing.code || '').trim(),
          name: cleanName,
          category: cleanCat,
          unit: normalizeCategoryName(productData.unit || existing.unit || 'عدد') || 'عدد',
          buyPrice: newBuy,
          purchasePrice: newBuy,
          sellPrice: newSell,
          wholesalePrice: newWholesale,
          stock: newStock,
          minStockAlert: Math.max(0, Number(productData.minStockAlert ?? existing.minStockAlert) || 0),
          priceHistory: prevHistory.slice(0, 30),
          updatedAt: nowShamsi,
        };

        const updatedList = [...products];
        updatedList[idx] = savedProduct;
        this.saveProducts(updatedList);

        // Log kardex stock movement if stock changed for non-variant product
        if (!hasVars && Number(existing.stock) !== newStock) {
          const diff = newStock - (Number(existing.stock) || 0);
          const movements = this.getMovements();
          const adjustMov: StockMovement = {
            id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            productId: savedProduct.id,
            productName: savedProduct.name,
            type: 'adjustment',
            quantity: diff,
            remainingStock: newStock,
            date: nowShamsi,
            note: `اصلاح سریع موجودی (قبلی: ${existing.stock}، جدید: ${newStock})`,
          };
          this.saveMovements([adjustMov, ...movements]);
        }

        this.logActivity({
          category: 'warehouse',
          actionType: 'edit_product',
          actionTitle: 'ویرایش سریع مشخصات کالا',
          details: `ویرایش کالای «${savedProduct.name}» (دسته: ${savedProduct.category} • موجودی: ${savedProduct.stock} ${savedProduct.unit} • فروش: ${savedProduct.sellPrice.toLocaleString('fa-IR')})`,
          severity: 'warning',
          entityType: 'product',
          entityId: savedProduct.id,
          entityLabel: `${savedProduct.name} (${savedProduct.code || ''})`,
        });

        this.notifyChange();
        return this.getProducts().find((p) => p.id === savedProduct.id) || savedProduct;
      }
    }

    const initBuy = Math.max(0, Number(productData.buyPrice) || 0);
    const initSell = Math.max(0, Number(productData.sellPrice) || 0);
    const initWholesale = productData.wholesalePrice ? Math.max(0, Number(productData.wholesalePrice)) : undefined;
    const initStock = Math.max(0, Number(productData.stock) || 0);
    const finalCode =
      (productData.code || '').trim() || generateNextProductCode(products, cleanCat, this.getCategories());
    const finalBarcode =
      (productData.barcode || '').trim() || generateProductBarcode(finalCode, products);

    savedProduct = {
      id: productData.id || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      code: finalCode,
      barcode: finalBarcode,
      name: cleanName,
      category: cleanCat,
      unit: normalizeCategoryName(productData.unit || 'عدد') || 'عدد',
      buyPrice: initBuy,
      purchasePrice: initBuy,
      sellPrice: initSell,
      wholesalePrice: initWholesale,
      stock: initStock,
      minStockAlert: Math.max(0, Number(productData.minStockAlert ?? 5) || 0),
      description: productData.description || '',
      priceHistory:
        initBuy > 0 || initSell > 0
          ? [
              {
                id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                date: nowShamsi,
                buyPrice: initBuy,
                sellPrice: initSell,
                wholesalePrice: initWholesale,
                note: 'ثبت اولیه در تعریف سریع کالا',
              },
            ]
          : [],
      updatedAt: nowShamsi,
    };

    const updatedList = [savedProduct, ...products];
    this.saveProducts(updatedList);

    if (initStock > 0) {
      const movements = this.getMovements();
      const initialMov: StockMovement = {
        id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: savedProduct.id,
        productName: savedProduct.name,
        type: 'purchase',
        quantity: initStock,
        remainingStock: initStock,
        date: nowShamsi,
        note: 'موجودی اولیه هنگام تعریف سریع کالا',
      };
      this.saveMovements([initialMov, ...movements]);
    }

    const finalSaved = this.getProducts().find((p) => p.id === savedProduct.id) || savedProduct;
    this.logActivity({
      category: 'warehouse',
      actionType: 'create_product',
      actionTitle: 'تعریف سریع کالای جدید',
      details: `ثبت کالای جدید «${finalSaved.name}» (کد: ${finalSaved.code || '-'} • دسته: ${finalSaved.category} • موجودی: ${finalSaved.stock} ${finalSaved.unit})`,
      severity: 'info',
      entityType: 'product',
      entityId: finalSaved.id,
      entityLabel: `${finalSaved.name} (${finalSaved.code || ''})`,
    });

    this.notifyChange();
    return finalSaved;
  },

  addCategory(name: string): boolean {
    const clean = normalizeCategoryName(name);
    if (!clean) return false;
    const key = clean.toLowerCase();
    this.unrecordCategoryTombstone(clean);
    const current = this.getCategories();
    if (current.some((c) => categoryKey(c) === key)) return false;
    this.saveCategories([...current, clean], [clean]);
    this.logActivity({
      category: 'warehouse',
      actionType: 'create_category',
      actionTitle: 'تعریف دسته‌بندی کالای جدید',
      details: `ایجاد دسته‌بندی «${clean}» در فهرست دسته‌بندی‌های کالا`,
      severity: 'info',
      entityType: 'category',
      entityId: clean,
      entityLabel: clean,
    });
    return true;
  },

  renameCategory(oldName: string, newName: string, updateProducts = true): boolean {
    const cleanOld = normalizeCategoryName(oldName);
    const cleanNew = normalizeCategoryName(newName);
    const oldKey = cleanOld.toLowerCase();
    const newKey = cleanNew.toLowerCase();
    const defaultKey = categoryKey('عمومی');
    if (!cleanOld || !cleanNew || oldKey === defaultKey || cleanOld === cleanNew) return false;

    // Unrecord newName from tombstones in case it was deleted in the past
    this.unrecordCategoryTombstone(cleanNew);

    const current = this.getCategories();
    const updatedCategories = current.map((c) => (categoryKey(c) === oldKey ? cleanNew : c));
    if (oldKey !== newKey) {
      this.recordTombstone('categories', cleanOld);
    }
    this.saveCategories(updatedCategories, [cleanNew]);
    renameCategoryCode(cleanOld, cleanNew);

    let updatedCount = 0;
    if (updateProducts) {
      const products = this.getProducts();
      let changed = false;
      const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      const updatedProducts = products.map((p) => {
        if (categoryKey(p.category) === oldKey) {
          changed = true;
          updatedCount++;
          return { ...p, category: cleanNew, updatedAt: nowShamsi };
        }
        return p;
      });
      if (changed) {
        this.saveProducts(updatedProducts);
      }
    }
    this.logActivity({
      category: 'warehouse',
      actionType: 'edit_category',
      actionTitle: 'تغییر نام دسته‌بندی کالا',
      details: `تغییر نام دسته‌بندی از «${cleanOld}» به «${cleanNew}»${updateProducts ? ` (${updatedCount} کالا بروزرسانی شد)` : ''}`,
      severity: 'warning',
      entityType: 'category',
      entityId: cleanNew,
      entityLabel: `${cleanOld} -> ${cleanNew}`,
      metadata: {
        oldName: cleanOld,
        newName: cleanNew,
        updatedProductsCount: updatedCount,
      },
    });
    this.notifyChange();
    return true;
  },

  deleteCategory(categoryName: string, reassignTo = 'عمومی'): boolean {
    const clean = normalizeCategoryName(categoryName);
    const cleanKey = clean.toLowerCase();
    const defaultKey = categoryKey('عمومی');
    if (!clean || cleanKey === defaultKey) return false;

    const cleanTargetRaw = normalizeCategoryName(reassignTo) || 'عمومی';
    const targetKey = cleanTargetRaw.toLowerCase();
    if (targetKey === cleanKey) return false;

    this.unrecordCategoryTombstone(cleanTargetRaw);
    this.recordTombstone('categories', clean);

    const current = this.getCategories();
    const canonicalTarget =
      current.find((c) => categoryKey(c) === targetKey) ||
      (targetKey === defaultKey ? 'عمومی' : cleanTargetRaw);
    const filtered = current.filter((c) => categoryKey(c) !== cleanKey);
    if (!filtered.some((c) => categoryKey(c) === targetKey)) {
      filtered.push(canonicalTarget);
    }
    this.saveCategories(filtered, [canonicalTarget]);

    const products = this.getProducts();
    let changed = false;
    let movedProductsCount = 0;
    const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const updatedProducts = products.map((p) => {
      if (categoryKey(p.category) === cleanKey) {
        changed = true;
        movedProductsCount++;
        return { ...p, category: canonicalTarget, updatedAt: nowShamsi };
      }
      return p;
    });
    if (changed) {
      this.saveProducts(updatedProducts);
    }
    this.logActivity({
      category: 'warehouse',
      actionType: 'delete_category',
      actionTitle: 'حذف دسته‌بندی کالا',
      details: `حذف دسته‌بندی «${clean}» و انتقال ${movedProductsCount} کالا به دسته «${canonicalTarget}»`,
      severity: 'critical',
      entityType: 'category',
      entityId: clean,
      entityLabel: clean,
      metadata: {
        deletedCategory: clean,
        reassignedTo: canonicalTarget,
        movedProductsCount,
      },
    });
    this.notifyChange();
    return true;
  },

  cleanupEmptyCategories(): { removedCount: number; removedCategories: string[] } {
    const defaultKey = categoryKey('عمومی');
    const products = this.getProducts();
    const usedCatKeys = new Set(
      products.map((p) => categoryKey(p.category || 'عمومی')).filter(Boolean)
    );
    usedCatKeys.add(defaultKey);

    const current = this.getCategories();
    const removedCategories: string[] = [];
    const remaining: string[] = [];

    current.forEach((cat) => {
      const trimmed = normalizeCategoryName(cat);
      if (!trimmed) return;
      if (usedCatKeys.has(trimmed.toLowerCase())) {
        remaining.push(trimmed);
      } else {
        removedCategories.push(trimmed);
      }
    });

    if (removedCategories.length > 0) {
      this.recordTombstone('categories', removedCategories);
      this.saveCategories(remaining);
      this.logActivity({
        category: 'warehouse',
        actionType: 'delete_category',
        actionTitle: 'پاکسازی دسته‌بندی‌های خالی',
        details: `حذف ${removedCategories.length} دسته‌بندی بدون کالا: ${removedCategories.join('، ')}`,
        severity: 'warning',
        entityType: 'category',
        entityId: 'cleanup_empty',
        entityLabel: `${removedCategories.length} دسته‌بندی خالی`,
        metadata: { removedCategories: removedCategories.join('، ') },
      });
      this.notifyChange();
    }
    return { removedCount: removedCategories.length, removedCategories };
  },

  normalizeAndDeduplicateCategories(): { fixedProductsCount: number; mergedCategoriesCount: number } {
    const defaultKey = categoryKey('عمومی');
    const products = this.getProducts();
    const rawStored = (() => {
      try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.CATEGORIES) || '[]');
        return Array.isArray(parsed) ? parsed.map((x) => String(x || '')) : this.getCategories();
      } catch {
        return this.getCategories();
      }
    })();

    const canonicalMap = new Map<string, string>();
    let mergedCategoriesCount = 0;
    const cleanCats: string[] = [];
    const removedRawNames: string[] = [];

    rawStored.forEach((raw) => {
      const norm = normalizeCategoryName(raw);
      if (!norm) return;
      const key = norm.toLowerCase();
      const canonicalVal = key === defaultKey ? 'عمومی' : norm;
      if (!canonicalMap.has(key)) {
        canonicalMap.set(key, canonicalVal);
        cleanCats.push(canonicalVal);
        if (raw !== canonicalVal) {
          mergedCategoriesCount++;
          removedRawNames.push(raw);
        }
      } else {
        mergedCategoriesCount++;
        if (raw !== canonicalMap.get(key)) {
          removedRawNames.push(raw);
        }
      }
    });

    if (!canonicalMap.has(defaultKey)) {
      canonicalMap.set(defaultKey, 'عمومی');
      cleanCats.unshift('عمومی');
    }

    let fixedProductsCount = 0;
    const updatedProducts = products.map((p) => {
      const norm = normalizeCategoryName(p.category) || 'عمومی';
      const key = norm.toLowerCase();
      let canonical = canonicalMap.get(key);
      if (!canonical) {
        canonical = key === defaultKey ? 'عمومی' : norm;
        canonicalMap.set(key, canonical);
        cleanCats.push(canonical);
      }
      if (p.category !== canonical) {
        fixedProductsCount++;
        return { ...p, category: canonical };
      }
      return p;
    });

    if (fixedProductsCount > 0) {
      this.saveProducts(updatedProducts);
    }
    if (removedRawNames.length > 0) {
      const staleToTombstone = removedRawNames.filter(
        (r) => !canonicalMap.has(r.trim().toLowerCase()) && categoryKey(r) !== defaultKey
      );
      if (staleToTombstone.length > 0) {
        this.recordTombstone('categories', staleToTombstone);
      }
    }
    this.saveCategories(cleanCats, cleanCats);

    if (fixedProductsCount > 0 || mergedCategoriesCount > 0) {
      this.logActivity({
        category: 'warehouse',
        actionType: 'edit_category',
        actionTitle: 'یکپارچه‌سازی و استانداردسازی دسته‌بندی‌ها',
        details: `استانداردسازی ${fixedProductsCount} کالا و ادغام ${mergedCategoriesCount} عنوان دسته‌بندی تکراری یا غیراستاندارد`,
        severity: 'info',
        entityType: 'category',
        entityId: 'normalize_categories',
        entityLabel: 'یکپارچه‌سازی دسته‌بندی‌ها',
        metadata: { fixedProductsCount, mergedCategoriesCount },
      });
    }

    this.notifyChange();
    return { fixedProductsCount, mergedCategoriesCount };
  },

  /**
   * Batch update prices for products in a category (or all categories via '__ALL__')
   * Supports percentage change, fixed amount change, or setting sellPrice by margin % over buyPrice
   */
  batchRepriceCategory(
    categoryName: string,
    targetPrice: 'sellPrice' | 'buyPrice' | 'wholesalePrice' | 'both',
    valueChange: number,
    roundTo: number = 1000,
    mode: 'percent' | 'fixed_amount' | 'margin_from_buy' = 'percent',
    includeVariants: boolean = true
  ): { count: number; changedCount: number } {
    const products = this.getProducts();
    const isAll = categoryName === '__ALL__';
    const targetCatKey = categoryKey(categoryName);
    const factor = 1 + valueChange / 100;
    let changedCount = 0;
    let categoryProductCount = 0;

    const round = (val: number, step: number) => {
      if (step <= 1) return Math.round(val);
      return Math.round(val / step) * step;
    };

    const nowShamsi = new Intl.DateTimeFormat('fa-IR-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const updated = products.map((p) => {
      const pCatKey = categoryKey(p.category || 'عمومی');
      if (isAll || pCatKey === targetCatKey) {
        categoryProductCount++;
        const oldSell = Number(p.sellPrice) || 0;
        const oldBuy = Number(p.buyPrice ?? p.purchasePrice) || 0;
        const oldWholesale = Number(p.wholesalePrice) || 0;

        let newSell = oldSell;
        let newBuy = oldBuy;
        let newWholesale = oldWholesale;

        if (mode === 'margin_from_buy') {
          if (oldBuy > 0) {
            newSell = Math.max(0, round(oldBuy * (1 + valueChange / 100), roundTo));
          }
        } else if (mode === 'fixed_amount') {
          if (targetPrice === 'sellPrice' || targetPrice === 'both') {
            if (oldSell > 0 || valueChange > 0) {
              newSell = Math.max(0, round(oldSell + valueChange, roundTo));
            }
          }
          if (targetPrice === 'buyPrice' || targetPrice === 'both') {
            if (oldBuy > 0 || valueChange > 0) {
              newBuy = Math.max(0, round(oldBuy + valueChange, roundTo));
            }
          }
          if (targetPrice === 'wholesalePrice') {
            if (oldWholesale > 0 || valueChange > 0) {
              newWholesale = Math.max(0, round(oldWholesale + valueChange, roundTo));
            }
          }
        } else {
          // mode === 'percent'
          if (targetPrice === 'sellPrice' || targetPrice === 'both') {
            if (oldSell > 0) {
              newSell = Math.max(0, round(oldSell * factor, roundTo));
            }
          }
          if (targetPrice === 'buyPrice' || targetPrice === 'both') {
            if (oldBuy > 0) {
              newBuy = Math.max(0, round(oldBuy * factor, roundTo));
            }
          }
          if (targetPrice === 'wholesalePrice') {
            if (oldWholesale > 0) {
              newWholesale = Math.max(0, round(oldWholesale * factor, roundTo));
            }
          }
        }

        // Also update variant custom prices if enabled and present
        let variantsChanged = false;
        let nextVariants = p.variants;
        if (includeVariants && p.hasVariants && Array.isArray(p.variants) && p.variants.length > 0 && mode !== 'margin_from_buy') {
          nextVariants = p.variants.map((v) => {
            let vSell = v.sellPrice;
            let vWhole = v.wholesalePrice;
            if ((targetPrice === 'sellPrice' || targetPrice === 'both') && typeof v.sellPrice === 'number' && v.sellPrice > 0) {
              const computed = mode === 'fixed_amount'
                ? Math.max(0, round(v.sellPrice + valueChange, roundTo))
                : Math.max(0, round(v.sellPrice * factor, roundTo));
              if (computed !== v.sellPrice) {
                vSell = computed;
                variantsChanged = true;
              }
            }
            if (targetPrice === 'wholesalePrice' && typeof v.wholesalePrice === 'number' && v.wholesalePrice > 0) {
              const computed = mode === 'fixed_amount'
                ? Math.max(0, round(v.wholesalePrice + valueChange, roundTo))
                : Math.max(0, round(v.wholesalePrice * factor, roundTo));
              if (computed !== v.wholesalePrice) {
                vWhole = computed;
                variantsChanged = true;
              }
            }
            return { ...v, sellPrice: vSell, wholesalePrice: vWhole };
          });
        }

        if (newSell !== oldSell || newBuy !== oldBuy || newWholesale !== oldWholesale || variantsChanged) {
          changedCount++;
          const historyEntry = {
            id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            date: nowShamsi,
            buyPrice: newBuy,
            sellPrice: newSell,
            wholesalePrice: newWholesale > 0 ? newWholesale : undefined,
            note:
              mode === 'margin_from_buy'
                ? `تنظیم حاشیه سود (${valueChange}% روی خرید)`
                : mode === 'fixed_amount'
                ? `تعدیل گروهی مبلغ ثابت (${valueChange > 0 ? '+' : ''}${valueChange})`
                : `تعدیل گروهی درصدی (${valueChange > 0 ? '+' : ''}${valueChange}%)`,
          };
          const prevHistory = Array.isArray(p.priceHistory) ? p.priceHistory : [];

          return {
            ...p,
            sellPrice: newSell,
            buyPrice: newBuy,
            purchasePrice: newBuy,
            ...(newWholesale > 0 || p.wholesalePrice !== undefined ? { wholesalePrice: newWholesale } : {}),
            ...(variantsChanged ? { variants: nextVariants } : {}),
            updatedAt: nowShamsi,
            priceHistory: [historyEntry, ...prevHistory].slice(0, 30),
          };
        }
      }
      return p;
    });

    if (changedCount > 0) {
      this.saveProducts(updated);
      const catLabel = isAll ? 'همه دسته‌بندی‌ها' : `دسته «${normalizeCategoryName(categoryName)}»`;
      const targetLabel =
        mode === 'margin_from_buy'
          ? `فروش بر اساس ${valueChange}٪ سود روی خرید`
          : targetPrice === 'sellPrice'
          ? 'قیمت فروش'
          : targetPrice === 'buyPrice'
          ? 'قیمت خرید'
          : targetPrice === 'wholesalePrice'
          ? 'قیمت همکار'
          : 'قیمت خرید و فروش';
      this.logActivity({
        category: 'warehouse',
        actionType: 'edit_product',
        actionTitle: 'تعدیل گروهی قیمت کالاها',
        details: `تعدیل ${targetLabel} برای ${changedCount} از ${categoryProductCount} کالا در ${catLabel} (${mode === 'fixed_amount' ? `${valueChange > 0 ? '+' : ''}${valueChange}` : `${valueChange > 0 ? '+' : ''}${valueChange}%`})`,
        severity: 'warning',
        entityType: 'category',
        entityId: isAll ? '__ALL__' : normalizeCategoryName(categoryName),
        entityLabel: catLabel,
        metadata: { categoryName, targetPrice, valueChange, roundTo, mode, changedCount, count: categoryProductCount },
      });
      this.notifyChange();
    }
    return { count: categoryProductCount, changedCount };
  },

  getCustomers(): Customer[] {
    const data = localStorage.getItem(STORAGE_KEYS.CUSTOMERS);
    const tombstones = this.getDeletedTombstones();
    const custDelSet = new Set(tombstones.customers || []);

    if (!data) {
      const clean = initialCustomers.filter((c) => !custDelSet.has(c.id));
      safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(clean));
      return clean;
    }
    try {
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed.filter((c: Customer) => !custDelSet.has(c.id)) : [];
    } catch {
      return initialCustomers.filter((c) => !custDelSet.has(c.id));
    }
  },

  saveCustomers(customers: Customer[]) {
    const tombstones = this.getDeletedTombstones();
    const custDelSet = new Set(tombstones.customers || []);
    const clean = customers.filter((c) => !custDelSet.has(c.id));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(clean));
    this.queuePushToServer({ customers: clean });
  },

  deleteCustomer(customerId: string) {
    const cleanId = String(customerId).trim();
    this.recordTombstone('customers', cleanId);

    const remaining = this.getCustomers().filter((c) => c.id !== cleanId);
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(remaining));
    this.queuePushToServer({ customers: remaining });
    this.notifyChange();
  },

  // -------------------------------------------------------------
  // CUSTOMER TRANSACTIONS & FINANCIAL LEDGER (صورتحساب و گردش حساب مشتری)
  // -------------------------------------------------------------
  getCustomerTransactions(): CustomerTransaction[] {
    const data = localStorage.getItem(STORAGE_KEYS.CUSTOMER_TRANSACTIONS);
    const tombstones = this.getDeletedTombstones();
    const txnDelSet = new Set(tombstones.customerTransactions || []);

    if (!data) return [];
    try {
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed.filter((t: CustomerTransaction) => !txnDelSet.has(t.id)) : [];
    } catch {
      return [];
    }
  },

  saveCustomerTransactions(transactions: CustomerTransaction[]) {
    const tombstones = this.getDeletedTombstones();
    const txnDelSet = new Set(tombstones.customerTransactions || []);
    const clean = transactions.filter((t) => !txnDelSet.has(t.id));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify(clean));
    this.queuePushToServer({ customerTransactions: clean });
    this.notifyChange();
  },

  addCustomerTransaction(transaction: CustomerTransaction): CustomerTransaction {
    const list = this.getCustomerTransactions();
    const existsIndex = list.findIndex((t) => t.id === transaction.id);
    let updated: CustomerTransaction[];
    if (existsIndex >= 0) {
      updated = list.map((t) => (t.id === transaction.id ? transaction : t));
    } else {
      updated = [transaction, ...list];
    }
    this.saveCustomerTransactions(updated);
    return transaction;
  },

  deleteCustomerTransaction(id: string) {
    const cleanId = String(id).trim();
    this.recordTombstone('customerTransactions', cleanId);
    const remaining = this.getCustomerTransactions().filter((t) => t.id !== cleanId);
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify(remaining));
    this.queuePushToServer({ customerTransactions: remaining });
    this.notifyChange();
  },

  getCustomerTransactionsByCustomerId(customerId: string): CustomerTransaction[] {
    const all = this.getCustomerTransactions();
    return all.filter((t) => t.customerId === customerId);
  },

  buildCustomerLedger(
    customer: Customer,
    invoices: Invoice[],
    transactions: CustomerTransaction[],
    purchaseInvoices?: PurchaseInvoice[]
  ): {
    entries: CustomerLedgerEntry[];
    totalDebit: number;
    totalCredit: number;
    netBalance: number;
    balanceStatus: 'debtor' | 'settled' | 'creditor';
    unpaidInvoicesCount: number;
  } {
    const rawEntries: Omit<CustomerLedgerEntry, 'balance' | 'balanceStatus'>[] = [];

    const normalizePhoneKey = (phone?: string): string => {
      const digits = toEnglishDigits(phone || '').replace(/[^\d]/g, '');
      if (digits.length >= 10) return digits.slice(-10);
      return digits;
    };

    const normalizeIdDigits = (val?: string): string =>
      toEnglishDigits(val || '').replace(/[^\d]/g, '').trim();

    const normalizeJalaliSortKey = (dateStr?: string): string => {
      const clean = toEnglishDigits(dateStr || '').trim().replace(/-/g, '/');
      const parts = clean.split('/');
      if (parts.length === 3) {
        return `${parts[0].padStart(4, '0')}/${parts[1].padStart(2, '0')}/${parts[2].padStart(2, '0')}`;
      }
      return clean;
    };

    const custNormName = normalizeSearchText(customer.name);
    const custPhone = normalizePhoneKey(customer.phone);
    const custNatId = normalizeIdDigits(customer.nationalId);
    const isRealCustomerId =
      Boolean(customer.id) &&
      !customer.id.startsWith('adhoc-') &&
      customer.id !== 'cust-public' &&
      customer.id !== 'guest';

    let allRegisteredCustomers: Customer[] = [];
    try {
      allRegisteredCustomers = StorageService.getCustomers();
    } catch {
      allRegisteredCustomers = [];
    }
    const sameNameCustomers = custNormName
      ? allRegisteredCustomers.filter((c) => normalizeSearchText(c.name) === custNormName)
      : [];
    const hasMultipleHomonyms = sameNameCustomers.length > 1;
    const isRegisteredHomonym =
      hasMultipleHomonyms && sameNameCustomers.some((c) => c.id === customer.id);

    // 0. Map product IDs to their recorded inbound/purchase suppliers
    const productSuppliersMap = new Map<string, Set<string>>();
    try {
      const inbounds = StorageService.getInboundReceipts();
      inbounds.forEach((rec) => {
        if (rec.supplierName && rec.supplierName.trim()) {
          rec.items.forEach((it) => {
            if (it.productId) {
              if (!productSuppliersMap.has(it.productId)) {
                productSuppliersMap.set(it.productId, new Set());
              }
              productSuppliersMap.get(it.productId)!.add(rec.supplierName.trim());
            }
          });
        }
      });
      const purchases = StorageService.getPurchaseInvoices();
      purchases.forEach((pur) => {
        if (pur.status === 'cancelled') return;
        if (pur.supplierName && pur.supplierName.trim()) {
          pur.items.forEach((it) => {
            if (it.productId) {
              if (!productSuppliersMap.has(it.productId)) {
                productSuppliersMap.set(it.productId, new Set());
              }
              productSuppliersMap.get(it.productId)!.add(pur.supplierName.trim());
            }
          });
        }
      });
    } catch {
      // Ignore if storage retrieval fails in isolated tests
    }

    // 1. Process all sales invoices (excluding proformas)
    const customerInvoices = invoices.filter((inv) => {
      if (inv.isProforma) return false;
      const invCustId = (inv.customerId || '').trim();
      if (invCustId && invCustId !== 'guest' && !invCustId.startsWith('adhoc-')) {
        if (invCustId === customer.id) return true;
        if (isRealCustomerId) return false;
      }

      const invNormName = normalizeSearchText(inv.customerName);
      if (!custNormName || invNormName !== custNormName) return false;

      const invPhone = normalizePhoneKey(inv.customerPhone);
      if (invPhone && custPhone && invPhone !== custPhone) return false;

      const invNatId = normalizeIdDigits(inv.customerNationalId);
      if (invNatId && custNatId && invNatId !== custNatId) return false;

      if (isRegisteredHomonym) {
        if (invPhone) {
          const phoneMatches = sameNameCustomers.filter(
            (c) => normalizePhoneKey(c.phone) === invPhone
          );
          if (phoneMatches.length > 0) {
            return custPhone === invPhone;
          }
        }
        if (invNatId) {
          const natMatches = sameNameCustomers.filter(
            (c) => normalizeIdDigits(c.nationalId) === invNatId
          );
          if (natMatches.length > 0) {
            return custNatId === invNatId;
          }
        }
        return sameNameCustomers[0]?.id === customer.id;
      }

      return true;
    });

    let unpaidInvoicesCount = 0;

    customerInvoices.forEach((inv) => {
      const remainingOnInv = Math.max(0, inv.finalTotal - (inv.paidAmount || 0));
      if (remainingOnInv > 0) {
        unpaidInvoicesCount++;
      }

      // Collect suppliers for items in this invoice
      const suppliersSet = new Set<string>();
      inv.items.forEach((it) => {
        if ((it as any).supplierName && (it as any).supplierName.trim()) {
          suppliersSet.add((it as any).supplierName.trim());
        }
        if (it.productId && productSuppliersMap.has(it.productId)) {
          productSuppliersMap.get(it.productId)!.forEach((s) => suppliersSet.add(s));
        }
      });
      const supplierNames = Array.from(suppliersSet);

      // Detect service items vs product items
      const isItemService = (it: InvoiceItem) =>
        Boolean(
          it.isService ||
          it.itemType === 'service' ||
          it.id?.startsWith('service-') ||
          (it.productCode || it.code || '').toUpperCase().startsWith('SRV-') ||
          !it.productId
        );

      const serviceItems = inv.items.filter(isItemService);
      const productItems = inv.items.filter((it) => !isItemService(it));
      const hasServices = serviceItems.length > 0;
      const isOnlyServices = hasServices && productItems.length === 0;
      const serviceTitles = serviceItems
        .map((s) => (s.productName || s.name || '').trim())
        .filter(Boolean)
        .join('، ');

      let docLabel = inv.type === 'official' ? 'فاکتور رسمی فروش' : 'فاکتور فروش';
      let invDescription = `خرید کالا طبق فاکتور شماره ${inv.invoiceNumber} (${inv.items.length} قلم)${inv.notes ? ` - ${inv.notes}` : ''}`;

      if (isOnlyServices) {
        docLabel = inv.type === 'official' ? 'فاکتور رسمی خدماتی' : 'فاکتور خدماتی';
        invDescription = `فاکتور خدماتی شماره ${inv.invoiceNumber} (${serviceItems.length} مورد خدمات${serviceTitles ? `: ${serviceTitles}` : ''})${inv.notes ? ` - ${inv.notes}` : ''}`;
      } else if (hasServices) {
        docLabel = inv.type === 'official' ? 'فاکتور رسمی فروش و خدمات' : 'فاکتور فروش و خدمات';
        invDescription = `فاکتور فروش و خدمات شماره ${inv.invoiceNumber} (${productItems.length} قلم کالا و ${serviceItems.length} مورد خدمات${serviceTitles ? `: ${serviceTitles}` : ''})${inv.notes ? ` - ${inv.notes}` : ''}`;
      }

      // 1.1 Debit entry for the full invoice amount
      rawEntries.push({
        id: `inv-deb-${inv.id}`,
        date: inv.date,
        documentNumber: inv.invoiceNumber,
        documentType: 'invoice',
        documentTypeLabel: docLabel,
        description: invDescription,
        debit: inv.finalTotal,
        credit: 0,
        paymentMethod: inv.paymentMethod ? PAYMENT_METHOD_LABELS[inv.paymentMethod] || inv.paymentMethod : undefined,
        notes: inv.notes,
        rawInvoice: inv,
        supplierNames: supplierNames.length > 0 ? supplierNames : undefined,
      });

      // 1.2 Credit entries for each separate payment recorded on this invoice
      const payDocTarget = isOnlyServices
        ? `فاکتور خدماتی شماره ${inv.invoiceNumber}`
        : hasServices
        ? `فاکتور فروش و خدمات شماره ${inv.invoiceNumber}`
        : `فاکتور شماره ${inv.invoiceNumber}`;
      const historyList = Array.isArray(inv.paymentHistory)
        ? inv.paymentHistory.filter((p) => p && Number(p.amount) > 0)
        : [];
      if (historyList.length > 0) {
        let historySum = 0;
        historyList.forEach((rec, idx) => {
          const recAmount = Math.max(0, Number(rec.amount) || 0);
          historySum += recAmount;
          const recDate = rec.date || inv.paidDate || inv.date;
          const recMethod = rec.paymentMethod || inv.paymentMethod;
          const recMethodLabel = recMethod ? PAYMENT_METHOD_LABELS[recMethod] || recMethod : undefined;
          const isSameDay = recDate === inv.date;
          const recNote = rec.notes || (idx === 0 ? inv.transferDescription : undefined);
          rawEntries.push({
            id: `inv-pay-${inv.id}-${rec.id || idx}`,
            date: recDate,
            documentNumber: rec.trackingNumber || rec.chequeNumber || inv.invoiceNumber,
            documentType: 'invoice_payment',
            documentTypeLabel: isSameDay ? 'واریز همزمان با فاکتور' : 'دریافت / تسویه فاکتور',
            description: `${isSameDay ? 'پرداخت وجه' : 'دریافت قسط / تسویه'} ${payDocTarget}${recMethodLabel ? ` [${recMethodLabel}]` : ''}${rec.chequeNumber ? ` (چک: ${rec.chequeNumber}${rec.chequeDueDate ? ` سررسید ${rec.chequeDueDate}` : ''})` : ''}${recNote ? ` (${recNote})` : ''}`,
            debit: 0,
            credit: recAmount,
            paymentMethod: recMethodLabel,
            trackingNumber: rec.trackingNumber || rec.chequeNumber || undefined,
            notes: recNote || inv.notes,
            rawInvoice: inv,
            rawPaymentRecordId: rec.id,
          });
        });
        const baselineGap = Math.max(0, (Number(inv.paidAmount) || 0) - historySum);
        if (baselineGap > 0.01) {
          const paymentEffectiveDate = inv.paidDate || inv.date;
          const isDeferredSettlement = Boolean(inv.paidDate && inv.paidDate !== inv.date);
          rawEntries.push({
            id: `inv-pay-${inv.id}-legacy`,
            date: paymentEffectiveDate,
            documentNumber: inv.invoiceNumber,
            documentType: 'invoice_payment',
            documentTypeLabel: isDeferredSettlement ? 'واریز تسویه فاکتور' : 'واریز همزمان با فاکتور',
            description: `${isDeferredSettlement ? 'پرداخت و تسویه' : 'پرداخت وجه همزمان با صدور'} ${payDocTarget}${inv.paymentMethod ? ` [${PAYMENT_METHOD_LABELS[inv.paymentMethod] || inv.paymentMethod}]` : ''}${inv.transferDescription ? ` (${inv.transferDescription})` : ''}`,
            debit: 0,
            credit: baselineGap,
            paymentMethod: inv.paymentMethod ? PAYMENT_METHOD_LABELS[inv.paymentMethod] || inv.paymentMethod : undefined,
            trackingNumber: inv.chequeNumber || undefined,
            notes: inv.transferDescription || inv.notes,
            rawInvoice: inv,
          });
        }
      } else if (inv.paidAmount && inv.paidAmount > 0) {
        const paymentEffectiveDate = inv.paidDate || inv.date;
        const isDeferredSettlement = Boolean(inv.paidDate && inv.paidDate !== inv.date);
        rawEntries.push({
          id: `inv-pay-${inv.id}`,
          date: paymentEffectiveDate,
          documentNumber: inv.invoiceNumber,
          documentType: 'invoice_payment',
          documentTypeLabel: isDeferredSettlement ? 'واریز تسویه فاکتور' : 'واریز همزمان با فاکتور',
          description: `${isDeferredSettlement ? 'پرداخت و تسویه' : 'پرداخت وجه همزمان با صدور'} ${payDocTarget}${inv.paymentMethod ? ` [${PAYMENT_METHOD_LABELS[inv.paymentMethod] || inv.paymentMethod}]` : ''}${inv.transferDescription ? ` (${inv.transferDescription})` : ''}`,
          debit: 0,
          credit: inv.paidAmount,
          paymentMethod: inv.paymentMethod ? PAYMENT_METHOD_LABELS[inv.paymentMethod] || inv.paymentMethod : undefined,
          trackingNumber: inv.chequeNumber || undefined,
          notes: inv.transferDescription || inv.notes,
          rawInvoice: inv,
        });
      }
    });

    // 2. Process all standalone transactions for this customer
    const customerTxns = transactions.filter((t) => {
      const txnCustId = (t.customerId || '').trim();
      if (txnCustId && txnCustId !== 'guest' && !txnCustId.startsWith('adhoc-')) {
        if (txnCustId === customer.id) return true;
        if (isRealCustomerId) return false;
      }
      const txnNormName = normalizeSearchText(t.customerName);
      if (!custNormName || txnNormName !== custNormName) return false;
      if (isRegisteredHomonym) {
        return sameNameCustomers[0]?.id === customer.id;
      }
      return true;
    });

    customerTxns.forEach((txn) => {
      if (txn.type === 'deposit') {
        const payMethodLabel = txn.paymentMethod ? (PAYMENT_METHOD_LABELS[txn.paymentMethod as PaymentMethod] || txn.paymentMethod) : 'واریز به حساب';
        rawEntries.push({
          id: `txn-${txn.id}`,
          date: txn.date,
          documentNumber: txn.trackingNumber || txn.id.substring(0, 8),
          documentType: 'deposit',
          documentTypeLabel: 'واریز',
          description: `${txn.title || 'واریز وجه مشتری'}${txn.bankName ? ` - بانک ${txn.bankName}` : ''}${txn.invoiceNumber ? ` (بابت فاکتور ${txn.invoiceNumber})` : ''}${txn.notes ? ` - ${txn.notes}` : ''}`,
          debit: 0,
          credit: txn.amount,
          paymentMethod: payMethodLabel,
          trackingNumber: txn.trackingNumber,
          notes: txn.notes,
          rawTransaction: txn,
        });
      } else {
        rawEntries.push({
          id: `txn-${txn.id}`,
          date: txn.date,
          documentNumber: txn.trackingNumber || txn.id.substring(0, 8),
          documentType: 'debt',
          documentTypeLabel: 'ثبت بدهی دستی / مانده',
          description: `${txn.title || 'سند افزایش بدهی'}${txn.notes ? ` - ${txn.notes}` : ''}`,
          debit: txn.amount,
          credit: 0,
          trackingNumber: txn.trackingNumber,
          notes: txn.notes,
          rawTransaction: txn,
        });
      }
    });

    // 2.5. Process all purchase invoices where this customer/party is the supplier/vendor
    const allPurchases = purchaseInvoices || StorageService.getPurchaseInvoices();
    const customerPurchases = allPurchases.filter((pur) => {
      if (pur.status === 'cancelled') return false;

      const purNormName = normalizeSearchText(pur.supplierName);
      if (!custNormName || purNormName !== custNormName) return false;

      const purPhone = normalizePhoneKey(pur.supplierPhone);
      if (purPhone && custPhone && purPhone !== custPhone) return false;

      const purEco = normalizeIdDigits(pur.supplierEconomicCode);
      if (purEco && custNatId && purEco !== custNatId) return false;

      if (isRegisteredHomonym) {
        if (purPhone) {
          const phoneMatches = sameNameCustomers.filter(
            (c) => normalizePhoneKey(c.phone) === purPhone
          );
          if (phoneMatches.length > 0) {
            return custPhone === purPhone;
          }
        }
        if (purEco) {
          const ecoMatches = sameNameCustomers.filter(
            (c) => normalizeIdDigits(c.nationalId) === purEco
          );
          if (ecoMatches.length > 0) {
            return custNatId === purEco;
          }
        }
        return sameNameCustomers[0]?.id === customer.id;
      }

      return true;
    });

    customerPurchases.forEach((pur) => {
      const remainingOnPur = Math.max(0, pur.finalTotal - (pur.paidAmount || 0));
      if (remainingOnPur > 0) {
        unpaidInvoicesCount++;
      }

      const isPurItemService = (it: any) =>
        Boolean(
          it.isService ||
          it.itemType === 'service' ||
          it.id?.startsWith('service-') ||
          it.id?.startsWith('pur-srv-') ||
          (it.productCode || '').toUpperCase().startsWith('SRV-') ||
          !it.productId ||
          it.productId.startsWith('service-')
        );

      const purServiceItems = (pur.items || []).filter(isPurItemService);
      const purProductItems = (pur.items || []).filter((it) => !isPurItemService(it));
      const hasPurServices = purServiceItems.length > 0 || Boolean(pur.isServiceOnly);
      const isOnlyPurServices = Boolean(pur.isServiceOnly) || (hasPurServices && purProductItems.length === 0);
      const purServiceTitles = purServiceItems
        .map((s) => (s.productName || '').trim())
        .filter(Boolean)
        .join('، ');

      let purDocLabel = 'فاکتور خرید کالا';
      let purDescription = `خرید کالا از طرف‌حساب طبق فاکتور خرید شماره ${pur.invoiceNumber} (${pur.items.length} قلم کالا)${pur.notes ? ` - ${pur.notes}` : ''}`;

      if (isOnlyPurServices) {
        purDocLabel = 'فاکتور خرید خدمات';
        purDescription = `خرید خدمات / هزینه خدمات طبق فاکتور شماره ${pur.invoiceNumber} (${purServiceItems.length} مورد خدمات${purServiceTitles ? `: ${purServiceTitles}` : ''})${pur.notes ? ` - ${pur.notes}` : ''}`;
      } else if (hasPurServices) {
        purDocLabel = 'فاکتور خرید کالا و خدمات';
        purDescription = `خرید کالا و خدمات طبق فاکتور شماره ${pur.invoiceNumber} (${purProductItems.length} قلم کالا و ${purServiceItems.length} مورد خدمات${purServiceTitles ? `: ${purServiceTitles}` : ''})${pur.notes ? ` - ${pur.notes}` : ''}`;
      }

      // 2.5.1 Credit entry for the full purchase invoice amount (طرف‌حساب/تامین‌کننده بستانکار و طلبکار از ما می‌شود)
      rawEntries.push({
        id: `pur-cred-${pur.id}`,
        date: pur.date,
        documentNumber: pur.invoiceNumber,
        documentType: 'purchase_invoice',
        documentTypeLabel: purDocLabel,
        description: purDescription,
        debit: 0,
        credit: pur.finalTotal, // تامین‌کننده بستانکار (طلبکار از ما) می‌شود
        paymentMethod: pur.paymentMethod ? PAYMENT_METHOD_LABELS[pur.paymentMethod] || pur.paymentMethod : undefined,
        notes: pur.notes,
        rawPurchaseInvoice: pur,
      });

      // 2.5.2 Debit entry if payment occurred at invoice issuance (پرداخت وجه به تامین‌کننده که طلب ایشان را کاهش می‌دهد)
      if (pur.paidAmount && pur.paidAmount > 0) {
        const payDocLabel = isOnlyPurServices
          ? 'پرداخت هزینه خدمات'
          : hasPurServices
          ? 'پرداخت وجه خرید و خدمات'
          : 'پرداخت وجه فاکتور خرید';
        const payDescPrefix = isOnlyPurServices
          ? `پرداخت هزینه خدمات بابت فاکتور شماره ${pur.invoiceNumber}${purServiceTitles ? ` (${purServiceTitles})` : ''}`
          : `پرداخت وجه بابت فاکتور خرید شماره ${pur.invoiceNumber}`;

        rawEntries.push({
          id: `pur-pay-${pur.id}`,
          date: pur.date,
          documentNumber: pur.invoiceNumber,
          documentType: 'purchase_payment',
          documentTypeLabel: payDocLabel,
          description: `${payDescPrefix}${pur.paymentMethod ? ` [${PAYMENT_METHOD_LABELS[pur.paymentMethod] || pur.paymentMethod}]` : ''}${pur.transferDescription ? ` (${pur.transferDescription})` : ''}`,
          debit: pur.paidAmount, // بدهکار کردن حساب طرف‌حساب (کاهش طلب ایشان)
          credit: 0,
          paymentMethod: pur.paymentMethod ? PAYMENT_METHOD_LABELS[pur.paymentMethod] || pur.paymentMethod : undefined,
          trackingNumber: pur.chequeNumber || undefined,
          notes: pur.transferDescription || pur.notes,
          rawPurchaseInvoice: pur,
        });
      }
    });

    // 3. Chronological sorting
    rawEntries.sort((a, b) => {
      const cmp = normalizeJalaliSortKey(a.date).localeCompare(normalizeJalaliSortKey(b.date));
      if (cmp !== 0) return cmp;
      
      // On the same date, invoice/purchase_invoice should appear before payment
      const isBaseDocA = a.documentType === 'invoice' || a.documentType === 'purchase_invoice';
      const isBaseDocB = b.documentType === 'invoice' || b.documentType === 'purchase_invoice';
      if (isBaseDocA && !isBaseDocB) return -1;
      if (!isBaseDocA && isBaseDocB) return 1;

      // Otherwise if one is debit and one credit
      if (a.debit > 0 && b.credit > 0) return -1;
      if (a.credit > 0 && b.debit > 0) return 1;
      return 0;
    });

    // 4. Compute running balance
    let runningBalance = 0;
    let totalDebit = 0;
    let totalCredit = 0;

    const entries: CustomerLedgerEntry[] = rawEntries.map((e) => {
      totalDebit += e.debit;
      totalCredit += e.credit;
      runningBalance += (e.debit - e.credit);

      const balanceStatus: 'debtor' | 'settled' | 'creditor' = 
        runningBalance > 0 ? 'debtor' : runningBalance < 0 ? 'creditor' : 'settled';

      return {
        ...e,
        balance: runningBalance,
        balanceStatus,
      };
    });

    const netBalance = totalDebit - totalCredit;
    const balanceStatus: 'debtor' | 'settled' | 'creditor' = 
      netBalance > 0 ? 'debtor' : netBalance < 0 ? 'creditor' : 'settled';

    return {
      entries,
      totalDebit,
      totalCredit,
      netBalance,
      balanceStatus,
      unpaidInvoicesCount,
    };
  },

  getInvoices(): Invoice[] {
    const data = localStorage.getItem(STORAGE_KEYS.INVOICES);
    const deletedSet = this.getDeletedInvoiceIds();
    if (!data) {
      return [];
    }
    try {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) {
        return parsed.filter((inv: Invoice) => !deletedSet.has(inv.id));
      }
      return [];
    } catch {
      return [];
    }
  },

  saveInvoices(invoices: Invoice[]) {
    const deletedSet = this.getDeletedInvoiceIds();
    const clean = invoices.filter((inv) => !deletedSet.has(inv.id));
    safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(clean));
    this.queuePushToServer({ invoices: clean, deletedInvoiceIds: Array.from(deletedSet) });
  },

  updateInvoice(updatedInvoice: Invoice) {
    const invoices = this.getInvoices();
    const index = invoices.findIndex((inv) => inv.id === updatedInvoice.id);
    let next: Invoice[];
    if (index >= 0) {
      next = [...invoices];
      next[index] = updatedInvoice;
    } else {
      next = [updatedInvoice, ...invoices];
    }
    this.saveInvoices(next);
    this.notifyChange();
  },

  deleteInvoice(invoiceId: string) {
    this.markInvoiceDeleted(invoiceId);
  },

  // -------------------------------------------------------------
  // SECURE PUBLIC WEB INVOICE SHARING (لینک نسخه تحت وب برای مشتری)
  // -------------------------------------------------------------
  buildInvoicePublicUrl(token: string, customDomain?: string): string {
    const cleanToken = encodeURIComponent(token.trim());
    if (customDomain && customDomain.trim()) {
      let base = customDomain.trim();
      if (!/^https?:\/\//i.test(base)) {
        base = `https://${base}`;
      }
      try {
        const parsed = new URL(base);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          const cleanBase = `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
          return `${cleanBase}/v/${cleanToken}`;
        }
      } catch {
        // Fallback to current origin if customDomain is malformed
      }
    }

    if (typeof window !== 'undefined') {
      const origin = window.location.origin;
      return `${origin}/v/${cleanToken}`;
    }
    return `/v/${cleanToken}`;
  },

  async generateOrUpdateShareLink(
    invoiceId: string,
    options?: {
      enabled?: boolean;
      expiresAt?: string | null;
      isOneTime?: boolean;
      maxViews?: number | null;
      pinRequired?: boolean;
      pinCode?: string;
      allowPdfDownload?: boolean;
      includeCustomerStatement?: boolean;
      regenerateToken?: boolean;
    }
  ): Promise<{ success: boolean; invoice?: Invoice; shareLink?: InvoiceShareLink; fullUrl?: string; message?: string }> {
    const settings = this.getSettings();
    if (settings.webInvoiceEnabled === false) {
      return {
        success: false,
        message: 'قابلیت صدور لینک نسخه آنلاین در تنظیمات فروشگاه غیرفعال است.',
      };
    }

    const invoices = this.getInvoices();
    const customers = this.getCustomers();
    const isCustomerPortalId = invoiceId.startsWith('cust-portal-');
    const rawCustomerId = isCustomerPortalId ? invoiceId.replace('cust-portal-', '') : invoiceId;

    const targetIdx = invoices.findIndex((i) => i.id === invoiceId);
    const custIdx = targetIdx === -1 ? customers.findIndex((c) => c.id === rawCustomerId) : -1;

    if (targetIdx === -1 && custIdx === -1) {
      return { success: false, message: 'فاکتور یا مشتری مورد نظر یافت نشد.' };
    }

    const prevLink = targetIdx !== -1 ? invoices[targetIdx].shareLink : customers[custIdx].shareLink;
    let token = prevLink?.token;

    if (!token || options?.regenerateToken) {
      if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
        return {
          success: false,
          message: 'مرورگر شما از تولید توکن امن پشتیبانی نمی‌کند. لطفاً با مرورگر به‌روز و روی اتصال امن (HTTPS) مجدداً تلاش کنید.',
        };
      }
      const bytes = new Uint8Array(12);
      crypto.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      token = `inv_${hex}`;
    }

    const defaultExpiryHours = Number(settings.webInvoiceDefaultExpiryHours) || 0;
    const defaultExpiresAt =
      !prevLink && defaultExpiryHours > 0
        ? new Date(Date.now() + defaultExpiryHours * 3600 * 1000).toISOString()
        : null;

    const resolvedIsOneTime =
      options?.isOneTime !== undefined ? options.isOneTime : (prevLink?.isOneTime || false);
    const resolvedMaxViews = resolvedIsOneTime
      ? 1
      : options?.maxViews === null || options?.maxViews === 0
      ? undefined
      : options?.maxViews !== undefined
      ? Math.max(1, Math.floor(Number(options.maxViews)))
      : prevLink?.maxViews;

    const shareLink: InvoiceShareLink = {
      token,
      enabled: options?.enabled !== undefined ? options.enabled : true,
      createdAt: prevLink?.createdAt || new Date().toISOString(),
      expiresAt:
        options?.expiresAt !== undefined
          ? options.expiresAt
          : prevLink
          ? prevLink.expiresAt || null
          : defaultExpiresAt,
      isOneTime: resolvedIsOneTime,
      maxViews: resolvedMaxViews,
      viewCount: options?.regenerateToken ? 0 : (prevLink?.viewCount || 0),
      lastViewedAt: options?.regenerateToken ? undefined : prevLink?.lastViewedAt,
      pinRequired:
        options?.pinRequired !== undefined
          ? options.pinRequired
          : prevLink
          ? !!prevLink.pinRequired
          : !!settings.webInvoiceRequirePinDefault,
      pinCode:
        options?.pinCode !== undefined
          ? (options.pinCode ? options.pinCode.trim() : undefined)
          : prevLink?.pinCode,
      allowPdfDownload:
        options?.allowPdfDownload !== undefined
          ? options.allowPdfDownload
          : prevLink
          ? prevLink.allowPdfDownload !== false
          : settings.webInvoiceAllowPdfDownload !== false,
      includeCustomerStatement:
        options?.includeCustomerStatement !== undefined
          ? options.includeCustomerStatement
          : prevLink
          ? prevLink.includeCustomerStatement !== false
          : true,
    };

    let updatedInvoice: Invoice;
    if (targetIdx !== -1) {
      const currentInvoice = invoices[targetIdx];
      updatedInvoice = {
        ...currentInvoice,
        shareLink,
        updatedAt: getCurrentJalaliDate(),
      };
      invoices[targetIdx] = updatedInvoice;
      this.saveInvoices(invoices);
    } else {
      const cust = customers[custIdx];
      const updatedCustomer: Customer = {
        ...cust,
        shareLink,
      };
      customers[custIdx] = updatedCustomer;
      this.saveCustomers(customers);
      updatedInvoice = {
        id: `cust-portal-${cust.id}`,
        invoiceNumber: 'صورتحساب',
        type: 'standard',
        customerId: cust.id,
        customerName: cust.name,
        customerPhone: cust.phone || '',
        customerAddress: cust.address || '',
        customerNationalId: cust.nationalId || '',
        date: cust.createdAt || getCurrentJalaliDate(),
        items: [],
        subtotal: 0,
        totalDiscount: 0,
        taxRate: 0,
        taxAmount: 0,
        finalTotal: 0,
        paidAmount: 0,
        paymentStatus: 'paid',
        paymentMethod: 'cash',
        notes: cust.notes || '',
        createdAt: cust.createdAt || getCurrentJalaliDate(),
        shareLink,
      };
    }

    // Call server API for centralized backend sync (authoritative token & audit log)
    try {
      const res = await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/share-link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...options,
          enabled: shareLink.enabled,
          expiresAt: shareLink.expiresAt,
          isOneTime: shareLink.isOneTime,
          maxViews: shareLink.maxViews ?? null,
          pinRequired: shareLink.pinRequired,
          pinCode: shareLink.pinCode || '',
          allowPdfDownload: shareLink.allowPdfDownload,
          includeCustomerStatement: shareLink.includeCustomerStatement,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.shareLink) {
          updatedInvoice.shareLink = json.shareLink;
          if (targetIdx !== -1) {
            invoices[targetIdx] = updatedInvoice;
            this.saveInvoices(invoices);
          } else if (custIdx !== -1) {
            customers[custIdx] = { ...customers[custIdx], shareLink: json.shareLink };
            this.saveCustomers(customers);
          }
        }
      }
    } catch {
      // Offline fallback: already saved locally and queued for server sync
    }

    this.notifyChange();
    const finalShareLink = updatedInvoice.shareLink || shareLink;
    const fullUrl = this.buildInvoicePublicUrl(finalShareLink.token, settings.webInvoiceCustomDomain);

    return {
      success: true,
      invoice: updatedInvoice,
      shareLink: finalShareLink,
      fullUrl,
      message: 'پیوند مشاهده آنلاین فاکتور با موفقیت ایجاد و تنظیم گردید.',
    };
  },

  async revokeShareLink(invoiceId: string): Promise<{ success: boolean; message?: string }> {
    const invoices = this.getInvoices();
    const customers = this.getCustomers();
    const isCustomerPortalId = invoiceId.startsWith('cust-portal-');
    const rawCustomerId = isCustomerPortalId ? invoiceId.replace('cust-portal-', '') : invoiceId;

    const targetIdx = invoices.findIndex((i) => i.id === invoiceId);
    const custIdx = targetIdx === -1 ? customers.findIndex((c) => c.id === rawCustomerId) : -1;

    if (targetIdx === -1 && custIdx === -1) {
      return { success: false, message: 'فاکتور یا مشتری مورد نظر یافت نشد.' };
    }

    if (targetIdx !== -1 && invoices[targetIdx].shareLink) {
      invoices[targetIdx].shareLink!.enabled = false;
      this.saveInvoices(invoices);
      this.notifyChange();
    } else if (custIdx !== -1 && customers[custIdx].shareLink) {
      customers[custIdx].shareLink!.enabled = false;
      this.saveCustomers(customers);
      this.notifyChange();
    }

    try {
      await apiFetch(`/api/invoices/${encodeURIComponent(invoiceId)}/share-link`, {
        method: 'DELETE',
      });
    } catch {}

    return { success: true, message: 'دسترسی به لینک آنلاین با موفقیت لغو و مسدود شد.' };
  },

  async fetchPublicInvoice(
    token: string,
    pin?: string,
    options?: { silentRefresh?: boolean }
  ): Promise<{
    success: boolean;
    invoice?: Invoice;
    settings?: StoreSettings;
    shareLink?: InvoiceShareLink;
    pinRequired?: boolean;
    isCustomerPortal?: boolean;
    code?: string;
    message?: string;
    storeName?: string;
    storeLogo?: string;
    invoiceNumber?: string;
    customerInvoices?: Invoice[];
    deposits?: PublicCustomerDeposit[];
    remittances?: PublicCustomerRemittance[];
    customerLedger?: PublicCustomerLedger;
  }> {
    try {
      const cleanToken = encodeURIComponent(token.trim());
      const headers: Record<string, string> = {};
      if (options?.silentRefresh) {
        headers['X-Invoice-Refresh'] = '1';
      }

      // Send PIN via POST JSON body so it never leaks into URL query strings or browser history
      let res: Response;
      if (pin && pin.trim().length > 0) {
        headers['Content-Type'] = 'application/json';
        res = await apiFetch(`/api/public/invoice/${cleanToken}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ pin: pin.trim() }),
        });
      } else {
        res = await apiFetch(`/api/public/invoice/${cleanToken}`, {
          method: 'GET',
          headers,
        });
      }

      const data = await res.json();
      return data;
    } catch {
      // Local fallback if running completely offline/client-only
      const localSettings = this.getSettings();
      if (localSettings.webInvoiceEnabled === false) {
        return {
          success: false,
          code: 'WEB_INVOICE_DISABLED',
          message: 'سرویس مشاهده آنلاین فاکتورها در حال حاضر غیرفعال است.',
        };
      }

      const localInvoices = this.getInvoices();
      const localCustomers = this.getCustomers();
      const foundInv = localInvoices.find((i) => i?.shareLink?.token === token);
      const foundCust = !foundInv ? localCustomers.find((c) => c?.shareLink?.token === token) : undefined;
      const match: Invoice | undefined = foundInv || (foundCust ? {
        id: `cust-portal-${foundCust.id}`,
        invoiceNumber: 'صورتحساب',
        type: 'standard',
        customerId: foundCust.id,
        customerName: foundCust.name,
        customerPhone: foundCust.phone || '',
        customerAddress: foundCust.address || '',
        customerNationalId: foundCust.nationalId || '',
        date: foundCust.createdAt || getCurrentJalaliDate(),
        items: [],
        subtotal: 0,
        totalDiscount: 0,
        taxRate: 0,
        taxAmount: 0,
        finalTotal: 0,
        paidAmount: 0,
        paymentStatus: 'paid',
        paymentMethod: 'cash',
        notes: foundCust.notes || '',
        createdAt: foundCust.createdAt || getCurrentJalaliDate(),
        shareLink: foundCust.shareLink,
      } : undefined);
      if (match && match.shareLink && match.shareLink.enabled) {
        if (match.shareLink.expiresAt) {
          const expTime = new Date(match.shareLink.expiresAt).getTime();
          if (!isNaN(expTime) && expTime < Date.now()) {
            return {
              success: false,
              code: 'LINK_EXPIRED',
              message: 'مهلت زمانی مشاهده این فاکتور به پایان رسیده است.',
            };
          }
        }
        if (match.shareLink.pinRequired && match.shareLink.pinCode) {
          if (!pin || pin.trim() !== match.shareLink.pinCode.trim()) {
            return {
              success: false,
              code: pin ? 'INVALID_PIN' : 'PIN_REQUIRED',
              pinRequired: true,
              message: pin
                ? 'پین‌کد وارد شده صحیح نمی‌باشد.'
                : 'مشاهده این فاکتور مستلزم ورود رمز عبور است.',
              storeName: localSettings.storeName,
              storeLogo: localSettings.logo,
              invoiceNumber: match.invoiceNumber,
            };
          }
        }

        const customerId = String(match.customerId || '').trim();
        const customerNameNorm = (match.customerName || '').trim().toLowerCase();
        const customerPhoneNorm = (match.customerPhone || '').replace(/[^0-9]/g, '');

        const isMatchCustomer = (cId?: string, cName?: string, cPhone?: string) => {
          const targetId = String(cId || '').trim();
          if (customerId && targetId) return targetId === customerId;
          if (customerPhoneNorm && cPhone) {
            const pClean = cPhone.replace(/[^0-9]/g, '');
            if (pClean && pClean.length >= 7 && pClean === customerPhoneNorm) return true;
          }
          if (customerNameNorm && cName && cName.trim().toLowerCase() === customerNameNorm) return true;
          return false;
        };

        const customerInvoices = localInvoices
          .filter((inv) => isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone))
          .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

        const localTxns = this.getCustomerTransactions();
        const directDeposits: PublicCustomerDeposit[] = localTxns
          .filter((tx) => isMatchCustomer(tx.customerId, tx.customerName))
          .map((tx) => ({
            id: tx.id,
            type: tx.type,
            amount: tx.amount,
            date: tx.date,
            title: tx.title || (tx.type === 'deposit' ? 'واریز وجه به حساب' : 'ثبت بدهی دستی'),
            paymentMethod: tx.paymentMethod,
            trackingNumber: tx.trackingNumber,
            bankName: tx.bankName,
            chequeDueDate: tx.chequeDueDate,
            invoiceNumber: tx.invoiceNumber,
            notes: tx.notes,
          }));

        const invoicePayments: PublicCustomerDeposit[] = [];
        localInvoices
          .filter((inv) => !inv.isProforma && isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone) && Number(inv.paidAmount) > 0)
          .forEach((inv) => {
            const historyList = Array.isArray(inv.paymentHistory)
              ? inv.paymentHistory.filter((p) => p && Number(p.amount) > 0)
              : [];
            if (historyList.length > 0) {
              let historySum = 0;
              historyList.forEach((rec, idx) => {
                const recAmount = Math.max(0, Number(rec.amount) || 0);
                historySum += recAmount;
                invoicePayments.push({
                  id: `inv-pay-${inv.id}-${rec.id || idx}`,
                  type: 'deposit' as const,
                  amount: recAmount,
                  date: rec.date || inv.paidDate || inv.date,
                  title: `دریافت وجه فاکتور ${inv.invoiceNumber}`,
                  paymentMethod: rec.paymentMethod || inv.paymentMethod,
                  trackingNumber: rec.trackingNumber || rec.chequeNumber,
                  bankName: rec.chequeName || (rec.notes ? 'حساب بانکی' : ''),
                  chequeDueDate: rec.chequeDueDate,
                  invoiceNumber: inv.invoiceNumber,
                  notes: rec.notes || '',
                });
              });
              const gap = Math.max(0, (Number(inv.paidAmount) || 0) - historySum);
              if (gap > 0.01) {
                invoicePayments.push({
                  id: `inv-pay-${inv.id}-legacy`,
                  type: 'deposit' as const,
                  amount: gap,
                  date: inv.paidDate || inv.date,
                  title: `پرداخت وجه فاکتور ${inv.invoiceNumber}`,
                  paymentMethod: inv.paymentMethod,
                  trackingNumber: inv.chequeNumber,
                  bankName: inv.chequeName || (inv.transferDescription ? 'حساب بانکی' : ''),
                  chequeDueDate: inv.chequeDueDate,
                  invoiceNumber: inv.invoiceNumber,
                  notes: inv.transferDescription || inv.notes,
                });
              }
            } else {
              invoicePayments.push({
                id: `inv-pay-${inv.id}`,
                type: 'deposit' as const,
                amount: Number(inv.paidAmount) || 0,
                date: inv.paidDate || inv.date,
                title: `پرداخت وجه فاکتور ${inv.invoiceNumber}`,
                paymentMethod: inv.paymentMethod,
                trackingNumber: inv.chequeNumber,
                bankName: inv.chequeName || (inv.transferDescription ? 'حساب بانکی' : ''),
                chequeDueDate: inv.chequeDueDate,
                invoiceNumber: inv.invoiceNumber,
                notes: inv.transferDescription || inv.notes,
              });
            }
          });

        const allDeposits = [...directDeposits, ...invoicePayments].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

        const exitSlipRemittances: PublicCustomerRemittance[] = localInvoices
          .filter((inv) => isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone) && inv.exitSlip && (inv.exitSlip.slipNumber || inv.exitSlip.isDelivered || inv.exitSlip.deliveredAt))
          .map((inv) => {
            const es = inv.exitSlip!;
            return {
              id: `es-${inv.id}`,
              remittanceNumber: es.slipNumber || `حواله-${inv.invoiceNumber}`,
              sourceType: 'invoice_exit_slip' as const,
              invoiceNumber: inv.invoiceNumber,
              invoiceId: inv.id,
              date: es.deliveredAt || inv.date,
              receiverName: es.receiverName || inv.customerName,
              receiverPhone: es.receiverPhone || inv.customerPhone,
              vehicleInfo: es.vehicleInfo,
              deliveredBy: es.deliveredBy,
              deliveryNotes: es.deliveryNotes,
              status: es.isDelivered ? ('delivered' as const) : ('dispatched' as const),
              statusTitle: es.isDelivered ? 'تحویل داده شده به مشتری' : 'صادر شده / در حال ارسال',
              items: (inv.items || []).map((it) => ({
                productName: it.productName || it.name || '',
                quantity: it.quantity,
                unit: it.unit || 'عدد',
              })),
            };
          });

        const localTransfers = this.getDirectTransfers();
        const directTransferRemittances: PublicCustomerRemittance[] = localTransfers
          .filter((trf) => isMatchCustomer(undefined, trf.receiverName, trf.receiverPhone))
          .map((trf) => ({
            id: `trf-${trf.id}`,
            remittanceNumber: trf.transferNumber || trf.id,
            sourceType: 'direct_transfer' as const,
            invoiceNumber: '',
            invoiceId: '',
            date: trf.dispatchedAt || trf.createdAt,
            receiverName: trf.receiverName,
            receiverPhone: trf.receiverPhone,
            vehicleInfo: trf.dispatchVehicleInfo,
            deliveredBy: trf.dispatchedBy,
            deliveryNotes: trf.dispatchNotes || trf.title,
            status: trf.status === 'returned' ? ('returned' as const) : ('dispatched' as const),
            statusTitle: trf.status === 'returned' ? 'عودت داده شده' : 'ارسال شده به مشتری/پروژه',
            items: (trf.items || []).map((it) => ({
              productName: it.productName || '',
              quantity: it.quantity,
              unit: it.unit || 'عدد',
            })),
          }));

        const allRemittances = [...exitSlipRemittances, ...directTransferRemittances].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

        const builtLedger = this.buildCustomerLedger(
          {
            id: match.customerId || 'cust-public',
            name: match.customerName,
            phone: match.customerPhone || '',
            address: match.customerAddress || '',
            nationalId: match.customerNationalId || '',
            createdAt: match.date,
          },
          localInvoices,
          localTxns,
          this.getPurchaseInvoices()
        );

        const nonProformas = customerInvoices.filter((inv) => !inv.isProforma);
        const totalPurchases = nonProformas.reduce((sum, inv) => sum + (inv.finalTotal || 0), 0);

        const customerLedger: PublicCustomerLedger = {
          customerName: match.customerName,
          customerPhone: match.customerPhone,
          customerAddress: match.customerAddress,
          customerNationalId: match.customerNationalId,
          totalInvoicesCount: customerInvoices.length,
          unpaidInvoicesCount: builtLedger.unpaidInvoicesCount,
          totalPurchases,
          totalDebit: builtLedger.totalDebit,
          totalPaid: builtLedger.totalCredit,
          totalCredit: builtLedger.totalCredit,
          balance: builtLedger.netBalance,
          balanceStatus: builtLedger.balanceStatus,
          entries: match.shareLink.includeCustomerStatement !== false
            ? builtLedger.entries.map((e) => ({
                id: e.id,
                date: e.date,
                documentNumber: e.documentNumber,
                documentType: e.documentType,
                documentTypeLabel: e.documentTypeLabel,
                description: e.description,
                debit: e.debit,
                credit: e.credit,
                balance: e.balance,
                balanceStatus: e.balanceStatus,
                paymentMethod: e.paymentMethod,
                trackingNumber: e.trackingNumber,
                notes: e.notes,
                invoiceId: e.rawInvoice?.id,
              }))
            : [],
        };

        return {
          success: true,
          invoice: match,
          settings: localSettings,
          shareLink: match.shareLink,
          customerInvoices,
          deposits: allDeposits,
          remittances: allRemittances,
          customerLedger,
        };
      }
      return {
        success: false,
        code: 'NETWORK_ERROR',
        message: 'عدم امکان اتصال به سرور جهت دریافت فاکتور.',
      };
    }
  },

  getPurchaseInvoices(): PurchaseInvoice[] {
    const data = localStorage.getItem(STORAGE_KEYS.PURCHASE_INVOICES);
    const tombstones = this.getDeletedTombstones();
    const purchDelSet = new Set(tombstones.purchaseInvoices || []);

    if (!data) {
      const clean = initialPurchaseInvoices.filter((p) => !purchDelSet.has(p.id));
      safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(clean));
      return clean;
    }
    try {
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed.filter((p: PurchaseInvoice) => !purchDelSet.has(p.id)) : [];
    } catch {
      return initialPurchaseInvoices.filter((p) => !purchDelSet.has(p.id));
    }
  },

  savePurchaseInvoices(purchaseInvoices: PurchaseInvoice[]) {
    const tombstones = this.getDeletedTombstones();
    const purchDelSet = new Set(tombstones.purchaseInvoices || []);
    const clean = purchaseInvoices.filter((p) => !purchDelSet.has(p.id));
    safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(clean));
    this.queuePushToServer({ purchaseInvoices: clean });
  },

  savePurchaseInvoice(invoice: PurchaseInvoice) {
    const invoices = this.getPurchaseInvoices();
    const idx = invoices.findIndex((i) => i.id === invoice.id);
    if (idx >= 0) {
      invoices[idx] = invoice;
    } else {
      invoices.unshift(invoice);
    }
    this.savePurchaseInvoices(invoices);
  },

  deletePurchaseInvoice(invoiceId: string) {
    const cleanId = String(invoiceId).trim();
    this.recordTombstone('purchaseInvoices', cleanId);

    const invoices = this.getPurchaseInvoices().filter((i) => i.id !== cleanId);
    this.savePurchaseInvoices(invoices);
    this.notifyChange();
  },

  getInboundReceipts(): InboundReceipt[] {
    const data = localStorage.getItem(STORAGE_KEYS.INBOUND_RECEIPTS);
    const tombstones = this.getDeletedTombstones();
    const inbDelSet = new Set(tombstones.inboundReceipts || []);

    if (!data) {
      const clean = initialInboundReceipts.filter((r) => !inbDelSet.has(r.id));
      safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(clean));
      return clean;
    }
    try {
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed.filter((r: InboundReceipt) => !inbDelSet.has(r.id)) : [];
    } catch {
      return initialInboundReceipts.filter((r) => !inbDelSet.has(r.id));
    }
  },

  saveInboundReceipts(inboundReceipts: InboundReceipt[]) {
    const tombstones = this.getDeletedTombstones();
    const inbDelSet = new Set(tombstones.inboundReceipts || []);
    const clean = inboundReceipts.filter((r) => !inbDelSet.has(r.id));
    safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(clean));
    this.queuePushToServer({ inboundReceipts: clean });
  },

  saveInboundReceipt(receipt: InboundReceipt) {
    const receipts = this.getInboundReceipts();
    const idx = receipts.findIndex((r) => r.id === receipt.id);
    if (idx >= 0) {
      receipts[idx] = receipt;
    } else {
      receipts.unshift(receipt);
    }
    this.saveInboundReceipts(receipts);
  },

  deleteInboundReceipt(receiptId: string) {
    const cleanId = String(receiptId).trim();
    this.recordTombstone('inboundReceipts', cleanId);

    const receipts = this.getInboundReceipts().filter((r) => r.id !== cleanId);
    this.saveInboundReceipts(receipts);
    this.notifyChange();
  },

  saveProduct(product: Product) {
    const products = this.getProducts();
    const otherProducts = products.filter((p) => p.id !== product.id);
    let toSave: Product = { ...product };

    // تعیین خودکار کد کالا بر اساس دسته‌بندی در صورت خالی بودن
    if (!toSave.code || !toSave.code.trim()) {
      toSave.code = generateNextProductCode(otherProducts, toSave.category, this.getCategories());
    }

    // تعیین خودکار بارکد کالا در صورت خالی بودن
    if (!toSave.barcode || !toSave.barcode.trim()) {
      toSave.barcode = generateProductBarcode(toSave.code, otherProducts);
    }

    // تعیین خودکار کد و بارکد برای تنوع‌ها در صورت وجود
    if (toSave.hasVariants && toSave.variants && toSave.variants.length > 0) {
      toSave.variants = toSave.variants.map((v, vIdx) => {
        const vCode = v.code && v.code.trim() ? v.code.trim() : generateVariantCode(toSave.code, vIdx + 1, v.name);
        const vBarcode = v.barcode && v.barcode.trim() ? v.barcode.trim() : generateVariantBarcode(toSave.code, vIdx + 1, otherProducts);
        return {
          ...v,
          code: vCode,
          barcode: vBarcode,
        };
      });
    }

    const idx = products.findIndex((p) => p.id === toSave.id);
    const existingProduct = idx >= 0 ? products[idx] : undefined;

    // ثبت خودکار تاریخچه تغییر قیمت خرید در طول زمان
    const existingHistory = Array.isArray(toSave.priceHistory)
      ? [...toSave.priceHistory]
      : Array.isArray(existingProduct?.priceHistory)
      ? [...existingProduct.priceHistory]
      : [];

    if (toSave.buyPrice > 0) {
      if (!existingProduct) {
        if (existingHistory.length === 0) {
          existingHistory.push({
            id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            date: toSave.updatedAt || getCurrentJalaliDate(),
            buyPrice: toSave.buyPrice,
            sellPrice: toSave.sellPrice,
            wholesalePrice: toSave.wholesalePrice,
            note: 'ثبت اولیه قیمت خرید کالا',
          });
        }
      } else if (existingProduct.buyPrice !== toSave.buyPrice) {
        // اگر تاریخچه قبلی خالی بود، قیمت قبلی را هم به عنوان نقطه شروع ثبت کن
        if (existingHistory.length === 0 && existingProduct.buyPrice > 0) {
          existingHistory.push({
            id: `ph-prev-${Date.now()}`,
            date: existingProduct.updatedAt || getCurrentJalaliDate(),
            buyPrice: existingProduct.buyPrice,
            sellPrice: existingProduct.sellPrice,
            wholesalePrice: existingProduct.wholesalePrice,
            note: 'قیمت خرید قبلی',
          });
        }
        existingHistory.push({
          id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          date: getCurrentJalaliDate(),
          buyPrice: toSave.buyPrice,
          sellPrice: toSave.sellPrice,
          wholesalePrice: toSave.wholesalePrice,
          note: 'ویرایش و بروزرسانی قیمت خرید کالا',
        });
      }
    }
    toSave.priceHistory = existingHistory;

    if (idx >= 0) {
      products[idx] = toSave;
    } else {
      products.push(toSave);
    }
    this.saveProducts(products);
  },

  adjustStock(
    productId: string,
    type: StockMovementType,
    quantity: number,
    note?: string,
    referenceInvoice?: string,
    variantId?: string,
    variantName?: string
  ): boolean {
    const absQuantity = Math.abs(Number(quantity) || 0);
    if (absQuantity === 0) return false;

    const products = this.getProducts();
    const prod = products.find((p) => p.id === productId);
    if (!prod) return false;

    const isAdding = type === 'purchase' || type === 'return' || (type === 'adjustment' && quantity > 0);
    const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
    const today = getCurrentJalaliDate();

    let newStock = Number(prod.stock) || 0;
    let actualDelta = 0;
    let matchedVariantId: string | undefined;
    let matchedVariantName: string | undefined;

    if (hasVariants && prod.variants) {
      let targetIdx = variantId ? prod.variants.findIndex((v) => v.id === variantId) : -1;
      if (targetIdx === -1 && !variantId && prod.variants.length === 1) {
        targetIdx = 0;
      }
      if (targetIdx === -1 && variantName && variantName.trim()) {
        const normalized = variantName.trim().toLowerCase();
        targetIdx = prod.variants.findIndex((v) => String(v.name || '').trim().toLowerCase() === normalized);
      }
      if (targetIdx === -1) {
        // Variant product without matching variantId/variantName: notify caller/UI instead of silent desync
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('sepehr-toast', {
              detail: { message: `⚠️ تنوع کالای «${prod.name}» مشخص یا یافت نشد و موجودی تغییر نکرد.` },
            })
          );
        }
        return false;
      }
      const targetVariant = prod.variants[targetIdx];
      const oldVStock = Number(targetVariant.stock) || 0;
      const newVStock = isAdding ? oldVStock + absQuantity : Math.max(0, oldVStock - absQuantity);
      actualDelta = newVStock - oldVStock;
      matchedVariantId = targetVariant.id;
      matchedVariantName = targetVariant.name;

      prod.variants = prod.variants.map((v, idx) =>
        idx === targetIdx ? { ...v, stock: newVStock } : v
      );
      newStock = prod.variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
    } else {
      const oldStock = Number(prod.stock) || 0;
      newStock = isAdding ? oldStock + absQuantity : Math.max(0, oldStock - absQuantity);
      actualDelta = newStock - oldStock;
    }

    prod.stock = newStock;
    prod.updatedAt = today;
    this.saveProducts(products);

    if (actualDelta !== 0) {
      const movements = this.getMovements();
      const newMovement: StockMovement = {
        id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: prod.id,
        productName: matchedVariantName ? `${prod.name} (${matchedVariantName})` : prod.name,
        variantId: matchedVariantId,
        variantName: matchedVariantName,
        type,
        quantity: actualDelta,
        remainingStock: newStock,
        date: today,
        note:
          note ||
          `${actualDelta > 0 ? 'ورود به انبار' : 'خروج از انبار'}${
            matchedVariantName ? ` [تنوع: ${matchedVariantName}]` : ''
          }`,
        invoiceId: referenceInvoice,
      };
      this.saveMovements([newMovement, ...movements]);
    }

    this.notifyChange();
    return true;
  },

  getMovements(): StockMovement[] {
    const data = localStorage.getItem(STORAGE_KEYS.MOVEMENTS);
    if (!data) {
      safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(initialMovements));
      return initialMovements;
    }
    try {
      return JSON.parse(data);
    } catch {
      return initialMovements;
    }
  },

  saveMovements(movements: StockMovement[]) {
    safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(movements));
    this.queuePushToServer({ movements });
  },

  getSettings(): StoreSettings {
    const data = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!data) {
      safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(initialSettings));
      return initialSettings;
    }
    try {
      const parsed = JSON.parse(data);
      const merged = { ...initialSettings, ...parsed };
      if (!Array.isArray(merged.warehouses) || merged.warehouses.length === 0) {
        merged.warehouses = initialSettings.warehouses;
        merged.defaultWarehouseId = initialSettings.defaultWarehouseId || 'wh-1';
      }
      if (!merged.originWarehouseName) {
        merged.originWarehouseName = initialSettings.originWarehouseName || 'انبار مرکزی سپهر';
      }
      if (!merged.originWarehouseCode) {
        merged.originWarehouseCode = initialSettings.originWarehouseCode || 'WH-01';
      }
      if (!merged.originWarehouseAddress) {
        merged.originWarehouseAddress = initialSettings.originWarehouseAddress || 'تهران، جاده مخصوص، کیلومتر ۱۲، خیابان بهار، سوله شماره ۴';
      }
      if (!merged.originWarehousePhone) {
        merged.originWarehousePhone = initialSettings.originWarehousePhone || '۰۲۱-۵۵۴۴۳۳۲۲';
      }
      if (!merged.originWarehouseManager) {
        merged.originWarehouseManager = initialSettings.originWarehouseManager || 'مرتضی اکبری (انباردار مرکزی)';
      }
      if (!merged.pdfInvoiceQuality) {
        merged.pdfInvoiceQuality = 'standard';
      }
      if (!merged.pdfExitSlipQuality) {
        merged.pdfExitSlipQuality = 'high';
      }
      if (merged.enableSimpleExitSlipTemplate === undefined) {
        merged.enableSimpleExitSlipTemplate = true;
      }
      if (!merged.defaultExitSlipTemplate) {
        merged.defaultExitSlipTemplate = 'standard';
      }
      if (merged.officialTaxPercent === undefined) {
        merged.officialTaxPercent = merged.taxPercent !== undefined ? merged.taxPercent : 10;
      }
      if (merged.autoApplyOfficialTax === undefined) {
        merged.autoApplyOfficialTax = true;
      }
      if (!merged.telegramApiUrl) {
        merged.telegramApiUrl = 'https://api.telegram.org';
      }
      merged.printLayout = {
        ...DEFAULT_PRINT_LAYOUT,
        ...(merged.printLayout || {}),
      };
      return merged;
    } catch {
      return initialSettings;
    }
  },

  saveSettings(settings: StoreSettings) {
    this._lastLocalSettingsSaveTime = Date.now();
    const existing = this.getSettings();
    const merged: StoreSettings = {
      ...existing,
      ...settings,
      updatedAt: new Date().toISOString(),
    };
    if (merged.pdfSyncQuality && merged.pdfInvoiceQuality) {
      merged.pdfExitSlipQuality = merged.pdfInvoiceQuality;
    }
    if (Array.isArray(settings.warehouses)) {
      merged.warehouses = settings.warehouses;
    }
    safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(merged));
    this.notifyChange();
    this.pushToServer({ settings: merged });
  },

  // -------------------------------------------------------------
  // PRINT & PDF EXPORT PREFERENCES PERSISTENCE
  // ماندگاری آخرین وضعیت تنظیمات چاپ و خروجی PDF در فاکتورها و حواله‌های خروج
  // -------------------------------------------------------------
  getInvoicePrintPreferences(): InvoicePrintPreferences {
    const settings = this.getSettings();
    let template: 'standard' | 'official' | 'thermal' | 'simple' = settings.defaultTemplate || 'standard';
    let pageSize: 'a4' | 'a5' = settings.printLayout?.defaultPageSize || 'a4';
    let orientation: 'portrait' | 'landscape' = settings.printLayout?.defaultOrientation || 'portrait';

    try {
      const raw = localStorage.getItem(STORAGE_KEYS.INVOICE_PRINT_PREFERENCES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.template) template = parsed.template;
          if (parsed.pageSize) pageSize = parsed.pageSize;
          if (parsed.orientation) orientation = parsed.orientation;
        }
      } else {
        const legTpl = localStorage.getItem('sepehr_last_view_template');
        if (legTpl === 'standard' || legTpl === 'official' || legTpl === 'thermal' || legTpl === 'simple') {
          template = legTpl;
        }
        const legSize = localStorage.getItem('invoice_paper_size');
        if (legSize === 'a4' || legSize === 'a5') pageSize = legSize;
        const legOrient = localStorage.getItem('invoice_orientation');
        if (legOrient === 'portrait' || legOrient === 'landscape') orientation = legOrient;
      }
    } catch {}

    return { template, pageSize, orientation };
  },

  saveInvoicePrintPreferences(prefs: Partial<InvoicePrintPreferences>): void {
    try {
      const current = this.getInvoicePrintPreferences();
      const updated: InvoicePrintPreferences = { ...current, ...prefs };
      safeLocalStorageSet(STORAGE_KEYS.INVOICE_PRINT_PREFERENCES, JSON.stringify(updated));
      if (prefs.template) safeLocalStorageSet('sepehr_last_view_template', prefs.template);
      if (prefs.pageSize) safeLocalStorageSet('invoice_paper_size', prefs.pageSize);
      if (prefs.orientation) safeLocalStorageSet('invoice_orientation', prefs.orientation);
    } catch (e) {
      console.warn('Failed to save invoice print preferences:', e);
    }
  },

  getExitSlipPrintPreferences(): ExitSlipPrintPreferences {
    const settings = this.getSettings();
    let template: 'standard' | 'simple' = settings.defaultExitSlipTemplate || 'standard';
    let pageSize: 'a4' | 'a5' = settings.printLayout?.defaultPageSize || 'a4';
    let orientation: 'portrait' | 'landscape' = settings.printLayout?.defaultOrientation || 'portrait';
    let printLayout: PrintLayoutSettings = {
      ...DEFAULT_PRINT_LAYOUT,
      ...(settings.printLayout || {}),
    };

    try {
      const raw = localStorage.getItem(STORAGE_KEYS.EXIT_SLIP_PRINT_PREFERENCES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.template) template = parsed.template;
          if (parsed.pageSize) pageSize = parsed.pageSize;
          if (parsed.orientation) orientation = parsed.orientation;
          if (parsed.printLayout) printLayout = { ...DEFAULT_PRINT_LAYOUT, ...parsed.printLayout };
        }
      } else {
        const legTpl = localStorage.getItem('exit_slip_template');
        if (legTpl === 'standard' || legTpl === 'simple') template = legTpl;
        const legSize = localStorage.getItem('exit_slip_paper_size');
        if (legSize === 'a4' || legSize === 'a5') pageSize = legSize;
        const legOrient = localStorage.getItem('exit_slip_orientation');
        if (legOrient === 'portrait' || legOrient === 'landscape') orientation = legOrient;
        const legLayout = localStorage.getItem('exit_slip_print_layout');
        if (legLayout) {
          try {
            printLayout = { ...DEFAULT_PRINT_LAYOUT, ...JSON.parse(legLayout) };
          } catch {}
        }
      }
    } catch {}

    return { template, pageSize, orientation, printLayout };
  },

  saveExitSlipPrintPreferences(prefs: Partial<ExitSlipPrintPreferences>): void {
    try {
      const current = this.getExitSlipPrintPreferences();
      const updated: ExitSlipPrintPreferences = { ...current, ...prefs };
      safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_PRINT_PREFERENCES, JSON.stringify(updated));
      if (prefs.template) safeLocalStorageSet('exit_slip_template', prefs.template);
      if (prefs.pageSize) safeLocalStorageSet('exit_slip_paper_size', prefs.pageSize);
      if (prefs.orientation) safeLocalStorageSet('exit_slip_orientation', prefs.orientation);
      if (prefs.printLayout) safeLocalStorageSet('exit_slip_print_layout', JSON.stringify(prefs.printLayout));
    } catch (e) {
      console.warn('Failed to save exit slip print preferences:', e);
    }
  },

  getExportModalPreferences(): ExportModalPreferences {
    let pdfOrientation: 'landscape' | 'portrait' = 'landscape';
    let activePreviewTab: 'items' | 'invoices' | 'slips' = 'items';
    let docTypeFilter: 'all' | 'regular' | 'proforma' = 'all';
    let deliveryFilter: 'all' | 'delivered' | 'pending' = 'all';
    let reportType: 'exit_slips' | 'invoices' = 'exit_slips';
    let itemTypeFilter: 'all' | 'products' | 'services' = 'all';
    let selectedItemFilter: string = 'all';

    try {
      const raw = localStorage.getItem(STORAGE_KEYS.EXPORT_MODAL_PREFERENCES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (parsed.pdfOrientation) pdfOrientation = parsed.pdfOrientation;
          if (parsed.activePreviewTab) activePreviewTab = parsed.activePreviewTab;
          if (parsed.docTypeFilter) docTypeFilter = parsed.docTypeFilter;
          if (parsed.deliveryFilter) deliveryFilter = parsed.deliveryFilter;
          if (parsed.reportType) reportType = parsed.reportType;
          if (parsed.itemTypeFilter) itemTypeFilter = parsed.itemTypeFilter;
          if (parsed.selectedItemFilter) selectedItemFilter = parsed.selectedItemFilter;
        }
      }
    } catch {}

    return { pdfOrientation, activePreviewTab, docTypeFilter, deliveryFilter, reportType, itemTypeFilter, selectedItemFilter };
  },

  saveExportModalPreferences(prefs: Partial<ExportModalPreferences>): void {
    try {
      const current = this.getExportModalPreferences();
      const updated: ExportModalPreferences = { ...current, ...prefs };
      safeLocalStorageSet(STORAGE_KEYS.EXPORT_MODAL_PREFERENCES, JSON.stringify(updated));
    } catch (e) {
      console.warn('Failed to save export modal preferences:', e);
    }
  },

  getUsers(): AppUser[] {
    const data = localStorage.getItem(STORAGE_KEYS.USERS);
    const tombstones = this.getDeletedTombstones();
    const userDelSet = new Set(tombstones.users || []);

    const sanitizeInitial = () =>
      initialUsers
        .filter((u) => !userDelSet.has(u.id))
        .map(({ password: _p, pin: _pin, ...u }) => ({ ...u, hasPassword: true }));

    const hasActiveUserSession = Boolean(localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID));
    if (!data) {
      if (!hasActiveUserSession) return [];
      const clean = sanitizeInitial();
      safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(clean));
      return clean;
    }
    try {
      const users: AppUser[] = JSON.parse(data);
      if (!Array.isArray(users) || users.length === 0) {
        if (!hasActiveUserSession) return [];
        const clean = sanitizeInitial();
        safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(clean));
        return clean;
      }
      // Ensure all users have valid unique IDs and exclude deleted users
      // IMPORTANT: Never fabricate default passwords or push to server from a read getter!
      const seenIds = new Set<string>();
      let needsLocalRepair = false;
      const sanitized: AppUser[] = users
        .filter((u) => !userDelSet.has(u.id))
        .map((u, idx): AppUser => {
        let validId = u.id && u.id.trim() ? u.id.trim() : `user-migrated-${idx}-${Date.now()}`;
        if (seenIds.has(validId)) {
          validId = `${validId}-${idx}`;
          needsLocalRepair = true;
        }
        if (!u.id) {
          needsLocalRepair = true;
        }
        seenIds.add(validId);
        const normalizedPerms = normalizeUserPermissions(u.role, u.permissions);
        if (
          !u.permissions ||
          u.permissions.canCreatePurchaseInvoice === undefined ||
          u.permissions.canViewPurchaseInvoices === undefined ||
          u.permissions.canSettleInvoices === undefined ||
          u.permissions.canViewPayments === undefined ||
          (u.role === 'accountant' && (u.permissions.canCreatePurchaseInvoice || u.permissions.canCreateInvoice))
        ) {
          needsLocalRepair = true;
        }
        const { password: _rawPass, pin: _rawPin, ...restUser } = u;
        if (_rawPass || _rawPin) {
          needsLocalRepair = true;
        }
        return {
          ...restUser,
          id: validId,
          fullName: u.fullName || u.name || u.username,
          name: u.fullName || u.name || u.username,
          hasPassword: Boolean(u.hasPassword || _rawPass || _rawPin),
          permissions: normalizedPerms,
        };
      });

      if (needsLocalRepair) {
        safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(sanitized));
      }
      return sanitized;
    } catch {
      return initialUsers.filter((u) => !userDelSet.has(u.id)).map(({ password: _p, pin: _pin, ...u }) => ({
        ...u,
        hasPassword: true,
      }));
    }
  },

  saveUsers(users: AppUser[]) {
    // Store sanitized users (no plaintext password/pin) locally so secrets never linger or get re-pushed
    const sanitizedLocal: AppUser[] = users.map((u) => {
      const { password, pin, ...safe } = u;
      return {
        ...safe,
        hasPassword: Boolean(u.hasPassword || password || pin),
      };
    });
    safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(sanitizedLocal));
    // Push payload containing ONLY the explicitly edited password/pin (if any) to the server for scrypt hashing
    this.pushToServer({ users });
  },

  getActiveUser(): AppUser {
    const users = this.getUsers();
    const activeUserId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
    if (activeUserId) {
      const found = users.find((u) => u.id === activeUserId && u.isActive);
      if (found) return found;
    }
    // Default fallback without mutating CURRENT_USER_ID (never force a session on read)
    const admin = users.find((u) => u.role === 'admin' && u.isActive) || users.find((u) => u.isActive) || users[0];
    if (admin) {
      return admin;
    }
    return initialUsers[0];
  },

  // Returns the currently logged in user if an explicit session exists, or null
  getLoggedInUser(): AppUser | null {
    const users = this.getUsers();
    const activeUserId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
    if (activeUserId) {
      const found = users.find((u) => u.id === activeUserId && u.isActive);
      if (found) return found;
    }
    return null;
  },

  getUserMessages(): UserMessage[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.USER_MESSAGES);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveUserMessages(messages: UserMessage[]): void {
    safeLocalStorageSet(STORAGE_KEYS.USER_MESSAGES, JSON.stringify(Array.isArray(messages) ? messages : []));
    this.notifyChange();
  },

  getMessageRecipients(): MessageRecipientOption[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.MESSAGE_RECIPIENTS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveMessageRecipients(recipients: MessageRecipientOption[]): void {
    safeLocalStorageSet(STORAGE_KEYS.MESSAGE_RECIPIENTS, JSON.stringify(Array.isArray(recipients) ? recipients : []));
    this.notifyChange();
  },

  logout(): void {
    this._sessionEpoch += 1;
    this._lastServerRevision = 0;
    this._lastServerChecksum = '';
    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
      this._pushTimer = null;
    }
    this._pendingPushPayload = {};
    localStorage.removeItem(STORAGE_KEYS.CURRENT_USER_ID);
    localStorage.removeItem(STORAGE_KEYS.USERS);
    localStorage.removeItem(STORAGE_KEYS.ACTIVITY_LOGS);
    localStorage.removeItem(STORAGE_KEYS.USER_MESSAGES);
    localStorage.removeItem(STORAGE_KEYS.MESSAGE_RECIPIENTS);
    localStorage.removeItem(STORAGE_KEYS.PURCHASE_INVOICES);
    localStorage.removeItem(STORAGE_KEYS.INVOICES);
    localStorage.removeItem(STORAGE_KEYS.CUSTOMERS);
    localStorage.removeItem(STORAGE_KEYS.CUSTOMER_TRANSACTIONS);
    localStorage.removeItem(STORAGE_KEYS.PRODUCTS);
    localStorage.removeItem(STORAGE_KEYS.INBOUND_RECEIPTS);
    localStorage.removeItem(STORAGE_KEYS.DIRECT_TRANSFERS);
    localStorage.removeItem(STORAGE_KEYS.MOVEMENTS);
    localStorage.removeItem(STORAGE_KEYS.EXIT_SLIP_LOGS);
    localStorage.removeItem(STORAGE_KEYS.SAVED_VEHICLES);
    localStorage.removeItem(STORAGE_KEYS.CATEGORIES);
    localStorage.removeItem(STORAGE_KEYS.TOMBSTONES);
    localStorage.removeItem(STORAGE_KEYS.DELETED_INVOICES);
    try {
      const rawSettings = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      if (rawSettings) {
        const parsed = JSON.parse(rawSettings);
        if (parsed && typeof parsed === 'object') {
          delete parsed.telegramBotToken;
          delete parsed.aiApiKey;
          delete parsed.aiProfiles;
          delete parsed.updatedAt;
          safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(parsed));
        }
      }
    } catch {}
  },

  setActiveUserId(userId: string): AppUser {
    const users = this.getUsers();
    const found = users.find((u) => u.id === userId && u.isActive);
    if (found) {
      const prevActiveId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
      if (prevActiveId !== found.id) {
        this._sessionEpoch += 1;
      }
      safeLocalStorageSet(STORAGE_KEYS.CURRENT_USER_ID, found.id);
      return found;
    }
    // Never silently fall back to a stale previous user ID
    return this.getActiveUser();
  },

  getCurrentUser(): AppUser {
    return this.getActiveUser();
  },

  setCurrentUser(userOrId: AppUser | string): AppUser {
    if (typeof userOrId === 'string') {
      return this.setActiveUserId(userOrId);
    }
    const { password: _rawPass, pin: _rawPin, ...safeUser } = userOrId;
    const sanitizedUser: AppUser = {
      ...safeUser,
      fullName: safeUser.fullName || safeUser.name || safeUser.username,
      name: safeUser.fullName || safeUser.name || safeUser.username,
      hasPassword: Boolean(safeUser.hasPassword || _rawPass || _rawPin),
      permissions: normalizeUserPermissions(safeUser.role, safeUser.permissions),
    };
    const prevActiveId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
    if (prevActiveId !== sanitizedUser.id) {
      this._sessionEpoch += 1;
      // When switching to a different user, replace cached USERS so no stale previous-user entry remains
      safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify([sanitizedUser]));
    } else {
      const existingUsers = this.getUsers();
      const idx = existingUsers.findIndex((u) => u.id === sanitizedUser.id);
      const nextUsers =
        idx >= 0
          ? existingUsers.map((u, i) => (i === idx ? sanitizedUser : u))
          : [...existingUsers, sanitizedUser];
      safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(nextUsers));
    }
    safeLocalStorageSet(STORAGE_KEYS.CURRENT_USER_ID, sanitizedUser.id);
    return sanitizedUser;
  },

  addUser(userData: Omit<AppUser, 'id' | 'createdAt'>): AppUser {
    const users = this.getUsers();
    const cleanFullName = (userData.fullName || userData.name || userData.username).trim();
    const cleanUsername = String(userData.username || '').trim().toLowerCase();
    const newUser: AppUser = {
      ...userData,
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      username: cleanUsername,
      fullName: cleanFullName,
      name: cleanFullName,
      permissions: normalizeUserPermissions(userData.role, userData.permissions),
      createdAt: getCurrentJalaliDate(),
    };
    users.push(newUser);
    this.saveUsers(users);
    return newUser;
  },

  updateUser(updated: AppUser): void {
    const users = this.getUsers();
    const idx = users.findIndex((u) => u.id === updated.id);
    if (idx !== -1) {
      const prev = users[idx];
      const cleanFullName = (updated.fullName || updated.name || prev.fullName || prev.username).trim();
      const cleanUsername = String(updated.username || prev.username || '').trim().toLowerCase();
      users[idx] = {
        ...prev,
        ...updated,
        username: cleanUsername,
        fullName: cleanFullName,
        name: cleanFullName,
        createdAt: updated.createdAt || prev.createdAt,
        lastLogin: updated.lastLogin ?? prev.lastLogin,
        permissions: normalizeUserPermissions(updated.role, updated.permissions),
      };
      this.saveUsers(users);
    }
  },

  deleteUser(userId: string): { success: boolean; message?: string } {
    const users = this.getUsers();
    const target = users.find((u) => u.id === userId);
    if (!target) {
      return { success: false, message: 'کاربر مورد نظر یافت نشد.' };
    }
    // Prevent deleting the only active full admin
    const adminCount = users.filter((u) => u.role === 'admin' && u.isActive !== false).length;
    if (target.role === 'admin' && target.isActive !== false && adminCount <= 1) {
      return { success: false, message: 'حداقل یک کاربر مدیر کل فعال باید در سیستم باقی بماند.' };
    }

    const cleanId = String(userId).trim();
    this.recordTombstone('users', cleanId);

    const filtered = users.filter((u) => u.id !== cleanId);
    this.saveUsers(filtered);

    // If current active user was deleted, reset to another user
    const currentActiveId = localStorage.getItem(STORAGE_KEYS.CURRENT_USER_ID);
    if (currentActiveId === cleanId) {
      const nextUser = filtered.find((u) => u.isActive) || filtered[0];
      if (nextUser) {
        safeLocalStorageSet(STORAGE_KEYS.CURRENT_USER_ID, nextUser.id);
      }
    }
    this.notifyChange();
    return { success: true };
  },

  // EXIT SLIP (حواله خروج از انبار) METHODS
  // توجه بسیار مهم: پیش‌فاکتورها به هیچ عنوان حواله خروج انبار ندارند!
  getExitSlipLogs(): Record<string, ExitSlipData> {
    const data = localStorage.getItem(STORAGE_KEYS.EXIT_SLIP_LOGS);
    if (!data) return {};
    try {
      const parsed = JSON.parse(data);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {};
      }
      // پاکسازی خودکار: پیش‌فاکتورها نباید در لیست یا لاگ حواله خروج باشند
      const invoices = this.getInvoices();
      const proformaIds = new Set(invoices.filter((i) => i.isProforma).map((i) => i.id));
      if (proformaIds.size > 0) {
        let hasProforma = false;
        const cleaned: Record<string, ExitSlipData> = {};
        for (const [key, val] of Object.entries(parsed)) {
          if (proformaIds.has(key)) {
            hasProforma = true;
          } else {
            cleaned[key] = val as ExitSlipData;
          }
        }
        if (hasProforma) {
          safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(cleaned));
        }
        return cleaned;
      }
      return parsed;
    } catch {
      return {};
    }
  },

  saveExitSlipLogs(logs: Record<string, ExitSlipData>, skipServerPush = false) {
    const safeLogs = (logs && typeof logs === 'object' && !Array.isArray(logs)) ? logs : {};
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(safeLogs));
    this._lastLocalExitSlipSaveTime = Date.now();
    if (!skipServerPush) {
      this.pushToServer({ exitSlipLogs: safeLogs });
    }
    this.notifyChange();
  },

  // ----------------------------------------------------
  // شماره‌گذاری ترتیبی و منظم اسناد و حواله‌ها (بدون رندوم)
  // ----------------------------------------------------

  getNextInvoiceNumber(isProforma = false): string {
    const invoices = this.getInvoices();
    return generateNextInvoiceNumber(invoices, isProforma);
  },

  getNextExitSlipNumber(): string {
    const logs = this.getExitSlipLogs();
    const products = this.getProducts();
    const invoices = this.getInvoices().filter((i) => !i.isProforma && !isPureServiceInvoice(i, products));
    return generateNextExitSlipNumber(logs, invoices);
  },

  getOrAssignExitSlipNumber(invoiceId: string, _invoiceNumber?: string): string {
    const invoices = this.getInvoices();
    const targetInv = invoices.find((i) => i.id === invoiceId);
    const products = this.getProducts();

    // برای پیش‌فاکتورها و همچنین ثبت خدمات (فاکتورهای صرفاً خدماتی فاقد کالای فیزیکی)، به هیچ عنوان حواله خروج تولید نمی‌شود
    if (!targetInv || targetInv.isProforma || isPureServiceInvoice(targetInv, products)) {
      const logs = this.getExitSlipLogs();
      if (logs[invoiceId]) {
        this.deleteExitSlipLog(invoiceId);
      }
      return '';
    }

    const logs = this.getExitSlipLogs();
    const current = logs[invoiceId];
    const resolvedNum = current?.slipNumber || targetInv.exitSlip?.slipNumber || this.getNextExitSlipNumber();
    if (current?.slipNumber && targetInv.exitSlip?.slipNumber === current.slipNumber) {
      return current.slipNumber;
    }
    const updated: ExitSlipData = {
      ...(targetInv.exitSlip || {}),
      ...(current || {
        invoiceId,
        printCount: 0,
        history: [],
      }),
      invoiceId,
      slipNumber: resolvedNum,
    };
    logs[invoiceId] = updated;
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(logs));
    this._lastLocalExitSlipSaveTime = Date.now();

    const updatedInvoices = invoices.map((inv) =>
      inv.id === invoiceId ? { ...inv, exitSlip: updated } : inv
    );
    safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(updatedInvoices));

    this.pushToServer({ exitSlipLogs: logs, invoices: updatedInvoices });
    this.notifyChange();
    return resolvedNum;
  },

  deleteExitSlipLog(invoiceId: string) {
    const logs = this.getExitSlipLogs();
    if (logs[invoiceId]) {
      delete logs[invoiceId];
      this.saveExitSlipLogs(logs);
    }
  },

  getNextInboundReceiptNumber(): string {
    const receipts = this.getInboundReceipts();
    return generateNextInboundReceiptNumber(receipts);
  },

  getNextPurchaseInvoiceNumber(): string {
    const purchases = this.getPurchaseInvoices();
    return generateNextPurchaseInvoiceNumber(purchases);
  },

  getNextTransferNumber(): string {
    const transfers = this.getDirectTransfers();
    return generateNextTransferNumber(transfers);
  },

  getExitSlipLog(invoiceId: string): ExitSlipData {
    const invoices = this.getInvoices();
    const targetInv = invoices.find((i) => i.id === invoiceId);
    if (targetInv?.isProforma) {
      return {
        invoiceId,
        printCount: 0,
        history: [],
      };
    }
    const logs = this.getExitSlipLogs();
    return logs[invoiceId] || {
      invoiceId,
      printCount: 0,
      history: [],
    };
  },

  recordExitSlipPrint(
    invoiceId: string, 
    printedBy: string, 
    printedAt?: string,
    fallbackData?: Partial<ExitSlipData>
  ): ExitSlipData {
    const invoices = this.getInvoices();
    const targetInv = invoices.find((i) => i.id === invoiceId);
    if (targetInv?.isProforma) {
      return (fallbackData as ExitSlipData) || { invoiceId, printCount: 0, history: [] };
    }

    const logs = this.getExitSlipLogs();
    const current = logs[invoiceId] || targetInv?.exitSlip || fallbackData || {
      invoiceId,
      printCount: 0,
      history: [],
    };
    const timestamp = printedAt || `${getCurrentJalaliDate()} - ساعت ${getCurrentJalaliTime()}`;
    const newRecord: ExitSlipPrintRecord = {
      printedAt: timestamp,
      printedBy: printedBy || 'انباردار',
    };
    const updated: ExitSlipData = {
      ...fallbackData,
      ...current,
      invoiceId,
      slipNumber: current.slipNumber || fallbackData?.slipNumber || this.getNextExitSlipNumber(),
      printCount: (current.printCount || fallbackData?.printCount || 0) + 1,
      lastPrintedAt: timestamp,
      lastPrintedBy: printedBy || 'انباردار',
      history: [newRecord, ...(current.history || fallbackData?.history || [])],
    };

    // Explicitly guarantee delivery details are never wiped
    if (fallbackData?.receiverName && !updated.receiverName) updated.receiverName = fallbackData.receiverName;
    if (fallbackData?.receiverPhone && !updated.receiverPhone) updated.receiverPhone = fallbackData.receiverPhone;
    if (fallbackData?.vehicleInfo && !updated.vehicleInfo) updated.vehicleInfo = fallbackData.vehicleInfo;
    if (fallbackData?.deliveryNotes && !updated.deliveryNotes) updated.deliveryNotes = fallbackData.deliveryNotes;
    if (fallbackData?.isDelivered !== undefined && updated.isDelivered === undefined) updated.isDelivered = fallbackData.isDelivered;
    if (fallbackData?.deliveryStatus && !updated.deliveryStatus) updated.deliveryStatus = fallbackData.deliveryStatus;
    if (Array.isArray(fallbackData?.deliveryBatches) && fallbackData.deliveryBatches.length > 0 && (!Array.isArray(updated.deliveryBatches) || updated.deliveryBatches.length === 0)) {
      updated.deliveryBatches = fallbackData.deliveryBatches;
    }
    if (fallbackData?.deliveredAt && !updated.deliveredAt) updated.deliveredAt = fallbackData.deliveredAt;
    if (fallbackData?.deliveredBy && !updated.deliveredBy) updated.deliveredBy = fallbackData.deliveredBy;

    logs[invoiceId] = updated;
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(logs));
    this._lastLocalExitSlipSaveTime = Date.now();
    if (targetInv) {
      targetInv.exitSlip = updated;
      safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(invoices));
      this.pushToServer({ exitSlipLogs: logs, invoices });
    } else {
      this.pushToServer({ exitSlipLogs: logs });
    }
    this.notifyChange();
    return updated;
  },

  updateExitSlipDelivery(
    invoiceId: string,
    deliveryData: {
      isDelivered: boolean;
      deliveredAt?: string;
      deliveredBy?: string;
      receiverName?: string;
      receiverPhone?: string;
      vehicleInfo?: string;
      deliveryNotes?: string;
      slipNumber?: string;
      deliveryMode?: 'full_remaining' | 'partial' | 'update_info' | 'reset';
      batchItems?: Array<{ itemKey: string; quantity: number }>;
    }
  ): ExitSlipData {
    const invoices = this.getInvoices();
    const products = this.getProducts();
    const targetInv = invoices.find((i) => i.id === invoiceId);
    if (targetInv?.isProforma) {
      return { invoiceId, printCount: 0, history: [] };
    }

    const logs = this.getExitSlipLogs();
    const current: ExitSlipData = logs[invoiceId] || targetInv?.exitSlip || {
      invoiceId,
      printCount: 0,
      history: [],
    };
    const existingBatches: ExitSlipDeliveryBatch[] = Array.isArray(current.deliveryBatches)
      ? current.deliveryBatches.filter((b) => b && Array.isArray(b.items))
      : [];

    const resolvedSlipNumber = deliveryData.slipNumber || current.slipNumber || this.getNextExitSlipNumber();
    const nowStamp = `${getCurrentJalaliDate()} - ساعت ${getCurrentJalaliTime()}`;

    let updated: ExitSlipData;
    let recordedBatch: ExitSlipDeliveryBatch | null = null;

    if (deliveryData.deliveryMode === 'reset' || (!deliveryData.deliveryMode && !deliveryData.isDelivered)) {
      // Cancel / reset all delivery progress to pending
      updated = {
        ...current,
        ...deliveryData,
        slipNumber: resolvedSlipNumber,
        isDelivered: false,
        deliveryStatus: 'pending',
        deliveryBatches: [],
        deliveredAt: '',
        deliveredBy: '',
      };
    } else if (deliveryData.deliveryMode === 'update_info') {
      // Save driver/vehicle info without recording a new delivery batch (or update latest batch info if already delivered)
      const progress = getExitSlipItemProgress(targetInv, current, products);
      let nextBatches = existingBatches;
      if (progress.status === 'delivered' && existingBatches.length > 0) {
        const lastIdx = existingBatches.length - 1;
        nextBatches = existingBatches.map((b, idx) =>
          idx === lastIdx
            ? {
                ...b,
                receiverName: deliveryData.receiverName ?? b.receiverName,
                receiverPhone: deliveryData.receiverPhone ?? b.receiverPhone,
                vehicleInfo: deliveryData.vehicleInfo ?? b.vehicleInfo,
                deliveredAt: deliveryData.deliveredAt || b.deliveredAt,
                deliveredBy: deliveryData.deliveredBy || b.deliveredBy,
                deliveryNotes: deliveryData.deliveryNotes ?? b.deliveryNotes,
              }
            : b
        );
      }
      updated = {
        ...current,
        receiverName: deliveryData.receiverName ?? current.receiverName,
        receiverPhone: deliveryData.receiverPhone ?? current.receiverPhone,
        vehicleInfo: deliveryData.vehicleInfo ?? current.vehicleInfo,
        deliveryNotes: deliveryData.deliveryNotes ?? current.deliveryNotes,
        deliveredAt: progress.status === 'pending' ? '' : (deliveryData.deliveredAt || current.deliveredAt),
        deliveredBy: progress.status === 'pending' ? '' : (deliveryData.deliveredBy || current.deliveredBy),
        slipNumber: resolvedSlipNumber,
        deliveryBatches: nextBatches,
        deliveryStatus: progress.status,
        isDelivered: progress.status === 'delivered',
      };
    } else {
      // Recording a delivery batch (full_remaining, partial, or legacy isDelivered=true)
      const progress = getExitSlipItemProgress(targetInv, current, products);
      const requestedMap = new Map<string, number>();
      if (Array.isArray(deliveryData.batchItems)) {
        deliveryData.batchItems.forEach((bi) => {
          if (bi?.itemKey) {
            requestedMap.set(bi.itemKey, Math.max(0, roundExitQty(Number(bi.quantity) || 0)));
          }
        });
      }

      const itemsToDeliver: ExitSlipDeliveryItemQty[] = [];
      for (const row of progress.items) {
        if (row.remainingQty <= 0) continue;
        const targetQty =
          deliveryData.deliveryMode === 'partial' && Array.isArray(deliveryData.batchItems)
            ? Math.min(row.remainingQty, requestedMap.get(row.itemKey) || 0)
            : row.remainingQty;
        if (targetQty > 0) {
          itemsToDeliver.push({
            itemKey: row.itemKey,
            productId: row.item.productId,
            variantId: row.item.variantId,
            productName: row.item.productName || row.item.name || 'کالا',
            variantName: row.item.variantName,
            unit: row.item.unit || 'عدد',
            quantity: roundExitQty(targetQty),
          });
        }
      }

      if (itemsToDeliver.length > 0 && targetInv) {
        const nextBatchNum =
          existingBatches.length > 0
            ? Math.max(...existingBatches.map((b) => Number(b.batchNumber) || 0)) + 1
            : 1;
        recordedBatch = {
          id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          batchNumber: nextBatchNum,
          deliveredAt: deliveryData.deliveredAt || nowStamp,
          deliveredBy: deliveryData.deliveredBy || 'انباردار',
          receiverName: deliveryData.receiverName || targetInv.customerName || '',
          receiverPhone: deliveryData.receiverPhone || '',
          vehicleInfo: deliveryData.vehicleInfo || '',
          deliveryNotes: deliveryData.deliveryNotes || '',
          items: itemsToDeliver,
        };
        const nextBatches = [...existingBatches, recordedBatch];
        const nextProgress = getExitSlipItemProgress(
          targetInv,
          { ...current, deliveryBatches: nextBatches },
          products
        );
        const isFullyDone = nextProgress.status === 'delivered';
        updated = {
          ...current,
          slipNumber: resolvedSlipNumber,
          deliveryBatches: nextBatches,
          deliveryStatus: nextProgress.status,
          isDelivered: isFullyDone,
          deliveredAt: recordedBatch.deliveredAt,
          deliveredBy: recordedBatch.deliveredBy,
          receiverName: recordedBatch.receiverName,
          receiverPhone: recordedBatch.receiverPhone,
          vehicleInfo: recordedBatch.vehicleInfo,
          deliveryNotes: recordedBatch.deliveryNotes,
        };
      } else if (existingBatches.length > 0 && progress.status === 'delivered') {
        // Already fully delivered: edit latest batch driver/vehicle metadata
        const lastIdx = existingBatches.length - 1;
        const nextBatches = existingBatches.map((b, idx) =>
          idx === lastIdx
            ? {
                ...b,
                deliveredAt: deliveryData.deliveredAt || b.deliveredAt,
                deliveredBy: deliveryData.deliveredBy || b.deliveredBy,
                receiverName: deliveryData.receiverName ?? b.receiverName,
                receiverPhone: deliveryData.receiverPhone ?? b.receiverPhone,
                vehicleInfo: deliveryData.vehicleInfo ?? b.vehicleInfo,
                deliveryNotes: deliveryData.deliveryNotes ?? b.deliveryNotes,
              }
            : b
        );
        const latest = nextBatches[lastIdx];
        updated = {
          ...current,
          slipNumber: resolvedSlipNumber,
          deliveryBatches: nextBatches,
          deliveryStatus: 'delivered',
          isDelivered: true,
          deliveredAt: latest.deliveredAt,
          deliveredBy: latest.deliveredBy,
          receiverName: latest.receiverName,
          receiverPhone: latest.receiverPhone,
          vehicleInfo: latest.vehicleInfo,
          deliveryNotes: latest.deliveryNotes,
        };
      } else {
        updated = {
          ...current,
          ...deliveryData,
          slipNumber: resolvedSlipNumber,
          deliveryStatus: deliveryData.isDelivered ? 'delivered' : 'pending',
        };
      }
    }

    // Strip transient helper properties before persisting
    delete (updated as any).deliveryMode;
    delete (updated as any).batchItems;

    logs[invoiceId] = updated;
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(logs));
    this._lastLocalExitSlipSaveTime = Date.now();

    if (targetInv) {
      targetInv.exitSlip = updated;
      safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(invoices));
      this.pushToServer({ exitSlipLogs: logs, invoices });
    } else {
      this.pushToServer({ exitSlipLogs: logs });
    }
    this.notifyChange();

    const statusLabel =
      updated.deliveryStatus === 'delivered'
        ? 'تایید تحویل کامل'
        : updated.deliveryStatus === 'partial'
          ? `ثبت تحویل مرحله ${toEnglishDigits(String(recordedBatch?.batchNumber || updated.deliveryBatches?.length || 1))}`
          : 'بروزرسانی وضعیت';

    this.logActivity({
      category: 'warehouse',
      actionType: updated.isDelivered
        ? 'exit_slip_delivered'
        : updated.deliveryStatus === 'partial'
          ? 'exit_slip_partial_delivered'
          : 'exit_slip_updated',
      actionTitle:
        updated.isDelivered
          ? 'تایید خروج و تحویل کامل حواله انبار'
          : updated.deliveryStatus === 'partial'
            ? 'ثبت تحویل مرحله‌ای (جزئی) حواله انبار'
            : 'بروزرسانی اطلاعات حواله خروج',
      details: `${statusLabel} حواله خروج ${updated.slipNumber || '-'} مربوط به فاکتور ${targetInv?.invoiceNumber || invoiceId} (${targetInv?.customerName || 'مشتری'}) — تحویل‌گیرنده: ${updated.receiverName || 'نامشخص'}${updated.vehicleInfo ? ` | خودرو: ${updated.vehicleInfo}` : ''}`,
      severity: updated.deliveryStatus === 'pending' ? 'warning' : 'info',
      entityType: 'invoice',
      entityId: invoiceId,
      entityLabel: updated.slipNumber || targetInv?.invoiceNumber || invoiceId,
      metadata: {
        slipNumber: updated.slipNumber || null,
        invoiceNumber: targetInv?.invoiceNumber || null,
        isDelivered: Boolean(updated.isDelivered),
        deliveryStatus: updated.deliveryStatus || 'pending',
        batchNumber: recordedBatch?.batchNumber || null,
        receiverName: updated.receiverName || null,
        receiverPhone: updated.receiverPhone || null,
        vehicleInfo: updated.vehicleInfo || null,
        deliveredBy: updated.deliveredBy || null,
        deliveredAt: updated.deliveredAt || null,
      },
    });

    return updated;
  },

  deleteExitSlipDeliveryBatch(invoiceId: string, batchId: string): ExitSlipData {
    const invoices = this.getInvoices();
    const products = this.getProducts();
    const targetInv = invoices.find((i) => i.id === invoiceId);
    const logs = this.getExitSlipLogs();
    const current: ExitSlipData = logs[invoiceId] || targetInv?.exitSlip || {
      invoiceId,
      printCount: 0,
      history: [],
    };
    const existingBatches: ExitSlipDeliveryBatch[] = Array.isArray(current.deliveryBatches)
      ? current.deliveryBatches
      : [];
    const removedBatch = existingBatches.find((b) => b.id === batchId);
    const remainingBatches = existingBatches
      .filter((b) => b.id !== batchId)
      .map((b, idx) => ({ ...b, batchNumber: idx + 1 }));

    const nextProgress = targetInv
      ? getExitSlipItemProgress(targetInv, { ...current, deliveryBatches: remainingBatches }, products)
      : { status: remainingBatches.length > 0 ? ('partial' as const) : ('pending' as const) };

    const latestBatch = remainingBatches.length > 0 ? remainingBatches[remainingBatches.length - 1] : null;
    const updated: ExitSlipData = {
      ...current,
      deliveryBatches: remainingBatches,
      deliveryStatus: nextProgress.status,
      isDelivered: nextProgress.status === 'delivered',
      deliveredAt: latestBatch ? latestBatch.deliveredAt : '',
      deliveredBy: latestBatch ? latestBatch.deliveredBy : '',
      receiverName: latestBatch ? latestBatch.receiverName : '',
      receiverPhone: latestBatch ? latestBatch.receiverPhone : '',
      vehicleInfo: latestBatch ? latestBatch.vehicleInfo : '',
      deliveryNotes: latestBatch ? latestBatch.deliveryNotes : '',
    };

    logs[invoiceId] = updated;
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(logs));
    this._lastLocalExitSlipSaveTime = Date.now();
    if (targetInv) {
      targetInv.exitSlip = updated;
      safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(invoices));
      this.pushToServer({ exitSlipLogs: logs, invoices });
    } else {
      this.pushToServer({ exitSlipLogs: logs });
    }
    this.notifyChange();

    if (removedBatch) {
      this.logActivity({
        category: 'warehouse',
        actionType: 'exit_slip_batch_deleted',
        actionTitle: 'حذف نوبت تحویل مرحله‌ای حواله خروج',
        details: `حذف نوبت ${removedBatch.batchNumber} از حواله خروج ${updated.slipNumber || targetInv?.invoiceNumber || invoiceId} (تحویل‌گیرنده: ${removedBatch.receiverName || 'نامشخص'})`,
        severity: 'warning',
        entityType: 'invoice',
        entityId: invoiceId,
        entityLabel: updated.slipNumber || targetInv?.invoiceNumber || invoiceId,
      });
    }

    return updated;
  },

  // ----------------------------------------------------
  // مدیریت ماشین‌های ثبت‌شده و ناوگان تحویل گیرنده کالا
  // ----------------------------------------------------
  getSavedVehicles(): SavedVehicle[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SAVED_VEHICLES);
      const tombstones = this.getDeletedTombstones();
      const vehDelSet = new Set(tombstones.savedVehicles || []);

      if (!raw) {
        const clean = initialSavedVehicles.filter((v) => !vehDelSet.has(v.id));
        safeLocalStorageSet(STORAGE_KEYS.SAVED_VEHICLES, JSON.stringify(clean));
        return clean;
      }
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : initialSavedVehicles;
      return list.filter((v: SavedVehicle) => !vehDelSet.has(v.id));
    } catch {
      return initialSavedVehicles;
    }
  },

  saveSavedVehicles(vehicles: SavedVehicle[]): void {
    try {
      const safe = Array.isArray(vehicles) ? vehicles : [];
      safeLocalStorageSet(STORAGE_KEYS.SAVED_VEHICLES, JSON.stringify(safe));
      this.notifyChange();
      this.pushToServer({ savedVehicles: safe });
    } catch (e) {
      console.error('Failed to save vehicles:', e);
    }
  },

  addOrUpdateSavedVehicle(data: {
    id?: string;
    vehicleType?: string;
    vehicleInfo: string;
    driverName?: string;
    driverPhone?: string;
    plateNumber?: string;
    colorDesc?: string;
    notes?: string;
  }): SavedVehicle {
    const list = this.getSavedVehicles();
    const cleanInfo = String(data?.vehicleInfo || '').trim();
    const cleanDriver = String(data?.driverName || '').trim();
    const cleanPhone = String(data?.driverPhone || '').trim();
    const normInfo = cleanInfo.toLowerCase();
    const normDriver = cleanDriver.toLowerCase();
    const normPhone = cleanPhone.replace(/\D/g, '');

    // Match by id, or by vehicleInfo (+ driverName), or for driver-only entries by driverName (+ phone)
    const existingIdx = data?.id
      ? list.findIndex((v) => v.id === data.id)
      : normInfo
      ? list.findIndex((v) => {
          const vInfo = String(v?.vehicleInfo || '').trim().toLowerCase();
          const vDriver = String(v?.driverName || '').trim().toLowerCase();
          return vInfo === normInfo && (!normDriver || !vDriver || vDriver === normDriver);
        })
      : normDriver
      ? list.findIndex((v) => {
          const vDriver = String(v?.driverName || '').trim().toLowerCase();
          const vPhone = String(v?.driverPhone || '').replace(/\D/g, '');
          return vDriver === normDriver && (!normPhone || !vPhone || vPhone === normPhone);
        })
      : -1;

    let savedVehicle: SavedVehicle;

    if (existingIdx !== -1) {
      const existing = list[existingIdx];
      savedVehicle = {
        ...existing,
        vehicleType: data?.vehicleType || existing.vehicleType || 'وانت باربری',
        vehicleInfo: cleanInfo || existing.vehicleInfo || '',
        driverName: cleanDriver || existing.driverName || '',
        driverPhone: cleanPhone || existing.driverPhone || '',
        plateNumber: data?.plateNumber?.trim() || existing.plateNumber || '',
        colorDesc: data?.colorDesc?.trim() || existing.colorDesc || '',
        notes: data?.notes?.trim() || existing.notes || '',
      };
      // Move recently used driver/vehicle to the top for fast selection
      list.splice(existingIdx, 1);
      list.unshift(savedVehicle);
    } else {
      savedVehicle = {
        id: data?.id || `veh-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        vehicleType: data?.vehicleType || (cleanInfo ? 'وانت باربری' : 'راننده / تحویل‌گیرنده'),
        vehicleInfo: cleanInfo,
        driverName: cleanDriver,
        driverPhone: cleanPhone,
        plateNumber: data?.plateNumber?.trim() || '',
        colorDesc: data?.colorDesc?.trim() || '',
        notes: data?.notes?.trim() || '',
        createdAt: getCurrentJalaliDate(),
      };
      list.unshift(savedVehicle);
    }

    this.saveSavedVehicles(list);
    this.logActivity({
      category: 'warehouse',
      actionType: existingIdx !== -1 ? 'edit_vehicle' : 'create_vehicle',
      actionTitle: existingIdx !== -1 ? 'ویرایش مشخصات راننده / خودرو' : 'ثبت راننده / خودرو جدید',
      details: `${existingIdx !== -1 ? 'ویرایش' : 'ثبت'} ${savedVehicle.driverName ? `راننده «${savedVehicle.driverName}»` : 'خودرو'}${savedVehicle.vehicleInfo ? ` — ${savedVehicle.vehicleInfo}` : ''}${savedVehicle.plateNumber ? ` — پلاک: ${savedVehicle.plateNumber}` : ''}`,
      severity: existingIdx !== -1 ? 'warning' : 'info',
      entityType: 'vehicle',
      entityId: savedVehicle.id,
      entityLabel: savedVehicle.driverName || savedVehicle.vehicleInfo || savedVehicle.plateNumber || savedVehicle.id,
      metadata: {
        vehicleType: savedVehicle.vehicleType || null,
        driverName: savedVehicle.driverName || null,
        driverPhone: savedVehicle.driverPhone || null,
        plateNumber: savedVehicle.plateNumber || null,
      },
    });
    return savedVehicle;
  },

  deleteSavedVehicle(id: string, vehicleInfo?: string): void {
    const cleanId = String(id || '').trim();
    if (cleanId) {
      this.recordTombstone('savedVehicles', cleanId);
    }

    const targetInfo = String(vehicleInfo || '').trim().toLowerCase();
    if (targetInfo) {
      this.recordTombstone('savedVehicles', `info::${targetInfo}`);
    }

    const list = this.getSavedVehicles();
    const removed = list.find((v) => v && ((cleanId && v.id === cleanId) || (targetInfo && String(v.vehicleInfo || '').trim().toLowerCase() === targetInfo)));
    const updated = list.filter((v) => {
      if (!v) return false;
      if (cleanId && v.id === cleanId) return false;
      const vInfo = String(v.vehicleInfo || '').trim().toLowerCase();
      if (targetInfo && vInfo === targetInfo) return false;
      return true;
    });

    this.saveSavedVehicles(updated);
    this.logActivity({
      category: 'warehouse',
      actionType: 'delete_vehicle',
      actionTitle: 'حذف خودرو از ناوگان',
      details: `حذف خودرو «${removed?.vehicleInfo || vehicleInfo || cleanId}» از فهرست ناوگان تحویل`,
      severity: 'critical',
      entityType: 'vehicle',
      entityId: cleanId || targetInfo,
      entityLabel: removed?.vehicleInfo || vehicleInfo || cleanId,
    });
    this.notifyChange();
  },

  clearAllSavedVehicles(): void {
    const current = this.getExitSlipVehicles();
    current.forEach((v) => {
      if (v?.id) {
        this.recordTombstone('savedVehicles', v.id);
      }
      if (v?.vehicleInfo) {
        this.recordTombstone('savedVehicles', `info::${String(v.vehicleInfo).trim().toLowerCase()}`);
      }
    });
    this.saveSavedVehicles([]);
    this.logActivity({
      category: 'warehouse',
      actionType: 'clear_vehicles',
      actionTitle: 'پاکسازی کامل فهرست ناوگان',
      details: `حذف دسته‌جمعی ${current.length} خودرو از فهرست ناوگان تحویل`,
      severity: 'critical',
      entityType: 'vehicle',
      metadata: { clearedCount: current.length },
    });
    this.notifyChange();
  },

  getTombstones(): AppTombstones {
    return this.getDeletedTombstones();
  },

  // دریافت تمام خودروها و رانندگان ثبت‌شده در حواله‌های خروج (هم ناوگان ذخیره‌شده و هم سوابق تحویل فاکتورها، به استثنای موارد حذف‌شده)
  getExitSlipVehicles(): Array<SavedVehicle & { sourceLabel?: string }> {
    try {
      const tombstones = this.getDeletedTombstones();
      const vehDelSet = new Set(tombstones?.savedVehicles || []);

      const fleet = (this.getSavedVehicles() || []).filter((v) => {
        if (!v || !v.id) return false;
        if (vehDelSet.has(v.id)) return false;
        const vInfo = String(v.vehicleInfo || '').trim().toLowerCase();
        if (!vInfo) return true;
        const infoKey = `info::${vInfo}`;
        if (vehDelSet.has(infoKey) || vehDelSet.has(vInfo)) return false;
        return true;
      });

      const result: Array<SavedVehicle & { sourceLabel?: string }> = fleet.map((v) => ({
        ...v,
        vehicleInfo: String(v.vehicleInfo || ''),
        sourceLabel: 'ناوگان ثبت‌شده',
      }));

      // همچنین بررسی تمام حواله‌های خروج (و مراحل تحویل) ثبت‌شده در فاکتورهای فروش
      const invoices = this.getInvoices() || [];
      const seenInfo = new Set(
        fleet.map((v) => String(v.vehicleInfo || '').trim().toLowerCase()).filter(Boolean)
      );
      const seenDrivers = new Set(
        fleet.map((v) => String(v.driverName || '').trim().toLowerCase()).filter(Boolean)
      );

      const maybePushDeliveryRecord = (
        customId: string,
        rawVehicleInfo: string | undefined,
        rawDriverName: string | undefined,
        rawDriverPhone: string | undefined,
        createdAt: string,
        sourceLabel: string
      ) => {
        const vInfo = String(rawVehicleInfo || '').trim();
        const dName = String(rawDriverName || '').trim();
        if (!vInfo && !dName) return;
        const vKey = vInfo.toLowerCase();
        const dKey = dName.toLowerCase();
        if (vehDelSet.has(customId)) return;
        if (vKey && (vehDelSet.has(`info::${vKey}`) || vehDelSet.has(vKey))) return;

        if (vKey) {
          if (seenInfo.has(vKey)) return;
          seenInfo.add(vKey);
          if (dKey) seenDrivers.add(dKey);
        } else {
          if (seenDrivers.has(dKey)) return;
          seenDrivers.add(dKey);
        }

        result.push({
          id: customId,
          vehicleType: vInfo ? 'وانت / خودرو تحویل' : 'راننده / تحویل‌گیرنده',
          vehicleInfo: vInfo,
          driverName: dName,
          driverPhone: String(rawDriverPhone || '').trim(),
          createdAt,
          sourceLabel,
        });
      };

      invoices.forEach((inv) => {
        const exitSlip = inv.exitSlip;
        if (!exitSlip) return;
        if (Array.isArray(exitSlip.deliveryBatches)) {
          exitSlip.deliveryBatches.forEach((batch, idx) => {
            maybePushDeliveryRecord(
              `inv-veh-${inv.id}-b-${batch.id || idx}`,
              batch.vehicleInfo,
              batch.receiverName,
              batch.receiverPhone,
              batch.deliveredAt || inv.date,
              `حواله خروج فاکتور ${inv.invoiceNumber}`
            );
          });
        }
        maybePushDeliveryRecord(
          `inv-veh-${inv.id}`,
          exitSlip.vehicleInfo,
          exitSlip.receiverName,
          exitSlip.receiverPhone,
          exitSlip.deliveredAt || inv.date,
          `حواله خروج فاکتور ${inv.invoiceNumber}`
        );
      });

      return result;
    } catch (err) {
      console.error('Error in getExitSlipVehicles:', err);
      return [];
    }
  },

  clearInvoices() {
    const caller = this.getLoggedInUser();
    if (caller && (isReadOnlyRole(caller.role) || (caller.role !== 'admin' && !caller.permissions?.canAccessAdmin))) {
      return;
    }
    const currentInvoices = this.getInvoices();
    const tombstones = this.getDeletedTombstones();
    const invSet = new Set(tombstones.invoices || []);
    currentInvoices.forEach((inv) => {
      if (inv?.id) invSet.add(inv.id);
    });
    tombstones.invoices = Array.from(invSet).slice(-2000);
    safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(tombstones));
    safeLocalStorageSet(STORAGE_KEYS.DELETED_INVOICES, JSON.stringify(tombstones.invoices));
    safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify({}));
    this.pushToServer({
      invoices: [],
      exitSlipLogs: {},
      deletedInvoiceIds: tombstones.invoices,
      tombstones,
    });
    this.logActivity({
      category: 'sales',
      actionType: 'clear_all_invoices',
      actionTitle: 'حذف کلیه فاکتورهای فروش',
      details: `پاکسازی دسته‌جمعی ${currentInvoices.length} فاکتور از سامانه`,
      severity: 'critical',
      entityType: 'invoice',
      metadata: { clearedInvoicesCount: currentInvoices.length },
    });
    this.notifyChange();
  },

  clearAllData() {
    const caller = this.getLoggedInUser();
    if (caller && (isReadOnlyRole(caller.role) || (caller.role !== 'admin' && !caller.permissions?.canAccessAdmin))) {
      return;
    }
    const counts = {
      products: this.getProducts().length,
      customers: this.getCustomers().length,
      invoices: this.getInvoices().length,
      purchases: this.getPurchaseInvoices().length,
    };
    const tombstones: AppTombstones = {
      invoices: this.getInvoices().map((x) => x.id),
      products: this.getProducts().map((x) => x.id),
      customers: this.getCustomers().map((x) => x.id),
      purchaseInvoices: this.getPurchaseInvoices().map((x) => x.id),
      inboundReceipts: this.getInboundReceipts().map((x) => x.id),
      directTransfers: this.getDirectTransfers().map((x) => x.id),
      savedVehicles: this.getSavedVehicles().map((x) => x.id),
      customerTransactions: this.getCustomerTransactions().map((x) => x.id),
      users: [],
      categories: [],
    };
    safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(tombstones));
    safeLocalStorageSet(STORAGE_KEYS.DELETED_INVOICES, JSON.stringify(tombstones.invoices));
    safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify({}));
    this.pushToServer({
      products: [],
      customers: [],
      invoices: [],
      purchaseInvoices: [],
      inboundReceipts: [],
      movements: [],
      directTransfers: [],
      customerTransactions: [],
      exitSlipLogs: {},
      deletedInvoiceIds: tombstones.invoices,
      tombstones,
    });
    this.logActivity({
      category: 'system',
      actionType: 'clear_all_data',
      actionTitle: 'پاکسازی کامل داده‌های عملیاتی سامانه',
      details: `حذف کامل داده‌ها (${counts.invoices} فاکتور، ${counts.products} کالا، ${counts.customers} مشتری، ${counts.purchases} فاکتور خرید)`,
      severity: 'critical',
      entityType: 'system',
      metadata: counts,
    });
    this.notifyChange();
  },

  resetSettingsToDefault(): StoreSettings {
    const caller = this.getLoggedInUser();
    if (caller && (caller.role === 'accountant' || (caller.role !== 'admin' && !caller.permissions?.canAccessAdmin))) {
      return this.getSettings();
    }
    safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(initialSettings));
    this.pushToServer({ settings: initialSettings });
    this.logActivity({
      category: 'settings',
      actionType: 'reset_settings',
      actionTitle: 'بازنشانی تنظیمات سامانه به پیش‌فرض',
      details: 'بازگرداندن کلیه تنظیمات فروشگاه، چاپ و قوانین انبار به حالت کارخانه',
      severity: 'critical',
      entityType: 'settings',
    });
    return initialSettings;
  },

  // ACTIVITY LOGS (ثبت وقایع و ردگیری فعالیت کاربران)
  getActivityLogs(): ActivityLog[] {
    const data = localStorage.getItem(STORAGE_KEYS.ACTIVITY_LOGS);
    if (!data) {
      safeLocalStorageSet(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(initialActivityLogs));
      return [];
    }
    try {
      const parsed = JSON.parse(data);
      return mergeActivityLogsClient([], Array.isArray(parsed) ? parsed : []);
    } catch {
      return [];
    }
  },

  saveActivityLogs(logs: ActivityLog[]) {
    const normalized = mergeActivityLogsClient([], Array.isArray(logs) ? logs : []);
    safeLocalStorageSet(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(normalized));
  },

  async fetchActivityLogsFromServer(): Promise<{ success: boolean; logs: ActivityLog[]; message?: string }> {
    if (!hasAuthToken()) {
      const ready = await waitForSessionReady();
      if (!ready) {
        return { success: false, logs: this.getActivityLogs(), message: 'نشست کاربری فعال نیست.' };
      }
    }
    try {
      const res = await apiFetch(`/api/activity-logs?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && Array.isArray(json.logs)) {
        const cleaned = mergeActivityLogsClient([], json.logs);
        safeLocalStorageSet(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(cleaned));
        this.notifyChange();
        return { success: true, logs: cleaned };
      }
      return {
        success: false,
        logs: this.getActivityLogs(),
        message: json?.message || 'خطا در دریافت لاگ‌های فعالیت از سرور.',
      };
    } catch {
      return {
        success: false,
        logs: this.getActivityLogs(),
        message: 'ارتباط با سرور برای بروزرسانی لاگ‌ها برقرار نشد.',
      };
    }
  },

  logActivity(params: {
    userId?: string;
    userName?: string;
    userRole?: string;
    userRoleTitle?: string;
    category: ActivityActionCategory;
    actionType: string;
    actionTitle: string;
    details: string;
    severity?: ActivityLogSeverity;
    entityType?: string;
    entityId?: string;
    entityLabel?: string;
    metadata?: Record<string, string | number | boolean | null>;
    deviceInfo?: string;
  }): ActivityLog {
    const now = new Date();
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const dateOnly = getCurrentJalaliDate();
    const timeWithSec = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const createdAtMs = now.getTime();

    try {
      const activeUser = this.getActiveUser();
      const userId = params.userId || activeUser?.id || 'sys';
      const userName = params.userName || activeUser?.fullName || 'کاربر سیستم';
      const userRole = params.userRole || activeUser?.role || 'admin';
      const userRoleTitle = params.userRoleTitle || activeUser?.roleTitle || ROLE_LABELS[activeUser?.role as UserRole] || 'کاربر';

      const newLog: ActivityLog = {
        id: `log-${createdAtMs}-${Math.random().toString(36).slice(2, 7)}`,
        userId,
        userName,
        userRole,
        userRoleTitle,
        category: params.category,
        actionType: params.actionType,
        actionTitle: params.actionTitle,
        details: params.details,
        timestamp: `${dateOnly} - ${timeWithSec || getCurrentJalaliTime()}`,
        dateOnly,
        createdAtMs,
        severity: params.severity || inferClientLogSeverity(params.actionType, params.category),
        source: 'client',
        deviceInfo: params.deviceInfo || detectClientDeviceInfo(),
        ...(params.entityType ? { entityType: params.entityType } : {}),
        ...(params.entityId ? { entityId: params.entityId } : {}),
        ...(params.entityLabel ? { entityLabel: params.entityLabel } : {}),
        ...(params.metadata ? { metadata: params.metadata } : {}),
      };

      // Strictly respect read-only accountant role
      if (isReadOnlyRole(activeUser?.role)) {
        return newLog;
      }

      const currentLogs = this.getActivityLogs();
      const updatedLogs = mergeActivityLogsClient(currentLogs, [newLog], 2000);
      safeLocalStorageSet(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(updatedLogs));
      this.notifyChange();

      // Send ONLY the new log atomically via POST /api/activity-logs instead of pushing the entire DB array
      void (async () => {
        if (!hasAuthToken()) {
          const ready = await waitForSessionReady();
          if (!ready) return;
        }
        const res = await apiFetch('/api/activity-logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
          body: JSON.stringify(newLog),
        });
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        if (json?.success && json.log?.id) {
          const latestLocal = this.getActivityLogs();
          const merged = mergeActivityLogsClient(latestLocal, [json.log], 2000);
          safeLocalStorageSet(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(merged));
          this.notifyChange();
        }
      })().catch(() => {
        // Retain local copy if temporarily offline
      });

      return newLog;
    } catch (err) {
      console.error('Failed to record activity log:', err);
      return {
        id: `log-${createdAtMs}`,
        userId: 'err',
        userName: 'سیستم',
        userRole: 'admin',
        category: params.category,
        actionType: params.actionType,
        actionTitle: params.actionTitle,
        details: params.details,
        timestamp: `${dateOnly} - ${timeWithSec}`,
        dateOnly,
        createdAtMs,
        severity: params.severity || 'warning',
        source: 'client',
      };
    }
  },

  async clearActivityLogs(): Promise<{ success: boolean; logs: ActivityLog[]; message?: string }> {
    if (!hasAuthToken()) {
      const ready = await waitForSessionReady();
      if (!ready) {
        return { success: false, logs: this.getActivityLogs(), message: 'نشست کاربری معتبر نیست.' };
      }
    }
    try {
      const res = await apiFetch('/api/activity-logs', {
        method: 'DELETE',
        headers: { 'Cache-Control': 'no-cache' },
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        const nextLogs = mergeActivityLogsClient([], Array.isArray(json.logs) ? json.logs : []);
        safeLocalStorageSet(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(nextLogs));
        this.notifyChange();
        return {
          success: true,
          logs: nextLogs,
          message: json.message || 'آرشیو لاگ‌های فعالیت با موفقیت پاکسازی شد.',
        };
      }
      return {
        success: false,
        logs: this.getActivityLogs(),
        message: json?.message || 'شما مجوز پاکسازی لاگ‌های فعالیت را ندارید.',
      };
    } catch {
      return {
        success: false,
        logs: this.getActivityLogs(),
        message: 'ارتباط با سرور برای پاکسازی لاگ‌ها برقرار نشد.',
      };
    }
  },

  // -------------------------------------------------------------
  // خروج و ورود مستقیم انبار بدون فاکتور (امانی، تعمیرات، مصرف کارگاه)
  // -------------------------------------------------------------
  getDirectTransfers(): DirectTransfer[] {
    const data = localStorage.getItem(STORAGE_KEYS.DIRECT_TRANSFERS);
    const tombstones = this.getDeletedTombstones();
    const transDelSet = new Set(tombstones.directTransfers || []);

    if (!data) {
      const clean = initialDirectTransfers.filter((t) => !transDelSet.has(t.id));
      safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify(clean));
      return clean;
    }
    try {
      const parsed = JSON.parse(data);
      const list = Array.isArray(parsed) ? parsed : initialDirectTransfers;
      return list.filter((t: DirectTransfer) => !transDelSet.has(t.id));
    } catch {
      return initialDirectTransfers.filter((t) => !transDelSet.has(t.id));
    }
  },

  saveDirectTransfers(transfers: DirectTransfer[]) {
    safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify(transfers));
    this.pushToServer({ directTransfers: transfers });
    this.notifyChange();
  },

  /**
   * ثبت خروج مستقیم از انبار بدون فاکتور (امانی/تعمیرات/مصرف)
   * موجودی کالاهای انباری کسر شده و رکوردهای کاردکس ثبت می‌شوند
   */
  createDirectTransferDispatch(transferData: Omit<DirectTransfer, 'id' | 'createdAt'>): DirectTransfer {
    const id = `trf-${Date.now()}`;
    const newTransfer: DirectTransfer = {
      ...transferData,
      id,
      createdAt: getCurrentJalaliDate(),
    };

    // 1. کسر موجودی کالاها و تنوع‌ها (فقط برای کالاهای انباری، نه اموال/تجهیزات کارگاهی خارج از لیست فروش)
    const currentProducts = this.getProducts();
    const currentMovements = this.getMovements();
    const updatedProducts = [...currentProducts];
    const newMovements: StockMovement[] = [];

    const typeLabel =
      newTransfer.type === 'repair' ? 'تعمیرات و سرویس' :
      newTransfer.type === 'temporary_loan' ? 'امانی و تست' :
      newTransfer.type === 'internal_use' ? 'مصرف داخلی' :
      newTransfer.type === 'sample' ? 'نمونه کالا' : 'خروج مستقیم';

    for (const item of newTransfer.items) {
      if (item.isCustomAsset) continue;
      const pIdx = updatedProducts.findIndex((p) => p.id === item.productId);
      if (pIdx !== -1) {
        const prod = { ...updatedProducts[pIdx] };

        if (item.variantId && prod.hasVariants && Array.isArray(prod.variants)) {
          prod.variants = prod.variants.map((v) => {
            if (v.id === item.variantId) {
              return { ...v, stock: Math.max(0, v.stock - item.quantity) };
            }
            return v;
          });
          prod.stock = prod.variants.reduce((sum, v) => sum + (v.stock || 0), 0);
        } else {
          prod.stock = Math.max(0, prod.stock - item.quantity);
        }

        prod.updatedAt = getCurrentJalaliDate();
        updatedProducts[pIdx] = prod;

        const vehicleTxt = newTransfer.dispatchVehicleInfo ? ` (خودرو: ${newTransfer.dispatchVehicleInfo})` : '';
        const receiverTxt = newTransfer.receiverName ? ` به ${newTransfer.receiverName}` : '';
        const serialTxt = item.serialNumber ? ` [سریال: ${item.serialNumber}]` : '';

        newMovements.push({
          id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          productId: prod.id,
          productName: prod.name,
          variantId: item.variantId,
          variantName: item.variantName,
          type: 'direct_out',
          quantity: -item.quantity,
          remainingStock: prod.stock,
          invoiceNumber: newTransfer.transferNumber,
          date: getCurrentJalaliDate(),
          note: `خروج بدون فاکتور (${typeLabel} - برگه ${newTransfer.transferNumber})${receiverTxt}${vehicleTxt}${serialTxt}`,
        });
      }
    }

    // 2. ذخیره محصولات، کاردکس و لیست حواله‌ها
    this.saveProducts(updatedProducts);
    if (newMovements.length > 0) {
      this.saveMovements([...newMovements, ...currentMovements]);
    }

    const currentTransfers = this.getDirectTransfers();
    const updatedTransfers = [newTransfer, ...currentTransfers];
    this.saveDirectTransfers(updatedTransfers);

    // 3. ثبت در لاگ فعالیت سیستم
    this.logActivity({
      category: 'warehouse',
      actionType: 'direct_transfer_dispatch',
      actionTitle: `ثبت خروج مستقیم انبار: ${newTransfer.transferNumber}`,
      details: `${typeLabel} - تحویل به: ${newTransfer.receiverName} | خودرو: ${newTransfer.dispatchVehicleInfo || 'نامشخص'} | اقلام: ${newTransfer.items.map((i) => `${i.productName} (${i.quantity} ${i.unit})`).join('، ')}`,
      severity: 'info',
      entityType: 'direct_transfer',
      entityId: newTransfer.id,
      entityLabel: newTransfer.transferNumber,
      metadata: {
        transferType: typeLabel,
        receiverName: newTransfer.receiverName || null,
        vehicleInfo: newTransfer.dispatchVehicleInfo || null,
        itemsCount: newTransfer.items.length,
        isReturnable: Boolean(newTransfer.isReturnable),
      },
    });

    this.notifyChange();
    return newTransfer;
  },

  /**
   * ویرایش مشخصات برگه خروج مستقیم (عنوان، موعد بازگشت، گیرنده، خودرو، مقصد، هزینه و یادداشت‌ها)
   */
  updateDirectTransfer(
    transferId: string,
    updates: Partial<DirectTransfer>
  ): { success: boolean; message?: string; transfer?: DirectTransfer } {
    const transfers = this.getDirectTransfers();
    const tIdx = transfers.findIndex((t) => t.id === transferId);
    if (tIdx === -1) {
      return { success: false, message: 'حواله مورد نظر یافت نشد.' };
    }

    const current = transfers[tIdx];
    const updated: DirectTransfer = {
      ...current,
      ...updates,
      id: current.id,
      createdAt: current.createdAt,
      updatedAt: getCurrentJalaliDate(),
    };

    transfers[tIdx] = updated;
    this.saveDirectTransfers(transfers);

    this.logActivity({
      category: 'warehouse',
      actionType: 'direct_transfer_update',
      actionTitle: `ویرایش حواله امانی/تعمیرات: ${updated.transferNumber}`,
      details: `عنوان: ${updated.title} | تحویل‌گیرنده: ${updated.receiverName} | موعد بازگشت: ${updated.expectedReturnDate || 'تعیین‌نشده'}`,
      severity: 'warning',
      entityType: 'direct_transfer',
      entityId: updated.id,
      entityLabel: updated.transferNumber,
      metadata: {
        receiverName: updated.receiverName || null,
        expectedReturnDate: updated.expectedReturnDate || null,
        status: updated.status || null,
      },
    });

    this.notifyChange();
    return { success: true, transfer: updated };
  },

  /**
   * مختومه کردن برگه در جریان بدون نیاز به بازگشت کالا (مصرف‌شده، تبدیل به فروش، یا اسقاط دستگاه)
   */
  completeDirectTransferWithoutReturn(
    transferId: string,
    reasonNote?: string
  ): { success: boolean; message?: string; transfer?: DirectTransfer } {
    const transfers = this.getDirectTransfers();
    const tIdx = transfers.findIndex((t) => t.id === transferId);
    if (tIdx === -1) {
      return { success: false, message: 'حواله مورد نظر یافت نشد.' };
    }

    const target = { ...transfers[tIdx] };
    target.status = 'completed_no_return';
    target.isReturnable = false;
    target.updatedAt = getCurrentJalaliDate();
    if (reasonNote && reasonNote.trim()) {
      target.dispatchNotes = target.dispatchNotes
        ? `${target.dispatchNotes} | مختومه: ${reasonNote.trim()}`
        : `مختومه: ${reasonNote.trim()}`;
    }

    transfers[tIdx] = target;
    this.saveDirectTransfers(transfers);

    this.logActivity({
      category: 'warehouse',
      actionType: 'direct_transfer_complete',
      actionTitle: `مختومه‌سازی حواله ${target.transferNumber}`,
      details: `حواله «${target.title}» به وضعیت مختومه (بدون بازگشت) تغییر یافت.${reasonNote ? ` علت: ${reasonNote}` : ''}`,
      severity: 'warning',
      entityType: 'direct_transfer',
      entityId: target.id,
      entityLabel: target.transferNumber,
      metadata: {
        reason: reasonNote || null,
        receiverName: target.receiverName || null,
      },
    });

    this.notifyChange();
    return { success: true, transfer: target };
  },

  /**
   * ثبت ورود و بازگشت دستگاه به انبار (پایان تعمیرات یا امانی)
   * اقلام بازگشتی به موجودی انبار برگردانده شده و در کاردکس ثبت می‌شوند
   */
  recordDirectTransferReturn(
    transferId: string,
    returnData: Omit<DirectTransferReturnRecord, 'id'>
  ): { success: boolean; message?: string; transfer?: DirectTransfer } {
    const transfers = this.getDirectTransfers();
    const tIdx = transfers.findIndex((t) => t.id === transferId);
    if (tIdx === -1) {
      return { success: false, message: 'حواله خروج مورد نظر یافت نشد.' };
    }

    const targetTransfer = { ...transfers[tIdx] };
    const returnRecordId = `ret-${Date.now()}`;
    const returnRecord: DirectTransferReturnRecord = {
      ...returnData,
      id: returnRecordId,
    };

    // 1. برگرداندن موجودی کالاها به انبار (مگر اینکه قلم، تجهیز کارگاهی سفارشی یا اسقاط‌شده باشد)
    const currentProducts = this.getProducts();
    const currentMovements = this.getMovements();
    const updatedProducts = [...currentProducts];
    const newMovements: StockMovement[] = [];
    const skippedVariantNames: string[] = [];
    const isScrapped = returnData.healthStatus === 'scrapped';

    const updatedItems = targetTransfer.items.map((item) => {
      const returnedItem = returnData.itemsReturned.find((r) =>
        r.itemId ? r.itemId === item.id : r.productId === item.productId
      );
      if (returnedItem && returnedItem.quantity > 0) {
        const newReturnedQty = (item.returnedQuantity || 0) + returnedItem.quantity;

        if (!item.isCustomAsset && !isScrapped) {
          const pIdx = updatedProducts.findIndex((p) => p.id === item.productId);
          if (pIdx !== -1) {
            const prod = { ...updatedProducts[pIdx] };
            const hasVariants = !!prod.hasVariants && Array.isArray(prod.variants) && prod.variants.length > 0;
            let matchedVariant = item.variantId && prod.variants
              ? prod.variants.find((v) => v.id === item.variantId)
              : undefined;
            if (!matchedVariant && hasVariants && !item.variantId && prod.variants!.length === 1) {
              matchedVariant = prod.variants![0];
            }
            if (!matchedVariant && hasVariants && item.variantName && item.variantName.trim() && prod.variants) {
              const norm = item.variantName.trim().toLowerCase();
              matchedVariant = prod.variants.find((v) => String(v.name || '').trim().toLowerCase() === norm);
            }

            if (hasVariants && !matchedVariant) {
              if (!skippedVariantNames.includes(prod.name)) {
                skippedVariantNames.push(prod.name);
              }
              return {
                ...item,
                returnedQuantity: newReturnedQty,
              };
            }

            if (hasVariants && prod.variants && matchedVariant) {
              prod.variants = prod.variants.map((v) =>
                v.id === matchedVariant!.id
                  ? { ...v, stock: (Number(v.stock) || 0) + returnedItem.quantity }
                  : v
              );
              prod.stock = prod.variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0);
            } else {
              prod.stock = (Number(prod.stock) || 0) + returnedItem.quantity;
            }
            prod.updatedAt = getCurrentJalaliDate();
            updatedProducts[pIdx] = prod;

            const resolvedVariantName = matchedVariant?.name || item.variantName;
            const vehicleTxt = returnData.returnVehicleInfo ? ` (با خودرو: ${returnData.returnVehicleInfo})` : '';
            const returnerTxt = returnData.returnerName ? ` توسط ${returnData.returnerName}` : '';
            const healthTxt =
              returnData.healthStatus === 'repaired' ? ' [تعمیر شده و سالم]' :
              returnData.healthStatus === 'healthy' ? ' [سالم و بدون عیب]' :
              returnData.healthStatus === 'unrepaired' ? ' [تعمیر نشده]' :
              returnData.healthStatus === 'damaged' ? ' [دارای عیب یا نقص]' : '';

            newMovements.push({
              id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              productId: prod.id,
              productName: resolvedVariantName ? `${prod.name} (${resolvedVariantName})` : prod.name,
              variantId: matchedVariant?.id || item.variantId,
              variantName: resolvedVariantName,
              type: 'direct_in',
              quantity: returnedItem.quantity,
              remainingStock: prod.stock,
              invoiceNumber: targetTransfer.transferNumber,
              date: getCurrentJalaliDate(),
              note: `ورود/بازگشت به انبار (برگه ${targetTransfer.transferNumber})${returnerTxt}${vehicleTxt}${healthTxt}`,
            });
          }
        }

        return { ...item, returnedQuantity: newReturnedQty };
      }
      return item;
    });

    targetTransfer.items = updatedItems;

    // 2. تعیین وضعیت جدید حواله (کاملاً بازگشته یا بخشی بازگشته)
    const allReturned = updatedItems.every((i) => (i.returnedQuantity || 0) >= i.quantity);
    const anyReturned = updatedItems.some((i) => (i.returnedQuantity || 0) > 0);

    if (allReturned) {
      targetTransfer.status = isScrapped ? 'completed_no_return' : 'returned';
    } else if (anyReturned) {
      targetTransfer.status = 'partially_returned';
    }

    targetTransfer.returnRecords = [...(targetTransfer.returnRecords || []), returnRecord];
    targetTransfer.updatedAt = getCurrentJalaliDate();

    // 3. ذخیره‌سازی
    this.saveProducts(updatedProducts);
    if (newMovements.length > 0) {
      this.saveMovements([...newMovements, ...currentMovements]);
    }
    transfers[tIdx] = targetTransfer;
    this.saveDirectTransfers(transfers);

    // 4. ثبت در لاگ فعالیت
    this.logActivity({
      category: 'warehouse',
      actionType: 'direct_transfer_return',
      actionTitle: `ثبت ورود/بازگشت به انبار: ${targetTransfer.transferNumber}`,
      details: `آورنده: ${returnData.returnerName} | خودرو: ${returnData.returnVehicleInfo || 'نامشخص'} | تحویل‌گیرنده در انبار: ${returnData.receivedByWarehouseUser} | وضعیت: ${targetTransfer.status === 'returned' ? 'تکمیل کامل برگشت' : 'بخشی از اقلام برگشت داده شد'}`,
      severity: 'info',
      entityType: 'direct_transfer',
      entityId: targetTransfer.id,
      entityLabel: targetTransfer.transferNumber,
      metadata: {
        returnerName: returnData.returnerName || null,
        vehicleInfo: returnData.returnVehicleInfo || null,
        receivedBy: returnData.receivedByWarehouseUser || null,
        healthStatus: returnData.healthStatus || null,
        returnedItemsCount: returnData.itemsReturned.length,
        finalStatus: targetTransfer.status,
      },
    });

    this.notifyChange();
    if (skippedVariantNames.length > 0) {
      const warningMsg = `⚠️ تنوع کالاهای زیر یافت نشد و به موجودی انبار برنگشت: ${skippedVariantNames.join('، ')}`;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sepehr-toast', { detail: { message: warningMsg } }));
      }
      return { success: true, transfer: targetTransfer, message: warningMsg };
    }
    return { success: true, transfer: targetTransfer };
  },

  deleteDirectTransfer(transferId: string, returnStockToWarehouse = false): { success: boolean; message?: string } {
    const transfers = this.getDirectTransfers();
    const target = transfers.find((t) => t.id === transferId);
    if (!target) {
      return { success: false, message: 'حواله مورد نظر یافت نشد.' };
    }

    // اگر حواله در وضعیت خارج شده یا بخشی بازگشته بود و کاربر خواسته موجودی باقیمانده برگردد:
    if (
      returnStockToWarehouse &&
      (target.status === 'dispatched' || target.status === 'partially_returned')
    ) {
      const currentProducts = this.getProducts();
      const currentMovements = this.getMovements();
      const updatedProducts = [...currentProducts];
      const newMovements: StockMovement[] = [];

      for (const item of target.items) {
        if (item.isCustomAsset) continue;
        const remainingToRevert = Math.max(0, item.quantity - (item.returnedQuantity || 0));
        if (remainingToRevert > 0) {
          const pIdx = updatedProducts.findIndex((p) => p.id === item.productId);
          if (pIdx !== -1) {
            const p = { ...updatedProducts[pIdx] };
            if (item.variantId && p.hasVariants && Array.isArray(p.variants)) {
              p.variants = p.variants.map((v) =>
                v.id === item.variantId ? { ...v, stock: v.stock + remainingToRevert } : v
              );
              p.stock = p.variants.reduce((sum, v) => sum + (v.stock || 0), 0);
            } else {
              p.stock += remainingToRevert;
            }
            p.updatedAt = getCurrentJalaliDate();
            updatedProducts[pIdx] = p;

            newMovements.push({
              id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              productId: p.id,
              productName: p.name,
              variantId: item.variantId,
              variantName: item.variantName,
              type: 'direct_in',
              quantity: remainingToRevert,
              remainingStock: p.stock,
              invoiceNumber: target.transferNumber,
              date: getCurrentJalaliDate(),
              note: `برگشت موجودی به انبار بابت حذف برگه خروج مستقیم (${target.transferNumber})`,
            });
          }
        }
      }
      this.saveProducts(updatedProducts);
      if (newMovements.length > 0) {
        this.saveMovements([...newMovements, ...currentMovements]);
      }
    }

    const cleanId = String(transferId).trim();
    this.recordTombstone('directTransfers', cleanId);

    const filtered = transfers.filter((t) => t.id !== cleanId);
    this.saveDirectTransfers(filtered);

    this.logActivity({
      category: 'warehouse',
      actionType: 'delete_direct_transfer',
      actionTitle: `حذف حواله خروج مستقیم ${target.transferNumber}`,
      details: `حواله ${target.title} از سیستم حذف شد. ${returnStockToWarehouse ? 'موجودی کالاهای باقیمانده به انبار برگشت داده شد.' : ''}`,
      severity: 'critical',
      entityType: 'direct_transfer',
      entityId: cleanId,
      entityLabel: target.transferNumber,
      metadata: {
        title: target.title || null,
        receiverName: target.receiverName || null,
        stockReturned: returnStockToWarehouse,
      },
    });

    this.notifyChange();
    return { success: true };
  },

  getStorageStats() {
    let totalBytes = 0;
    Object.values(STORAGE_KEYS).forEach((key) => {
      const val = localStorage.getItem(key);
      if (val) {
        totalBytes += val.length * 2; // approx 2 bytes per utf-16 char
      }
    });
    const sizeKB = (totalBytes / 1024).toFixed(1);
    return {
      totalBytes,
      sizeKB,
    };
  },

  exportAllDataAsObject(): Record<string, any> {
    return {
      version: '1.3',
      exportDate: getCurrentJalaliDate(),
      timestamp: new Date().toISOString(),
      products: this.getProducts(),
      customers: this.getCustomers(),
      invoices: this.getInvoices(),
      purchaseInvoices: this.getPurchaseInvoices(),
      inboundReceipts: this.getInboundReceipts(),
      movements: this.getMovements(),
      settings: this.getSettings(),
      users: this.getUsers(),
      exitSlipLogs: this.getExitSlipLogs(),
      activityLogs: this.getActivityLogs(),
      directTransfers: this.getDirectTransfers(),
      savedVehicles: this.getSavedVehicles(),
      customerTransactions: this.getCustomerTransactions(),
      categories: this.getCategories(),
      currentUserId: this.getActiveUser().id,
      tombstones: this.getDeletedTombstones(),
      deletedInvoiceIds: Array.from(this.getDeletedInvoiceIds()),
    };
  },

  exportAllData(): string {
    return JSON.stringify(this.exportAllDataAsObject(), null, 2);
  },

  importAllData(jsonString: string, selectedModules?: string[]): boolean {
    const caller = this.getLoggedInUser();
    if (caller && (isReadOnlyRole(caller.role) || (caller.role !== 'admin' && !caller.permissions?.canAccessAdmin))) {
      return false;
    }
    try {
      const parsed = JSON.parse(jsonString);
      const actualData = parsed.data || parsed;
      const isSelective = Array.isArray(selectedModules) && selectedModules.length > 0;
      const modSet = new Set(selectedModules || []);
      const shouldImport = (key: string) => !isSelective || modSet.has(key);

      // Clear local tombstones for any entities being restored so they aren't filtered out
      const currentTombstones = this.getDeletedTombstones();
      const stripRestoredIds = (tombKey: keyof AppTombstones, arr: any[]) => {
        if (!Array.isArray(arr)) return;
        const activeIds = new Set(arr.map((x: any) => x?.id).filter(Boolean));
        currentTombstones[tombKey] = (currentTombstones[tombKey] || []).filter((id) => !activeIds.has(id));
      };

      if (shouldImport('products') && Array.isArray(actualData.products)) {
        stripRestoredIds('products', actualData.products);
      }
      if (shouldImport('customers') && Array.isArray(actualData.customers)) {
        stripRestoredIds('customers', actualData.customers);
        if (Array.isArray(actualData.customerTransactions)) {
          stripRestoredIds('customerTransactions', actualData.customerTransactions);
        }
      }
      if (shouldImport('invoices') && Array.isArray(actualData.invoices)) {
        stripRestoredIds('invoices', actualData.invoices);
      }
      if (shouldImport('purchaseInvoices') && Array.isArray(actualData.purchaseInvoices)) {
        stripRestoredIds('purchaseInvoices', actualData.purchaseInvoices);
        if (Array.isArray(actualData.inboundReceipts)) {
          stripRestoredIds('inboundReceipts', actualData.inboundReceipts);
        }
      }
      if (shouldImport('movements') && Array.isArray(actualData.directTransfers)) {
        stripRestoredIds('directTransfers', actualData.directTransfers);
      }
      if (shouldImport('users') && Array.isArray(actualData.users)) {
        stripRestoredIds('users', actualData.users);
      }

      safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(currentTombstones));
      safeLocalStorageSet(STORAGE_KEYS.DELETED_INVOICES, JSON.stringify(currentTombstones.invoices));

      if (shouldImport('products') && Array.isArray(actualData.products)) {
        const { products: ensured } = ensureProductCodesAndBarcodes(actualData.products);
        safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(ensured));
        if (Array.isArray(actualData.categories)) {
          safeLocalStorageSet(STORAGE_KEYS.CATEGORIES, JSON.stringify(actualData.categories));
        }
      }
      if (shouldImport('customers')) {
        if (Array.isArray(actualData.customers)) {
          safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(actualData.customers));
        }
        if (Array.isArray(actualData.customerTransactions)) {
          safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify(actualData.customerTransactions));
        }
      }
      if (shouldImport('invoices')) {
        if (Array.isArray(actualData.invoices)) {
          safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(actualData.invoices));
        }
        if (actualData.exitSlipLogs && typeof actualData.exitSlipLogs === 'object') {
          safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(actualData.exitSlipLogs));
        }
      }
      if (shouldImport('purchaseInvoices')) {
        if (Array.isArray(actualData.purchaseInvoices)) {
          safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(actualData.purchaseInvoices));
        }
        if (Array.isArray(actualData.inboundReceipts)) {
          safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(actualData.inboundReceipts));
        }
      }
      if (shouldImport('movements')) {
        if (Array.isArray(actualData.movements)) {
          safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(actualData.movements));
        }
        if (Array.isArray(actualData.directTransfers)) {
          safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify(actualData.directTransfers));
        }
        if (Array.isArray(actualData.savedVehicles)) {
          safeLocalStorageSet(STORAGE_KEYS.SAVED_VEHICLES, JSON.stringify(actualData.savedVehicles));
        }
      }
      if (shouldImport('settings') && actualData.settings && typeof actualData.settings === 'object') {
        this.saveSettings(actualData.settings);
      }
      if (shouldImport('users') && Array.isArray(actualData.users) && actualData.users.length > 0) {
        safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(actualData.users));
      }
      if (!isSelective && Array.isArray(actualData.activityLogs)) {
        safeLocalStorageSet(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(actualData.activityLogs));
      }

      this.notifyChange();
      this.pushToServer();
      return true;
    } catch (e) {
      console.error('Failed to import backup:', e);
      return false;
    }
  },

  async optimizeDatabase(): Promise<{
    success: boolean;
    cleanedOrphanSlips: number;
    cleanedTombstones: number;
    trimmedLogs: number;
    ensuredBarcodes: number;
    sizeBeforeKB: string;
    sizeAfterKB: string;
    message: string;
  }> {
    const sizeBeforeKB = this.getStorageStats().sizeKB;

    // 1. Clean orphan exitSlipLogs (belonging to deleted or proforma invoices)
    const invoices = this.getInvoices();
    const validInvoiceIds = new Set(invoices.filter((i) => !i.isProforma).map((i) => i.id));
    const rawLogs: Record<string, ExitSlipData> = this.getExitSlipLogs();
    const cleanedLogs: Record<string, ExitSlipData> = {};
    let cleanedOrphanSlips = 0;
    for (const [invId, slip] of Object.entries(rawLogs)) {
      if (validInvoiceIds.has(invId)) {
        cleanedLogs[invId] = slip;
      } else {
        cleanedOrphanSlips++;
      }
    }
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify(cleanedLogs));

    // 2. Ensure product codes & barcodes
    const products = this.getProducts();
    const { products: ensuredProducts, changed } = ensureProductCodesAndBarcodes(products);
    if (changed) {
      safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(ensuredProducts));
    }

    // 3. Purify tombstones (remove duplicates & any IDs that are currently active, cap at 500 per entity)
    const tombstones = this.getDeletedTombstones();
    const activeSets: Record<keyof AppTombstones, Set<string>> = {
      invoices: new Set(invoices.map((x) => x.id)),
      products: new Set(ensuredProducts.map((x) => x.id)),
      customers: new Set(this.getCustomers().map((x) => x.id)),
      purchaseInvoices: new Set(this.getPurchaseInvoices().map((x) => x.id)),
      inboundReceipts: new Set(this.getInboundReceipts().map((x) => x.id)),
      directTransfers: new Set(this.getDirectTransfers().map((x) => x.id)),
      savedVehicles: new Set(this.getSavedVehicles().map((x) => x.id)),
      customerTransactions: new Set(this.getCustomerTransactions().map((x) => x.id)),
      users: new Set(this.getUsers().map((x) => x.id)),
      categories: new Set(this.getCategories().map((c) => c.toLowerCase())),
    };

    let cleanedTombstones = 0;
    (Object.keys(activeSets) as Array<keyof AppTombstones>).forEach((k) => {
      const orig: string[] = tombstones[k] || [];
      const uniq: string[] = Array.from(new Set<string>(orig.map((s) => String(s).trim()).filter(Boolean)));
      const filtered = uniq
        .filter((id: string) => (k === 'categories' ? !activeSets[k].has(id.toLowerCase()) : !activeSets[k].has(id)))
        .slice(-500);
      cleanedTombstones += Math.max(0, orig.length - filtered.length);
      tombstones[k] = filtered;
    });
    safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(tombstones));
    safeLocalStorageSet(STORAGE_KEYS.DELETED_INVOICES, JSON.stringify(tombstones.invoices));

    // 4. Trim activity logs to max 500 recent items
    const logs = this.getActivityLogs();
    let trimmedLogs = 0;
    if (logs.length > 500) {
      trimmedLogs = logs.length - 500;
      safeLocalStorageSet(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(logs.slice(0, 500)));
    }

    await this.pushToServer();
    this.notifyChange();
    const sizeAfterKB = this.getStorageStats().sizeKB;

    return {
      success: true,
      cleanedOrphanSlips,
      cleanedTombstones,
      trimmedLogs,
      ensuredBarcodes: changed ? ensuredProducts.length : 0,
      sizeBeforeKB,
      sizeAfterKB,
      message: `بهینه‌سازی و یکپارچه‌سازی پایگاه‌داده با موفقیت انجام شد (حجم حافظه: ${sizeAfterKB} کیلوبایت).`,
    };
  },

  resetToDefaults() {
    const caller = this.getLoggedInUser();
    if (caller && (isReadOnlyRole(caller.role) || (caller.role !== 'admin' && !caller.permissions?.canAccessAdmin))) {
      return;
    }
    const emptyTombstones: AppTombstones = {
      invoices: [],
      products: [],
      customers: [],
      purchaseInvoices: [],
      inboundReceipts: [],
      directTransfers: [],
      savedVehicles: [],
      customerTransactions: [],
      users: [],
      categories: [],
    };
    safeLocalStorageSet(STORAGE_KEYS.TOMBSTONES, JSON.stringify(emptyTombstones));
    safeLocalStorageSet(STORAGE_KEYS.DELETED_INVOICES, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.PRODUCTS, JSON.stringify(initialProducts));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMERS, JSON.stringify(initialCustomers));
    safeLocalStorageSet(STORAGE_KEYS.INVOICES, JSON.stringify(initialInvoices));
    safeLocalStorageSet(STORAGE_KEYS.PURCHASE_INVOICES, JSON.stringify(initialPurchaseInvoices));
    safeLocalStorageSet(STORAGE_KEYS.INBOUND_RECEIPTS, JSON.stringify(initialInboundReceipts));
    safeLocalStorageSet(STORAGE_KEYS.MOVEMENTS, JSON.stringify(initialMovements));
    safeLocalStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(initialSettings));
    safeLocalStorageSet(STORAGE_KEYS.USERS, JSON.stringify(initialUsers));
    safeLocalStorageSet(STORAGE_KEYS.DIRECT_TRANSFERS, JSON.stringify(initialDirectTransfers));
    safeLocalStorageSet(STORAGE_KEYS.CUSTOMER_TRANSACTIONS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.EXIT_SLIP_LOGS, JSON.stringify({}));
    safeLocalStorageSet(STORAGE_KEYS.USER_MESSAGES, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.MESSAGE_RECIPIENTS, JSON.stringify([]));
    safeLocalStorageSet(STORAGE_KEYS.CURRENT_USER_ID, initialUsers[0].id);
    this.pushToServer();
    this.notifyChange();
  }
};
