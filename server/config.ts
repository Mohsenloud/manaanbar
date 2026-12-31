import path from 'path';
import fs from 'fs';

export const PORT = Number(process.env.PORT) || 3000;

export const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
export const DB_FILE = path.join(DATA_DIR, 'database.json');
export const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
export const MODELS_DIR = path.join(DATA_DIR, 'models');

export function ensureDataDirectories(): void {
  if (!fs.existsSync(DATA_DIR)) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      console.log(`[Database] Created persistent data directory at: ${DATA_DIR}`);
    } catch (err) {
      console.error(`[Database] Failed to create data directory ${DATA_DIR}:`, err);
    }
  }
  if (!fs.existsSync(BACKUPS_DIR)) {
    try {
      fs.mkdirSync(BACKUPS_DIR, { recursive: true });
      console.log(`[Database] Created persistent backups directory at: ${BACKUPS_DIR}`);
    } catch (err) {
      console.error(`[Database] Failed to create backups directory ${BACKUPS_DIR}:`, err);
    }
  }
  if (!fs.existsSync(MODELS_DIR)) {
    try {
      fs.mkdirSync(MODELS_DIR, { recursive: true });
    } catch (err) {
      console.error(`[Models] Failed to create models directory ${MODELS_DIR}:`, err);
    }
  }
}

export const INITIAL_ADMIN_PASSWORD = (process.env.INITIAL_ADMIN_PASSWORD || '').trim();
export const INITIAL_USER_PASSWORD = (process.env.INITIAL_USER_PASSWORD || '').trim();

export const WEAK_PASSWORDS_SET = new Set([
  '1234', '12345', '123456', '0000', '1111', '111111', '000000',
  '1234567', '12345678', 'abcdef', 'password', 'admin', 'admin123',
]);

export const MIN_STRONG_PASSWORD_LENGTH = 8;

export function isWeakPasswordServer(raw: string): boolean {
  const clean = normalizePersianDigitsServer(String(raw || '').trim()).toLowerCase();
  if (!clean || clean.length < MIN_STRONG_PASSWORD_LENGTH) return true;
  return WEAK_PASSWORDS_SET.has(clean);
}

export function hasConfiguredAdminPassword(users: any[]): boolean {
  if (!Array.isArray(users)) return false;
  return users.some(
    (u) =>
      u &&
      typeof u === 'object' &&
      u.role === 'admin' &&
      u.isActive !== false &&
      Boolean(
        (typeof u.password === 'string' && u.password.trim().length > 0) ||
          (typeof u.pin === 'string' && u.pin.trim().length > 0)
      )
  );
}

export function validateBootstrapEnvPasswords(): void {
  if (INITIAL_ADMIN_PASSWORD && isWeakPasswordServer(INITIAL_ADMIN_PASSWORD)) {
    throw new Error(
      `INITIAL_ADMIN_PASSWORD is too weak. Use a strong password with at least ${MIN_STRONG_PASSWORD_LENGTH} characters (common/default passwords are forbidden).`
    );
  }
  if (INITIAL_USER_PASSWORD && isWeakPasswordServer(INITIAL_USER_PASSWORD)) {
    throw new Error(
      `INITIAL_USER_PASSWORD is too weak. Use a strong password with at least ${MIN_STRONG_PASSWORD_LENGTH} characters (common/default passwords are forbidden).`
    );
  }
}

export function sanitizeHostHeaderServer(rawHost: unknown): string {
  const first = typeof rawHost === 'string' ? rawHost.split(',')[0].trim() : '';
  if (!first || first.length > 255) return '';
  const match = first.match(
    /^(?:([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*)|(\[[0-9a-f:.]+\]))(?::(\d{1,5}))?$/i
  );
  if (!match) return '';
  if (match[3]) {
    const port = Number(match[3]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return '';
  }
  return first;
}

export function sanitizeHttpProtocolServer(rawProto: unknown, fallback: unknown = 'http'): 'http' | 'https' {
  const first = typeof rawProto === 'string' ? rawProto.split(',')[0].trim().toLowerCase() : '';
  if (first === 'https' || first === 'http') return first;
  const fb = typeof fallback === 'string' ? fallback.trim().toLowerCase() : '';
  return fb === 'https' ? 'https' : 'http';
}

const DANGEROUS_OBJECT_KEYS_SET = new Set(['__proto__', 'constructor', 'prototype']);
export function hasDangerousObjectKeysServer(value: any, depth = 0): boolean {
  if (!value || typeof value !== 'object' || depth > 5) return false;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (hasDangerousObjectKeysServer(value[i], depth + 1)) return true;
    }
    return false;
  }
  for (const key of Object.keys(value)) {
    if (DANGEROUS_OBJECT_KEYS_SET.has(key)) return true;
    if (hasDangerousObjectKeysServer(value[key], depth + 1)) return true;
  }
  return false;
}

export function normalizePersianDigitsServer(input: string): string {
  return String(input || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function escapeTelegramHtml(val: any): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export const DEFAULT_INITIAL_DATA = {
  version: 1,
  updatedAt: new Date().toISOString(),
  products: [
    {
      id: 'prod-1',
      code: '101',
      name: 'روغن موتور اسپیدی ۴ لیتری',
      barcode: '6260123456789',
      category: 'روغن و روانکار',
      buyPrice: 420000,
      purchasePrice: 420000,
      sellPrice: 580000,
      stock: 35,
      minStockAlert: 10,
      unit: 'گالن',
      updatedAt: '۱۴۰۳/۰۶/۰۱',
      hasVariants: false,
      variants: [],
    },
    {
      id: 'prod-2',
      code: '102',
      name: 'فیلتر هوای پژو ۲۰۶ و ۲۰۷ سرکان',
      barcode: '6260987654321',
      category: 'فیلترجات',
      buyPrice: 95000,
      purchasePrice: 95000,
      sellPrice: 145000,
      stock: 8,
      minStockAlert: 15,
      unit: 'عدد',
      updatedAt: '۱۴۰۳/۰۶/۰۲',
      hasVariants: false,
      variants: [],
    },
    {
      id: 'prod-3',
      code: '103',
      name: 'لنت ترمز جلو پراید پارس لنت',
      barcode: '6260555666777',
      category: 'سیستم ترمز',
      buyPrice: 210000,
      purchasePrice: 210000,
      sellPrice: 290000,
      stock: 22,
      minStockAlert: 10,
      unit: 'دست',
      updatedAt: '۱۴۰۳/۰۶/۰۳',
      hasVariants: false,
      variants: [],
    },
    {
      id: 'prod-4',
      code: '104',
      name: 'شمع پایه کوتاه بوش اصل (آلمان)',
      barcode: '4047024123456',
      category: 'برقی و انژکتور',
      buyPrice: 160000,
      purchasePrice: 160000,
      sellPrice: 240000,
      stock: 4,
      minStockAlert: 12,
      unit: 'عدد',
      updatedAt: '۱۴۰۳/۰۶/۰۴',
      hasVariants: false,
      variants: [],
    },
  ],
  customers: [
    {
      id: 'cust-1',
      name: 'رضا کمالی',
      phone: '۰۹۱۲۳۴۵۶۷۸۹',
      address: 'تهران، میدان شوش، خیابان فداییان اسلام',
      economicCode: '',
      nationalId: '',
      postalCode: '',
      totalInvoices: 3,
      totalSpent: 4850000,
      balance: -450000,
      createdAt: '۱۴۰۳/۰۵/۱۵',
    },
    {
      id: 'cust-2',
      name: 'تعمیرگاه تخصصی کارو (حسینی)',
      phone: '۰۹۳۵۹۸۷۶۵۴۳',
      address: 'کرج، عظیمیه، بلوار کاج، نبش خیابان وصال',
      economicCode: '',
      nationalId: '',
      postalCode: '',
      totalInvoices: 5,
      totalSpent: 12400000,
      balance: 0,
      createdAt: '۱۴۰۳/۰۵/۲۰',
    },
  ],
  invoices: [],
  movements: [],
  userMessages: [],
  exitSlipLogs: {},
  deletedInvoiceIds: [],
  tombstones: {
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
  },
  categories: [
    'روغن و روانکار',
    'فیلترجات',
    'سیستم ترمز',
    'برقی و انژکتور',
    'لوازم موتوری',
    'جلوبندی و تعلیق',
    'بدنه و تزیینات',
    'رنگ و پوشش‌های صنعتی',
    'هاردنر و خشک‌کن',
    'تینر و حلال‌ها',
    'چسب و درزگیر',
    'کابل و رابط',
  ],
  settings: {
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
    invoiceFooterText: 'از خرید و اعتماد شما صمیمانه سپاسگزاریم. کالاهای دارای گارانتی تا ۲۴ ساعت پس از تحویل دارای مهلت تست سلامت می‌باشند.',
    currency: 'تومان',

    // کنترل اجزا و ماژول‌ها
    enableInventory: true,
    enableCustomers: true,
    enableReports: true,
    enablePurchases: true,
    enablePayments: true,
    enableProforma: true,
    enableDirectTransfers: true,
    enableUserMessaging: true,
    allowAllUsersToSendMessages: true,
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

    // قالب‌های مجاز چاپ
    enableStandardTemplate: true,
    enableOfficialTemplate: true,
    enableThermalTemplate: true,
    enableSimpleTemplate: true,
    defaultTemplate: 'standard',
    enableSimpleExitSlipTemplate: true,
    defaultExitSlipTemplate: 'standard',

    // روش‌های مجاز پرداخت
    enableChequePayment: true,
    enableCashPayment: true,
    enableTransferPayment: true,
    enablePosPayment: true,
    enableCreditPayment: true,

    // شبکه اجتماعی و پیام‌رسان‌ها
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
    telegramBotEnabled: false,
    telegramBotToken: '',
    telegramChatId: '',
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
    telegramCaptionTemplate: '',
    aiProvider: 'gemini',
    aiTranscriptionEngine: 'cloud',
    aiTinyAsrLang: 'fa',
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
  },
  users: [
    {
      id: 'user-1',
      username: 'admin',
      fullName: 'مدیر ارشد سیستم',
      role: 'admin',
      roleTitle: 'مدیر کل و راهبر سیستم',
      permissions: {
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
      isActive: true,
      avatarColor: 'emerald',
      phone: '۰۹۱۲۰۰۰۰۰۰۰',
      pin: INITIAL_ADMIN_PASSWORD,
      password: INITIAL_ADMIN_PASSWORD,
      mustChangePassword: Boolean(INITIAL_ADMIN_PASSWORD),
      createdAt: '۱۴۰۳/۰۱/۰۱',
    },
    {
      id: 'user-5',
      username: 'supervisor1',
      fullName: 'رضا کرمی',
      role: 'supervisor',
      roleTitle: 'سرپرست فروش و عملیات',
      permissions: {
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
      isActive: true,
      avatarColor: 'teal',
      phone: '۰۹۱۲۳۳۳۴۴۵۵',
      pin: INITIAL_USER_PASSWORD,
      password: INITIAL_USER_PASSWORD,
      mustChangePassword: Boolean(INITIAL_USER_PASSWORD),
      createdAt: '۱۴۰۳/۰۱/۰۱',
    },
    {
      id: 'user-2',
      username: 'cashier1',
      fullName: 'علی مرادی',
      role: 'cashier',
      roleTitle: 'صندوق‌دار و فروشنده',
      permissions: {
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
      isActive: true,
      avatarColor: 'blue',
      phone: '۰۹۱۲۱۱۱۲۲۳۳',
      pin: INITIAL_USER_PASSWORD,
      password: INITIAL_USER_PASSWORD,
      mustChangePassword: Boolean(INITIAL_USER_PASSWORD),
      createdAt: '۱۴۰۳/۰۱/۰۱',
    },
    {
      id: 'user-3',
      username: 'warehouse1',
      fullName: 'حسین اکبری',
      role: 'warehouse',
      roleTitle: 'انباردار (فقط مشاهده)',
      permissions: {
        canCreateInvoice: false,
        canViewInvoices: true,
        canCreatePurchaseInvoice: false,
        canViewPurchaseInvoices: true,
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
      isActive: true,
      avatarColor: 'amber',
      phone: '۰۹۱۲۵۵۵۶۶۷۷',
      pin: INITIAL_USER_PASSWORD,
      password: INITIAL_USER_PASSWORD,
      mustChangePassword: Boolean(INITIAL_USER_PASSWORD),
      createdAt: '۱۴۰۳/۰۱/۰۱',
    },
    {
      id: 'user-4',
      username: 'accountant1',
      fullName: 'مریم احمدی',
      role: 'accountant',
      roleTitle: 'حسابدار (فقط مشاهده)',
      permissions: {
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
      isActive: true,
      avatarColor: 'purple',
      phone: '۰۹۱۲۸۸۸۹۹۰۰',
      pin: INITIAL_USER_PASSWORD,
      password: INITIAL_USER_PASSWORD,
      mustChangePassword: Boolean(INITIAL_USER_PASSWORD),
      createdAt: '۱۴۰۳/۰۱/۰۱',
    },
  ],
  purchaseInvoices: [],
  inboundReceipts: [],
  activityLogs: [],
  savedVehicles: [],
  customerTransactions: [],
};
