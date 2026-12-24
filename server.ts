import express from 'express';
import http from 'http';
import https from 'https';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import dns from 'dns';
import net from 'net';
import { execFile } from 'child_process';
import { promisify } from 'util';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const execFileAsync = promisify(execFile);
import {
  testAndInitPostgres,
  loadStateFromPostgres,
  saveStateToPostgres,
  getPostgresStatus,
  testPostgresConnectionDetails,
  generatePostgresSqlDump,
  executeRawSql,
  createPostgresDbBackupRecord,
  getLastPostgresSaveError,
  exportLiveDatabaseDump,
} from './server/db';
import {
  loadNodeSyncConfig,
  saveNodeSyncConfig,
  saveNodeSyncConfigWithError,
  isNodeSyncStorageWritable,
  getEnvSyncSecretStatus,
  loadNodeSyncBaseline,
  saveNodeSyncBaseline,
  getEffectiveSyncSecret,
  verifySyncSecretHeader,
  validateSafePeerUrl,
  diffDatabases,
  detectStandbyDivergence,
  applySyncMerge,
  computeDbQuickCounts,
  computeBusinessChecksum,
  type StoredNodeSyncConfig,
  type SyncStrategy,
  type ConflictResolutionPolicy,
} from './server/syncEngine';
import {
  registerHealthRoute,
  registerDatabaseDiagnosticRoutes,
} from './server/routes/systemRoutes';

// Enforce IPv4-first DNS resolution to prevent undici / fetch hanging on Telegram IPv6 addresses
try {
  dns.setDefaultResultOrder('ipv4first');
} catch (e) {
  // ignore
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Tell Express to trust a bounded reverse-proxy hop count (Nginx -> Express) for accurate client IP resolution
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS) || 1);

// Hardening: Disable Express fingerprinting header
app.disable('x-powered-by');

// Hardening: HTTP Security Headers via Helmet
// Allows client-side PDF blobs, SVG canvas export, iframe preview, and Vite client without breaking preview
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    frameguard: false,
  })
);

// Enable JSON body parsing with reasonable limit for invoice graphics and logs
app.use(express.json({ limit: '30mb' }));
app.use(express.urlencoded({ extended: true, limit: '30mb' }));

// Hardened CORS policy: same-origin by default, optional explicit ALLOWED_ORIGINS allowlist
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function sanitizeHostHeaderServer(rawHost: unknown): string {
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

function sanitizeHttpProtocolServer(rawProto: unknown, fallback: unknown = 'http'): 'http' | 'https' {
  const first = typeof rawProto === 'string' ? rawProto.split(',')[0].trim().toLowerCase() : '';
  if (first === 'https' || first === 'http') return first;
  const fb = typeof fallback === 'string' ? fallback.trim().toLowerCase() : '';
  return fb === 'https' ? 'https' : 'http';
}

const DANGEROUS_OBJECT_KEYS_SET = new Set(['__proto__', 'constructor', 'prototype']);
function hasDangerousObjectKeysServer(value: any, depth = 0): boolean {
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

app.use((req, res, next) => {
  const origin = req.headers.origin;
  const host = sanitizeHostHeaderServer(req.headers.host);
  const forwardedHost = sanitizeHostHeaderServer(req.headers['x-forwarded-host']);
  const isSameOrigin = Boolean(
    origin &&
      (
        (host && (origin === `https://${host}` || origin === `http://${host}`)) ||
        (forwardedHost && (origin === `https://${forwardedHost}` || origin === `http://${forwardedHost}`))
      )
  );
  const isAllowedExternal = Boolean(origin && ALLOWED_ORIGINS.includes(origin));

  if (origin && (isSameOrigin || isAllowedExternal)) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Vary', 'Origin');
    res.header('Access-Control-Allow-Credentials', 'true');
  }
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Invoice-Pin, X-Invoice-Refresh');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// Hardening: Rate Limiting
// 1. General API rate limiter (protects against DoS / scraping)
const apiGeneralLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 300, // max 300 requests per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: 'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی صبر کرده و مجدداً تلاش نمایید.',
  },
});
app.use('/api/', apiGeneralLimiter);

// 2. Strict limiter for database writes & mutations (protects against flood attacks)
const dbWriteLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 300, // max 300 writes per minute per IP to prevent throttling legitimate multi-register actions
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: 'نرخ ذخیره‌سازی اطلاعات فراتر از حد مجاز است. لطفاً چند لحظه صبر نمایید.',
  },
});

const activityLogWriteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: 'تعداد ثبت گزارش رویداد بیش از حد مجاز است. لطفاً یک دقیقه صبر نمایید.',
  },
});

const telegramWebhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: { ok: false },
});

// 3. Dedicated rate limiter for authentication endpoints
const authLoginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: 'تعداد تلاش‌های ورود بیش از حد مجاز است. لطفاً یک دقیقه صبر نمایید.',
  },
});

// 4. Dedicated rate limiters for public customer web invoice links & PIN verification
const publicInvoiceFetchLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    code: 'RATE_LIMITED',
    message: 'تعداد درخواست‌های مشاهده لینک بیش از حد مجاز است. لطفاً یک دقیقه صبر نمایید.',
  },
});

const publicInvoicePinLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 15, // max 15 PIN verification attempts per IP+token in 5 minutes
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  keyGenerator: (req) => `${req.ip || 'unknown'}:${String(req.params?.token || '')}`,
  message: {
    success: false,
    code: 'PIN_RATE_LIMITED',
    pinRequired: true,
    message: 'تعداد تلاش‌های اشتباه برای وارد کردن پین‌کد بیش از حد مجاز است. لطفاً ۵ دقیقه دیگر مجدداً تلاش نمایید.',
  },
});

// Configure persistent data directory
const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'database.json');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

// Ensure data and backup directories exist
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

// Bootstrap passwords for brand-new database initialization (override via .env in production)
const INITIAL_ADMIN_PASSWORD = (process.env.INITIAL_ADMIN_PASSWORD || '').trim();
const INITIAL_USER_PASSWORD = (process.env.INITIAL_USER_PASSWORD || '').trim();

// Initial default database structure
const DEFAULT_INITIAL_DATA = {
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
      pin: INITIAL_ADMIN_PASSWORD || '1234',
      password: INITIAL_ADMIN_PASSWORD || '1234',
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
      pin: INITIAL_USER_PASSWORD || '1234',
      password: INITIAL_USER_PASSWORD || '1234',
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
      pin: INITIAL_USER_PASSWORD || '1234',
      password: INITIAL_USER_PASSWORD || '1234',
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
      pin: INITIAL_USER_PASSWORD || '1234',
      password: INITIAL_USER_PASSWORD || '1234',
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
      pin: INITIAL_USER_PASSWORD || '1234',
      password: INITIAL_USER_PASSWORD || '1234',
      createdAt: '۱۴۰۳/۰۱/۰۱',
    },
  ],
  purchaseInvoices: [],
  inboundReceipts: [],
  activityLogs: [],
  savedVehicles: [],
  customerTransactions: [],
};

// -------------------------------------------------------------
// DATABASE HARDENING & AUTOMATED BACKUP ENGINE
// -------------------------------------------------------------

function computeChecksum(obj: any): string {
  try {
    const jsonStr = typeof obj === 'string' ? obj : JSON.stringify(obj);
    return crypto.createHash('sha256').update(jsonStr).digest('hex');
  } catch {
    return '';
  }
}

function validateDatabaseSchema(data: any): { valid: boolean; error?: string } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { valid: false, error: 'قالب اطلاعات ارسالی نامعتبر است. ساختار باید یک شیء JSON استاندارد باشد.' };
  }
  const arrayKeys = [
    'products',
    'customers',
    'invoices',
    'movements',
    'users',
    'purchaseInvoices',
    'inboundReceipts',
    'activityLogs',
    'directTransfers',
    'savedVehicles',
    'customerTransactions',
    'categories',
    'userMessages',
    'deletedInvoiceIds',
  ];
  for (const key of arrayKeys) {
    if (data[key] !== undefined && !Array.isArray(data[key])) {
      return { valid: false, error: `بخش ${key} باید به صورت آرایه باشد.` };
    }
  }
  if (data.settings !== undefined && (typeof data.settings !== 'object' || Array.isArray(data.settings))) {
    return { valid: false, error: 'بخش تنظیمات سیستم نامعتبر است.' };
  }
  if (data.tombstones !== undefined && (typeof data.tombstones !== 'object' || Array.isArray(data.tombstones))) {
    return { valid: false, error: 'بخش رهگیری حذفیات (tombstones) باید یک شیء معتبر باشد.' };
  }
  if (data.exitSlipLogs !== undefined && (typeof data.exitSlipLogs !== 'object' || Array.isArray(data.exitSlipLogs))) {
    return { valid: false, error: 'بخش رهگیری برگه‌های خروج (exitSlipLogs) باید یک شیء معتبر باشد.' };
  }
  return { valid: true };
}

let lastAutoBackupTime = 0;

interface BackupRecord {
  filename: string;
  createdAt: string;
  trigger: 'auto' | 'manual' | 'startup' | 'pre-restore';
  label: string;
  sizeBytes: number;
  checksum: string;
  stats: {
    productsCount: number;
    invoicesCount: number;
    customersCount: number;
    purchaseInvoicesCount: number;
    inboundReceiptsCount: number;
    movementsCount: number;
    customerTransactionsCount: number;
    directTransfersCount: number;
    usersCount: number;
  };
}

function computeBackupStats(d: any) {
  const src = d?.data && typeof d.data === 'object' ? d.data : d || {};
  return {
    productsCount: Array.isArray(src.products) ? src.products.length : 0,
    invoicesCount: Array.isArray(src.invoices) ? src.invoices.length : 0,
    customersCount: Array.isArray(src.customers) ? src.customers.length : 0,
    purchaseInvoicesCount: Array.isArray(src.purchaseInvoices) ? src.purchaseInvoices.length : 0,
    inboundReceiptsCount: Array.isArray(src.inboundReceipts) ? src.inboundReceipts.length : 0,
    movementsCount: Array.isArray(src.movements) ? src.movements.length : 0,
    customerTransactionsCount: Array.isArray(src.customerTransactions) ? src.customerTransactions.length : 0,
    directTransfersCount: Array.isArray(src.directTransfers) ? src.directTransfers.length : 0,
    usersCount: Array.isArray(src.users) ? src.users.length : 0,
  };
}

const SENSITIVE_SETTING_KEYS_TO_PRESERVE = [
  'telegramBotToken',
  'telegramWebhookSecret',
  'telegramProxyUrl',
  'telegramApiUrl',
  'aiApiKey',
] as const;

interface RestoreMergeMeta {
  state: any;
  credentialsPreservedCount: number;
  preservedAdminFallback: boolean;
  secretsPreservedKeys: string[];
  usersWithoutPasswordCount: number;
}

function reconcileRestoredUsers(
  currentUsersRaw: any[],
  incomingUsersRaw: any[]
): {
  users: any[];
  credentialsPreservedCount: number;
  preservedAdminFallback: boolean;
  usersWithoutPasswordCount: number;
} {
  const currentUsers = Array.isArray(currentUsersRaw) ? currentUsersRaw.filter((u) => u && typeof u === 'object') : [];
  const incomingUsers = Array.isArray(incomingUsersRaw) ? incomingUsersRaw.filter((u) => u && typeof u === 'object') : [];

  if (incomingUsers.length === 0) {
    return {
      users: currentUsers.length > 0 ? currentUsers : DEFAULT_INITIAL_DATA.users,
      credentialsPreservedCount: currentUsers.length,
      preservedAdminFallback: currentUsers.length > 0,
      usersWithoutPasswordCount: 0,
    };
  }

  const byId = new Map<string, any>();
  const byUsername = new Map<string, any>();
  for (const cu of currentUsers) {
    const id = String(cu?.id || '').trim();
    const uname = String(cu?.username || '').trim().toLowerCase();
    if (id) byId.set(id, cu);
    if (uname) byUsername.set(uname, cu);
  }

  let credentialsPreservedCount = 0;
  let usersWithoutPasswordCount = 0;

  const mergedUsers = incomingUsers.map((u) => {
    const { hasPassword: _hp, ...cleanUser } = u;
    const id = String(cleanUser?.id || '').trim();
    const uname = String(cleanUser?.username || '').trim().toLowerCase();
    const prev = (id && byId.get(id)) || (uname && byUsername.get(uname)) || null;

    const incomingPass = typeof cleanUser.password === 'string' ? cleanUser.password.trim() : '';
    const incomingPin = typeof cleanUser.pin === 'string' ? cleanUser.pin.trim() : '';
    const prevPass = typeof prev?.password === 'string' ? prev.password.trim() : '';
    const prevPin = typeof prev?.pin === 'string' ? prev.pin.trim() : '';

    let nextPassword = '';
    let nextPin = '';

    if (incomingPass || incomingPin) {
      nextPassword = incomingPass
        ? (isHashedSecret(incomingPass) ? incomingPass : hashSecret(incomingPass))
        : (isHashedSecret(incomingPin) ? incomingPin : hashSecret(incomingPin));
      nextPin = incomingPin
        ? (isHashedSecret(incomingPin) ? incomingPin : hashSecret(incomingPin))
        : nextPassword;
    } else if (prevPass || prevPin) {
      nextPassword = prevPass
        ? (isHashedSecret(prevPass) ? prevPass : hashSecret(prevPass))
        : (isHashedSecret(prevPin) ? prevPin : hashSecret(prevPin));
      nextPin = prevPin
        ? (isHashedSecret(prevPin) ? prevPin : hashSecret(prevPin))
        : nextPassword;
      credentialsPreservedCount += 1;
    } else {
      usersWithoutPasswordCount += 1;
    }

    const role = String(cleanUser.role || 'cashier');
    const normalizedPerms = normalizeUserPermissionsServer(role, cleanUser.permissions);

    return {
      ...cleanUser,
      role,
      permissions: normalizedPerms,
      ...(nextPassword ? { password: nextPassword } : {}),
      ...(nextPin ? { pin: nextPin } : {}),
    };
  });

  // Never allow a restore to leave the server with zero active loginable admins
  const hasLoginableActiveAdmin = mergedUsers.some(
    (u) => u?.role === 'admin' && u?.isActive !== false && Boolean(u?.password || u?.pin)
  );
  let preservedAdminFallback = false;
  if (!hasLoginableActiveAdmin) {
    const existingAdmins = currentUsers.filter(
      (u) => u?.role === 'admin' && u?.isActive !== false && Boolean(u?.password || u?.pin)
    );
    if (existingAdmins.length > 0) {
      const existingIds = new Set(mergedUsers.map((u) => String(u?.id || '').trim()).filter(Boolean));
      const existingUnames = new Set(mergedUsers.map((u) => String(u?.username || '').trim().toLowerCase()).filter(Boolean));
      for (const admin of existingAdmins) {
        const aid = String(admin?.id || '').trim();
        const auname = String(admin?.username || '').trim().toLowerCase();
        if (!existingIds.has(aid) && !existingUnames.has(auname)) {
          mergedUsers.push(admin);
          existingIds.add(aid);
          existingUnames.add(auname);
          preservedAdminFallback = true;
        }
      }
      // If matching admin ID/username existed in mergedUsers but lacked password, restore from existingAdmin above (already handled)
      // Double check in case an existing admin was marked isActive: false inside a broken backup
      const stillNoActiveAdmin = !mergedUsers.some(
        (u) => u?.role === 'admin' && u?.isActive !== false && Boolean(u?.password || u?.pin)
      );
      if (stillNoActiveAdmin) {
        const firstExistingAdmin = existingAdmins[0];
        const matchIdx = mergedUsers.findIndex(
          (u) =>
            String(u?.id || '').trim() === String(firstExistingAdmin?.id || '').trim() ||
            String(u?.username || '').trim().toLowerCase() === String(firstExistingAdmin?.username || '').trim().toLowerCase()
        );
        if (matchIdx >= 0) {
          mergedUsers[matchIdx] = {
            ...mergedUsers[matchIdx],
            role: 'admin',
            isActive: true,
            permissions: normalizeUserPermissionsServer('admin', mergedUsers[matchIdx].permissions),
            password: mergedUsers[matchIdx].password || firstExistingAdmin.password,
            pin: mergedUsers[matchIdx].pin || firstExistingAdmin.pin,
          };
          preservedAdminFallback = true;
        }
      }
    }
  }

  return {
    users: mergedUsers,
    credentialsPreservedCount,
    preservedAdminFallback,
    usersWithoutPasswordCount,
  };
}

function reconcileRestoredSettings(
  currentSettings: any,
  incomingSettings: any,
  isSelective: boolean
): { settings: any; secretsPreservedKeys: string[] } {
  const prev = currentSettings && typeof currentSettings === 'object' ? currentSettings : {};
  const next = incomingSettings && typeof incomingSettings === 'object' ? incomingSettings : {};
  const merged: Record<string, any> = {
    ...DEFAULT_INITIAL_DATA.settings,
    ...(isSelective ? prev : {}),
    ...next,
  };

  const secretsPreservedKeys: string[] = [];
  for (const key of SENSITIVE_SETTING_KEYS_TO_PRESERVE) {
    const incomingVal = String(next[key] ?? '').trim();
    const prevVal = String(prev[key] ?? '').trim();
    if (!incomingVal && prevVal) {
      merged[key] = prevVal;
      secretsPreservedKeys.push(key);
    }
  }

  const prevProfiles = Array.isArray(prev.aiProfiles) ? prev.aiProfiles : [];
  const nextProfiles = Array.isArray(next.aiProfiles) ? next.aiProfiles : null;
  if (nextProfiles && nextProfiles.length > 0) {
    const prevKeyById = new Map<string, string>();
    for (const p of prevProfiles) {
      if (p?.id && p?.apiKey) prevKeyById.set(String(p.id), String(p.apiKey));
    }
    merged.aiProfiles = nextProfiles.map((p: any) => {
      if (!p || typeof p !== 'object') return p;
      const incomingProfKey = String(p.apiKey || '').trim();
      const preservedProfKey = !incomingProfKey && p.id ? prevKeyById.get(String(p.id)) : '';
      return preservedProfKey ? { ...p, apiKey: preservedProfKey } : p;
    });
  } else if (isSelective && prevProfiles.length > 0) {
    merged.aiProfiles = prevProfiles;
  }

  merged.updatedAt = new Date().toISOString();
  return { settings: merged, secretsPreservedKeys };
}

function prepareRestoredDatabaseStateWithMeta(
  currentDb: any,
  targetData: any,
  selectedModules?: string[]
): RestoreMergeMeta {
  const isSelective = Array.isArray(selectedModules) && selectedModules.length > 0;
  const modSet = new Set(selectedModules || []);

  const base = isSelective ? { ...currentDb } : { ...DEFAULT_INITIAL_DATA, ...targetData };
  let credentialsPreservedCount = 0;
  let preservedAdminFallback = false;
  let usersWithoutPasswordCount = 0;
  let secretsPreservedKeys: string[] = [];

  if (isSelective) {
    if (modSet.has('products')) {
      base.products = Array.isArray(targetData.products) ? targetData.products : [];
      if (Array.isArray(targetData.categories)) base.categories = targetData.categories;
    }
    if (modSet.has('invoices')) {
      base.invoices = Array.isArray(targetData.invoices) ? targetData.invoices : [];
      if (targetData.exitSlipLogs && typeof targetData.exitSlipLogs === 'object') {
        base.exitSlipLogs = targetData.exitSlipLogs;
      }
    }
    if (modSet.has('purchaseInvoices')) {
      base.purchaseInvoices = Array.isArray(targetData.purchaseInvoices) ? targetData.purchaseInvoices : [];
      base.inboundReceipts = Array.isArray(targetData.inboundReceipts) ? targetData.inboundReceipts : [];
    }
    if (modSet.has('customers')) {
      base.customers = Array.isArray(targetData.customers) ? targetData.customers : [];
      base.customerTransactions = Array.isArray(targetData.customerTransactions) ? targetData.customerTransactions : [];
    }
    if (modSet.has('movements')) {
      base.movements = Array.isArray(targetData.movements) ? targetData.movements : [];
      base.directTransfers = Array.isArray(targetData.directTransfers) ? targetData.directTransfers : [];
      base.savedVehicles = Array.isArray(targetData.savedVehicles) ? targetData.savedVehicles : [];
    }
    if (modSet.has('users') && Array.isArray(targetData.users) && targetData.users.length > 0) {
      const reconciled = reconcileRestoredUsers(currentDb?.users, targetData.users);
      base.users = reconciled.users;
      credentialsPreservedCount = reconciled.credentialsPreservedCount;
      preservedAdminFallback = reconciled.preservedAdminFallback;
      usersWithoutPasswordCount = reconciled.usersWithoutPasswordCount;
    }
    if (modSet.has('settings') && targetData.settings && typeof targetData.settings === 'object') {
      const reconciledSettings = reconcileRestoredSettings(currentDb?.settings, targetData.settings, true);
      base.settings = reconciledSettings.settings;
      secretsPreservedKeys = reconciledSettings.secretsPreservedKeys;
    }
  } else {
    const reconciled = reconcileRestoredUsers(currentDb?.users, targetData?.users);
    base.users = reconciled.users;
    credentialsPreservedCount = reconciled.credentialsPreservedCount;
    preservedAdminFallback = reconciled.preservedAdminFallback;
    usersWithoutPasswordCount = reconciled.usersWithoutPasswordCount;

    if (targetData.settings && typeof targetData.settings === 'object') {
      const reconciledSettings = reconcileRestoredSettings(currentDb?.settings, targetData.settings, false);
      base.settings = reconciledSettings.settings;
      secretsPreservedKeys = reconciledSettings.secretsPreservedKeys;
    } else if (currentDb?.settings && typeof currentDb.settings === 'object') {
      const reconciledSettings = reconcileRestoredSettings(currentDb?.settings, {}, false);
      base.settings = reconciledSettings.settings;
      secretsPreservedKeys = reconciledSettings.secretsPreservedKeys;
    }
  }

  // Purify tombstones: any ID present in the restored collections MUST be removed from tombstones
  // so restored items are never filtered out or re-deleted by client sync!
  const activeProductIds = new Set<string>((base.products || []).map((x: any) => String(x?.id || '')).filter(Boolean));
  const activeInvoiceIds = new Set<string>((base.invoices || []).map((x: any) => String(x?.id || '')).filter(Boolean));
  const activeCustomerIds = new Set<string>((base.customers || []).map((x: any) => String(x?.id || '')).filter(Boolean));
  const activePurchaseIds = new Set<string>((base.purchaseInvoices || []).map((x: any) => String(x?.id || '')).filter(Boolean));
  const activeInboundIds = new Set<string>((base.inboundReceipts || []).map((x: any) => String(x?.id || '')).filter(Boolean));
  const activeTransferIds = new Set<string>((base.directTransfers || []).map((x: any) => String(x?.id || '')).filter(Boolean));
  const activeVehicleIds = new Set<string>((base.savedVehicles || []).map((x: any) => String(x?.id || '')).filter(Boolean));
  const activeTxnIds = new Set<string>((base.customerTransactions || []).map((x: any) => String(x?.id || '')).filter(Boolean));
  const activeUserIds = new Set<string>((base.users || []).map((x: any) => String(x?.id || '')).filter(Boolean));
  const normCatKey = (c: any) =>
    String(c || '')
      .replace(/[\u200B\uFEFF]/g, '')
      .replace(/[يیى]/g, 'ی')
      .replace(/[كک]/g, 'ک')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  const activeCats = new Set<string>((base.categories || []).map((c: string) => normCatKey(c)).filter(Boolean));

  const rawTombstones = isSelective ? (currentDb?.tombstones || {}) : (targetData?.tombstones || {});
  const filterTomb = (arr: any, activeSet: Set<string>) =>
    Array.isArray(arr) ? arr.filter((id: string) => typeof id === 'string' && !activeSet.has(id.trim())) : [];

  const cleanTombstones = {
    invoices: filterTomb(rawTombstones.invoices, activeInvoiceIds),
    products: filterTomb(rawTombstones.products, activeProductIds),
    customers: filterTomb(rawTombstones.customers, activeCustomerIds),
    purchaseInvoices: filterTomb(rawTombstones.purchaseInvoices, activePurchaseIds),
    inboundReceipts: filterTomb(rawTombstones.inboundReceipts, activeInboundIds),
    directTransfers: filterTomb(rawTombstones.directTransfers, activeTransferIds),
    savedVehicles: filterTomb(rawTombstones.savedVehicles, activeVehicleIds),
    customerTransactions: filterTomb(rawTombstones.customerTransactions, activeTxnIds),
    users: filterTomb(rawTombstones.users, activeUserIds),
    categories: Array.isArray(rawTombstones.categories)
      ? rawTombstones.categories.filter((c: string) => {
          const k = normCatKey(c);
          return Boolean(k) && k !== 'عمومی' && !activeCats.has(k);
        })
      : [],
  };

  base.tombstones = cleanTombstones;
  base.deletedInvoiceIds = cleanTombstones.invoices;

  const currentRev = typeof currentDb?.revision === 'number' ? currentDb.revision : 1;
  const targetRev = typeof targetData?.revision === 'number' ? targetData.revision : 1;
  base.revision = Math.max(currentRev, targetRev) + 5;
  base.updatedAt = new Date().toISOString();

  return {
    state: base,
    credentialsPreservedCount,
    preservedAdminFallback,
    secretsPreservedKeys,
    usersWithoutPasswordCount,
  };
}

function prepareRestoredDatabaseState(currentDb: any, targetData: any, selectedModules?: string[]): any {
  return prepareRestoredDatabaseStateWithMeta(currentDb, targetData, selectedModules).state;
}

function pruneOldBackups(maxKeep = 30) {
  try {
    if (!fs.existsSync(BACKUPS_DIR)) return;
    const files = fs
      .readdirSync(BACKUPS_DIR)
      .filter((f) => f.endsWith('.json'))
      .sort((a, b) => b.localeCompare(a));

    if (files.length > maxKeep) {
      const toDelete = files.slice(maxKeep);
      for (const f of toDelete) {
        try {
          fs.unlinkSync(path.join(BACKUPS_DIR, f));
          console.log(`[Backup Retention] Pruned old backup: ${f}`);
        } catch {}
      }
    }
  } catch (err) {
    console.error('[Backup Retention] Error pruning old backups:', err);
  }
}

function createBackup(
  trigger: 'auto' | 'manual' | 'startup' | 'pre-restore' = 'auto',
  label: string = 'پشتیبان سیستم',
  dataToSave?: any
): { success: boolean; filename?: string; error?: string } {
  try {
    if (!fs.existsSync(BACKUPS_DIR)) {
      fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    }

    const currentData =
      dataToSave && typeof dataToSave === 'object' && Array.isArray(dataToSave.products)
        ? dataToSave
        : readDatabaseRaw();
    const timestamp = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const timeStr = `${timestamp.getFullYear()}-${pad(timestamp.getMonth() + 1)}-${pad(timestamp.getDate())}_${pad(timestamp.getHours())}-${pad(timestamp.getMinutes())}-${pad(timestamp.getSeconds())}`;
    const filename = `backup_${timeStr}_${trigger}.json`;
    const targetPath = path.join(BACKUPS_DIR, filename);

    const dataChecksum = computeChecksum(currentData);
    const backupEnvelope = {
      backupVersion: 1,
      createdAt: timestamp.toISOString(),
      trigger,
      label,
      checksum: dataChecksum,
      stats: computeBackupStats(currentData),
      data: currentData,
    };

    const tempFile = `${targetPath}.tmp.${Date.now()}`;
    fs.writeFileSync(tempFile, JSON.stringify(backupEnvelope, null, 2), 'utf-8');
    fs.renameSync(tempFile, targetPath);

    lastAutoBackupTime = Date.now();
    pruneOldBackups(30);

    // Also persist snapshot record in PostgreSQL db_backups table if connected
    if (getPostgresStatus().connected) {
      createPostgresDbBackupRecord(label, currentData).catch(() => {});
    }

    console.log(`[Backup Engine] Successfully created ${trigger} backup: ${filename} (${label})`);
    return { success: true, filename };
  } catch (err: any) {
    console.error('[Backup Engine] Failed to create backup:', err);
    return { success: false, error: err.message };
  }
}

function getBackupsList(): BackupRecord[] {
  try {
    if (!fs.existsSync(BACKUPS_DIR)) return [];
    const files = fs
      .readdirSync(BACKUPS_DIR)
      .filter((f) => f.endsWith('.json'))
      .sort((a, b) => b.localeCompare(a));

    const list: BackupRecord[] = [];
    for (const f of files) {
      try {
        const fullPath = path.join(BACKUPS_DIR, f);
        const stat = fs.statSync(fullPath);
        const content = fs.readFileSync(fullPath, 'utf-8');
        const parsed = JSON.parse(content);

        const isEnvelope = parsed.backupVersion && parsed.data;
        const trigger = isEnvelope ? parsed.trigger : 'manual';
        const label = isEnvelope ? parsed.label : 'نسخه پشتیبان سرور';
        const createdAt = isEnvelope ? parsed.createdAt : stat.mtime.toISOString();
        const checksum = isEnvelope ? parsed.checksum : computeChecksum(content);
        const computedStats = computeBackupStats(parsed);
        const stats =
          isEnvelope && parsed.stats
            ? { ...computedStats, ...parsed.stats }
            : computedStats;

        list.push({
          filename: f,
          createdAt,
          trigger,
          label,
          sizeBytes: stat.size,
          checksum,
          stats,
        });
      } catch (err) {
        console.warn(`[Backup Engine] Skipped invalid backup file ${f}:`, err);
      }
    }
    return list;
  } catch (err) {
    console.error('[Backup Engine] Error listing backups:', err);
    return [];
  }
}

function restoreFromLatestBackup(): any | null {
  try {
    if (!fs.existsSync(BACKUPS_DIR)) return null;
    const files = fs
      .readdirSync(BACKUPS_DIR)
      .filter((f) => f.endsWith('.json'))
      .sort((a, b) => b.localeCompare(a));

    for (const file of files) {
      try {
        const filePath = path.join(BACKUPS_DIR, file);
        const content = fs.readFileSync(filePath, 'utf-8');
        const parsed = JSON.parse(content);
        const actualData = parsed.data || parsed;
        if (actualData && Array.isArray(actualData.products)) {
          console.log(`[Database Auto-Recovery] Restoring healthy snapshot from: ${file}`);
          writeDatabase(actualData, false);
          return actualData;
        }
      } catch (e) {
        console.warn(`[Database Auto-Recovery] Candidate ${file} unreadable, trying next:`, e);
      }
    }
  } catch (err) {
    console.error('[Database Auto-Recovery] Error during backup search:', err);
  }
  return null;
}

// Internal raw read without triggering recovery loops
function readDatabaseRaw(): any {
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      if (raw && raw.trim().length > 0) {
        const parsed = JSON.parse(raw);
        return {
          ...DEFAULT_INITIAL_DATA,
          ...parsed,
          settings: {
            ...DEFAULT_INITIAL_DATA.settings,
            ...(parsed.settings || {}),
            warehouses: Array.isArray(parsed.settings?.warehouses) && parsed.settings.warehouses.length > 0
              ? parsed.settings.warehouses
              : DEFAULT_INITIAL_DATA.settings.warehouses,
          },
        };
      }
    } catch {}
  }
  return JSON.parse(JSON.stringify(DEFAULT_INITIAL_DATA));
}

// Thread-safe atomic file persistence with auto-recovery
function readDatabase() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      if (raw && raw.trim().length > 0) {
        const parsed = JSON.parse(raw);
        return {
          ...DEFAULT_INITIAL_DATA,
          ...parsed,
          settings: {
            ...DEFAULT_INITIAL_DATA.settings,
            ...(parsed.settings || {}),
            warehouses: Array.isArray(parsed.settings?.warehouses) && parsed.settings.warehouses.length > 0
              ? parsed.settings.warehouses
              : DEFAULT_INITIAL_DATA.settings.warehouses,
          },
        };
      }
    }
  } catch (err) {
    console.error('[Database Integrity ALERT] Corrupted database.json detected! Initiating automatic recovery...', err);
    try {
      const corruptArchive = path.join(DATA_DIR, `database.corrupt.${Date.now()}.json`);
      fs.copyFileSync(DB_FILE, corruptArchive);
      console.log(`[Database Integrity] Corrupted file preserved at: ${corruptArchive}`);
    } catch {}

    const recovered = restoreFromLatestBackup();
    if (recovered) {
      return recovered;
    }
  }

  // Initialize DB if not present
  const freshInitial = JSON.parse(JSON.stringify(DEFAULT_INITIAL_DATA));
  writeDatabase(freshInitial, false);
  return freshInitial;
}

let convergedDbCache: {
  data: any;
  source: 'postgresql' | 'local-file';
  loadedAt: number;
  fileMtimeMs: number;
} | null = null;
const CONVERGED_CACHE_TTL_MS = 2000;

function getDbFileMtimeMs(): number {
  try {
    if (fs.existsSync(DB_FILE)) {
      return fs.statSync(DB_FILE).mtimeMs;
    }
  } catch {}
  return 0;
}

async function getDbFileMtimeMsAsync(): Promise<number> {
  try {
    const stat = await fs.promises.stat(DB_FILE);
    return stat.mtimeMs;
  } catch {
    return 0;
  }
}

function updateConvergedDbCache(data: any, source: 'postgresql' | 'local-file', knownMtimeMs?: number) {
  if (!data || typeof data !== 'object') return;
  convergedDbCache = {
    data,
    source,
    loadedAt: Date.now(),
    fileMtimeMs: knownMtimeMs !== undefined ? knownMtimeMs : getDbFileMtimeMs(),
  };
}

function prepareDatabasePayload(data: any, autoIncrementRev = false): any {
  const currentRev = typeof data.revision === 'number' ? data.revision : 1;
  const nowIso = new Date().toISOString();
  const { checksum: _prevChecksum, ...payloadWithoutChecksum } = data;
  const payload: any = {
    ...payloadWithoutChecksum,
    revision: autoIncrementRev ? currentRev + 1 : currentRev,
    updatedAt: data.updatedAt || nowIso,
  };
  const canonicalForHash = JSON.stringify(payload);
  payload.checksum = crypto.createHash('sha256').update(canonicalForHash).digest('hex');
  data.checksum = payload.checksum;
  data.revision = payload.revision;
  return payload;
}

function scheduleDeferredAutoSnapshot(allowAutoSnapshot: boolean, payload: any): void {
  if (allowAutoSnapshot && (Date.now() - lastAutoBackupTime > 4 * 60 * 60 * 1000 || lastAutoBackupTime === 0)) {
    lastAutoBackupTime = Date.now();
    setImmediate(() => {
      try {
        createBackup('auto', 'پشتیبان‌گیری خودکار دوره‌ای سیستم', payload);
      } catch (snapErr) {
        console.warn('[Database] Deferred auto-snapshot error:', snapErr);
      }
    });
  }
}

function writeDatabase(data: any, allowAutoSnapshot = true, autoIncrementRev = false): boolean {
  try {
    const payload = prepareDatabasePayload(data, autoIncrementRev);
    const finalJson = JSON.stringify(payload, null, 2);
    const tempFile = `${DB_FILE}.tmp.${Date.now()}.${Math.random().toString(36).substring(2, 7)}`;
    fs.writeFileSync(tempFile, finalJson, 'utf-8');
    fs.renameSync(tempFile, DB_FILE);

    updateConvergedDbCache(payload, 'local-file');
    scheduleDeferredAutoSnapshot(allowAutoSnapshot, payload);

    return true;
  } catch (err) {
    console.error('[Database] Failed to write database file:', err);
    return false;
  }
}

async function writeDatabaseAsync(data: any, allowAutoSnapshot = true, autoIncrementRev = false): Promise<boolean> {
  try {
    const payload = prepareDatabasePayload(data, autoIncrementRev);
    const finalJson = JSON.stringify(payload, null, 2);
    const tempFile = `${DB_FILE}.tmp.${Date.now()}.${Math.random().toString(36).substring(2, 7)}`;
    await fs.promises.writeFile(tempFile, finalJson, 'utf-8');
    await fs.promises.rename(tempFile, DB_FILE);
    const mtimeMs = await getDbFileMtimeMsAsync();

    updateConvergedDbCache(payload, 'local-file', mtimeMs);
    scheduleDeferredAutoSnapshot(allowAutoSnapshot, payload);

    return true;
  } catch (err) {
    console.error('[Database] Failed to write database file (async):', err);
    return false;
  }
}

// -------------------------------------------------------------
// AUTHENTICATION, PASSWORD HASHING (SCRYPT), SESSION & RBAC
// -------------------------------------------------------------

const SESSION_COOKIE_NAME = 'mana_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const SESSION_SECRET_FILE = path.join(DATA_DIR, '.session_secret');

function loadOrCreateSessionSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) return envSecret;
  try {
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const existing = fs.readFileSync(SESSION_SECRET_FILE, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_FILE, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = loadOrCreateSessionSecret();

function isHashedSecret(val?: string): boolean {
  return typeof val === 'string' && val.startsWith('scrypt$') && val.split('$').length === 3;
}

function hashSecret(plain: string): string {
  const clean = String(plain || '').trim();
  if (!clean) return '';
  if (isHashedSecret(clean)) return clean;
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifySecret(plain: string, stored?: string): boolean {
  const candidate = String(plain || '').trim();
  const target = String(stored || '').trim();
  if (!candidate || !target) return false;

  if (isHashedSecret(target)) {
    const parts = target.split('$');
    const salt = parts[1];
    const hashHex = parts[2];
    if (!salt || !hashHex) return false;
    try {
      const derived = crypto.scryptSync(candidate, salt, 64);
      const storedBuf = Buffer.from(hashHex, 'hex');
      if (derived.length !== storedBuf.length) return false;
      return crypto.timingSafeEqual(derived, storedBuf);
    } catch {
      return false;
    }
  }

  // Backward-compatible verification for legacy plaintext passwords (upgraded on login/startup)
  const candBuf = Buffer.from(candidate, 'utf-8');
  const targetBuf = Buffer.from(target, 'utf-8');
  if (candBuf.length !== targetBuf.length) return false;
  return crypto.timingSafeEqual(candBuf, targetBuf);
}

function normalizePersianDigitsServer(input: string): string {
  return String(input || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

function ensureUsersPasswordsHashed(users: any[]): { users: any[]; changed: boolean } {
  if (!Array.isArray(users)) return { users: [], changed: false };
  let changed = false;
  const updated = users.map((u) => {
    if (!u || typeof u !== 'object') return u;
    const clone = { ...u };
    const rawPass = typeof clone.password === 'string' ? clone.password.trim() : '';
    const rawPin = typeof clone.pin === 'string' ? clone.pin.trim() : '';

    if (rawPass && !isHashedSecret(rawPass)) {
      clone.password = hashSecret(rawPass);
      changed = true;
    } else if (!rawPass && rawPin) {
      clone.password = isHashedSecret(rawPin) ? rawPin : hashSecret(rawPin);
      changed = true;
    }

    if (rawPin && !isHashedSecret(rawPin)) {
      clone.pin = rawPin === rawPass && clone.password ? clone.password : hashSecret(rawPin);
      changed = true;
    }
    return clone;
  });
  return { users: updated, changed };
}

const DEFAULT_ROLE_PERMISSIONS_SERVER: Record<string, Record<string, boolean>> = {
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

function normalizeUserPermissionsServer(role: string, perms?: Record<string, any> | null): Record<string, boolean> {
  const safeRole = String(role || 'custom');
  const defaults = DEFAULT_ROLE_PERMISSIONS_SERVER[safeRole] || DEFAULT_ROLE_PERMISSIONS_SERVER.custom;
  if (safeRole === 'admin') {
    return { ...DEFAULT_ROLE_PERMISSIONS_SERVER.admin };
  }
  if (safeRole === 'warehouse') {
    return { ...DEFAULT_ROLE_PERMISSIONS_SERVER.warehouse };
  }
  const p = perms && typeof perms === 'object' ? perms : {};
  const isStrictAccountant = safeRole === 'accountant';
  const isRestrictedFromBuyPrices = safeRole === 'cashier';

  return {
    canCreateInvoice: isStrictAccountant ? false : Boolean(p.canCreateInvoice ?? defaults.canCreateInvoice),
    canViewInvoices: Boolean(p.canViewInvoices ?? defaults.canViewInvoices),
    canCreatePurchaseInvoice: isStrictAccountant ? false : Boolean(p.canCreatePurchaseInvoice ?? defaults.canCreatePurchaseInvoice),
    canViewPurchaseInvoices: Boolean(
      p.canViewPurchaseInvoices ?? defaults.canViewPurchaseInvoices ?? (p.canViewInvoices || p.canManageInventory)
    ),
    canSettleInvoices: isStrictAccountant
      ? false
      : Boolean(p.canSettleInvoices ?? defaults.canSettleInvoices ?? (p.canCreateInvoice || p.canViewReports)),
    canDeleteInvoice: isStrictAccountant ? false : Boolean(p.canDeleteInvoice ?? defaults.canDeleteInvoice),
    canManageInventory: isStrictAccountant ? false : Boolean(p.canManageInventory ?? defaults.canManageInventory),
    canManageCustomers: Boolean(p.canManageCustomers ?? defaults.canManageCustomers),
    canViewPayments: Boolean(
      p.canViewPayments ??
        defaults.canViewPayments ??
        (p.canManageCustomers || p.canViewReports || p.canSettleInvoices)
    ),
    canViewReports: Boolean(p.canViewReports ?? defaults.canViewReports),
    canViewBuyPrices: isRestrictedFromBuyPrices
      ? false
      : isStrictAccountant
        ? true
        : Boolean(p.canViewBuyPrices ?? defaults.canViewBuyPrices),
    canAccessAdmin: isStrictAccountant ? false : Boolean(p.canAccessAdmin ?? defaults.canAccessAdmin),
    canManageUsers: isStrictAccountant ? false : Boolean(p.canManageUsers ?? defaults.canManageUsers),
  };
}

function verifyUserPasswordServer(user: any, rawPassword: string): boolean {
  const raw = String(rawPassword || '').trim();
  if (!user || !raw) return false;
  const normalized = normalizePersianDigitsServer(raw);
  const storedPass = user.password || user.pin;
  if (!storedPass) return false;
  if (verifySecret(raw, storedPass) || (normalized !== raw && verifySecret(normalized, storedPass))) {
    return true;
  }
  if (user.pin && user.pin !== storedPass) {
    if (verifySecret(raw, user.pin) || (normalized !== raw && verifySecret(normalized, user.pin))) {
      return true;
    }
  }
  return false;
}

function getSharePinEncryptionKey(): Buffer {
  return crypto.createHash('sha256').update(`${SESSION_SECRET}:share-pin-v1`).digest();
}

function encryptSharePinServer(plainPin?: string): string | undefined {
  const clean = String(plainPin || '').trim();
  if (!clean) return undefined;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSharePinEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `encv1$${iv.toString('hex')}$${tag.toString('hex')}$${enc.toString('hex')}`;
}

function decryptSharePinServer(stored?: string): string | undefined {
  if (!stored || typeof stored !== 'string' || !stored.startsWith('encv1$')) return undefined;
  const parts = stored.split('$');
  if (parts.length !== 4) return undefined;
  try {
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const enc = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getSharePinEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return undefined;
  }
}

function sealShareLinkServer(link: any, prevLink?: any): any {
  if (!link || typeof link !== 'object') return link;
  const { pinHash: _ph, pinCodeEncrypted: _pce, pinCode: incomingRawPin, ...rest } = link;
  const result: any = { ...rest };

  if (incomingRawPin !== undefined) {
    const cleanPin = String(incomingRawPin || '').trim();
    if (cleanPin) {
      result.pinHash = hashSecret(cleanPin);
      result.pinCodeEncrypted = encryptSharePinServer(cleanPin);
      return result;
    }
    if (!result.pinRequired) {
      result.pinRequired = false;
      return result;
    }
    // Fall through to preserve existing prevLink PIN when pinRequired=true and empty string was sent
  }

  if (prevLink && typeof prevLink === 'object' && (!link.token || prevLink.token === link.token)) {
    if (prevLink.pinHash && prevLink.pinCodeEncrypted) {
      result.pinHash = prevLink.pinHash;
      result.pinCodeEncrypted = prevLink.pinCodeEncrypted;
      return result;
    } else if (typeof prevLink.pinCode === 'string' && prevLink.pinCode.trim()) {
      const legacyPin = prevLink.pinCode.trim();
      result.pinHash = hashSecret(legacyPin);
      result.pinCodeEncrypted = encryptSharePinServer(legacyPin);
      return result;
    }
  }
  if (incomingRawPin !== undefined && !String(incomingRawPin || '').trim()) {
    result.pinRequired = false;
  }
  return result;
}

function sanitizeShareLinkForClient(link: any, canViewPin: boolean): any {
  if (!link || typeof link !== 'object') return link;
  const { pinHash: _ph, pinCodeEncrypted, pinCode: legacyPin, ...safe } = link;
  if (canViewPin) {
    const recovered =
      decryptSharePinServer(pinCodeEncrypted) ||
      (typeof legacyPin === 'string' && legacyPin.trim() ? legacyPin.trim() : undefined);
    if (recovered) {
      return { ...safe, pinCode: recovered };
    }
  }
  return safe;
}

function computeSessionFingerprint(user: any): string {
  const material = `${String(user?.password || '')}::${String(user?.pin || '')}`;
  return crypto.createHmac('sha256', SESSION_SECRET).update(material).digest('hex').slice(0, 16);
}

function sanitizeUserForClient(u: any): any {
  if (!u || typeof u !== 'object') return u;
  const { password, pin, ...safe } = u;
  const normalizedPerms = normalizeUserPermissionsServer(safe.role, safe.permissions);
  return {
    ...safe,
    permissions: normalizedPerms,
    hasPassword: Boolean(password || pin),
  };
}

interface AuthSessionPayload {
  userId: string;
  username: string;
  role: string;
  permissions: Record<string, boolean>;
  pwSig?: string;
  exp: number;
}

interface AuthenticatedRequest extends express.Request {
  authUser?: AuthSessionPayload;
}

function isAdminUser(user?: { role?: string; permissions?: Record<string, boolean> } | null): boolean {
  return Boolean(user && (user.role === 'admin' || user.permissions?.canAccessAdmin === true));
}

function isReadOnlyAccountant(user?: { role?: string } | null): boolean {
  return Boolean(user && user.role === 'accountant');
}

function isReadOnlyRoleUser(user?: { role?: string } | null): boolean {
  return Boolean(user && user.role === 'accountant');
}

function isServiceItemServer(item: any, products?: any[]): boolean {
  if (!item) return false;
  if (item.isService === true || item.itemType === 'service') return true;
  if (typeof item.id === 'string' && (item.id.startsWith('service-') || item.id.startsWith('pur-srv-'))) {
    return true;
  }
  const rawCode = String(item.productCode || item.code || '').trim().toUpperCase();
  if (rawCode.startsWith('SRV')) return true;
  if (
    item.productId === '' ||
    item.productId === undefined ||
    item.productId === null ||
    (typeof item.productId === 'string' && (item.productId.startsWith('service-') || item.productId.startsWith('srv-')))
  ) {
    return true;
  }
  if (Array.isArray(products) && products.length > 0 && item.productId) {
    const prod = products.find(
      (p: any) =>
        p?.id === item.productId ||
        (p?.code && item.productCode && String(p.code).trim() === String(item.productCode).trim())
    );
    if (prod) {
      if (prod.isService === true || prod.type === 'service') return true;
      const cat = String(prod.category || '').trim().toLowerCase();
      if (cat === 'خدمات' || cat.includes('خدمات') || cat === 'service' || cat === 'services') {
        return true;
      }
    }
  }
  return false;
}

function hasPhysicalGoodsServer(invoice: any, products?: any[]): boolean {
  if (!invoice || !Array.isArray(invoice.items) || invoice.items.length === 0) return false;
  return invoice.items.some((it: any) => !isServiceItemServer(it, products));
}

function extractExitSeqServer(raw?: string): number {
  if (!raw) return 0;
  const normalized = normalizePersianDigitsServer(String(raw)).trim();
  const matches = normalized.match(/\d+/g);
  if (!matches || matches.length === 0) return 0;
  const lastNum = parseInt(matches[matches.length - 1], 10);
  return Number.isFinite(lastNum) && lastNum < 9999999 ? lastNum : 0;
}

function reconcileServerExitSlips(
  rawInvoices: any[],
  rawProducts: any[],
  rawExitLogs: any,
  deletedIds?: Set<string>
): { invoices: any[]; exitSlipLogs: Record<string, any> } {
  const invoicesList = Array.isArray(rawInvoices) ? rawInvoices : [];
  const productsList = Array.isArray(rawProducts) ? rawProducts : [];
  const nextLogs: Record<string, any> =
    rawExitLogs && typeof rawExitLogs === 'object' && !Array.isArray(rawExitLogs)
      ? { ...rawExitLogs }
      : {};

  let maxSeq = 1000;
  for (const log of Object.values(nextLogs)) {
    const seq = extractExitSeqServer((log as any)?.slipNumber);
    if (seq > maxSeq) maxSeq = seq;
  }
  for (const inv of invoicesList) {
    const seq = extractExitSeqServer(inv?.exitSlip?.slipNumber);
    if (seq > maxSeq) maxSeq = seq;
  }
  if (maxSeq === 1000) {
    for (const inv of invoicesList) {
      if (inv && !inv.isProforma && (!deletedIds || !deletedIds.has(inv.id)) && hasPhysicalGoodsServer(inv, productsList)) {
        const seq = extractExitSeqServer(inv.invoiceNumber);
        if (seq > maxSeq) maxSeq = seq;
      }
    }
  }

  const activePhysicalIds = new Set<string>();
  const nextInvoices = invoicesList.map((inv: any) => {
    if (!inv || !inv.id) return inv;
    const isDeleted = Boolean(deletedIds && deletedIds.has(inv.id));
    if (isDeleted || inv.isProforma || !hasPhysicalGoodsServer(inv, productsList)) {
      if (nextLogs[inv.id]) {
        delete nextLogs[inv.id];
      }
      if (inv.exitSlip) {
        const { exitSlip: _removed, ...restInv } = inv;
        return restInv;
      }
      return inv;
    }

    activePhysicalIds.add(inv.id);
    const existingLog = nextLogs[inv.id] && typeof nextLogs[inv.id] === 'object' ? nextLogs[inv.id] : null;
    const invSlip = inv.exitSlip && typeof inv.exitSlip === 'object' ? inv.exitSlip : null;

    let slipNumber = existingLog?.slipNumber || invSlip?.slipNumber || '';
    if (!slipNumber) {
      maxSeq += 1;
      slipNumber = `EXT-${maxSeq}`;
    }

    const mergedSlip = {
      ...(invSlip || {}),
      ...(existingLog || {}),
      invoiceId: inv.id,
      slipNumber,
      printCount: existingLog?.printCount ?? invSlip?.printCount ?? 0,
      history: Array.isArray(existingLog?.history)
        ? existingLog.history
        : Array.isArray(invSlip?.history)
          ? invSlip.history
          : [],
    };
    nextLogs[inv.id] = mergedSlip;
    return {
      ...inv,
      exitSlip: mergedSlip,
    };
  });

  for (const logInvId of Object.keys(nextLogs)) {
    if (!activePhysicalIds.has(logInvId)) {
      delete nextLogs[logInvId];
    }
  }

  return { invoices: nextInvoices, exitSlipLogs: nextLogs };
}

function sanitizeDbForClient(data: any, authUser?: AuthSessionPayload): any {
  if (!data || typeof data !== 'object') return data;
  const isAdmin = isAdminUser(authUser);
  const isWarehouse = authUser?.role === 'warehouse';
  const canManageUsers = isAdmin || Boolean(authUser?.permissions?.canManageUsers);
  const canViewLogs = isAdmin || canManageUsers;
  const canViewBuyPrices = !isWarehouse && (isAdmin || Boolean(authUser?.permissions?.canViewBuyPrices));
  const canManageShareLinks =
    !isWarehouse &&
    (isAdmin ||
      Boolean(authUser?.permissions?.canCreateInvoice) ||
      Boolean(authUser?.permissions?.canManageCustomers));
  const canViewPurchases =
    isAdmin ||
    Boolean(authUser?.permissions?.canViewPurchaseInvoices) ||
    Boolean(authUser?.permissions?.canCreatePurchaseInvoice);

  const allUsers = Array.isArray(data.users) ? data.users : [];
  const safeUsers = canManageUsers
    ? allUsers.map(sanitizeUserForClient)
    : allUsers.filter((u: any) => u?.id === authUser?.userId).map(sanitizeUserForClient);
  let safeSettings = data.settings;
  if (safeSettings && typeof safeSettings === 'object') {
    const hasTelegramToken = Boolean(
      sanitizeTelegramBotToken(safeSettings.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN)
    );
    const hasTelegramWebhookSecret = Boolean(String(safeSettings.telegramWebhookSecret || '').trim());
    const hasTelegramProxyUrl = Boolean(String(safeSettings.telegramProxyUrl || process.env.TELEGRAM_PROXY_URL || '').trim());
    const hasAiKey = Boolean(String(safeSettings.aiApiKey || process.env.GEMINI_API_KEY || '').trim());
    if (!isAdmin) {
      safeSettings = {
        ...safeSettings,
        telegramBotToken: '',
        telegramBotTokenConfigured: hasTelegramToken,
        telegramWebhookSecret: '',
        telegramWebhookSecretConfigured: hasTelegramWebhookSecret,
        telegramProxyUrl: '',
        telegramProxyUrlConfigured: hasTelegramProxyUrl,
        aiApiKey: '',
        aiApiKeyConfigured: hasAiKey,
        aiProfiles: Array.isArray(safeSettings.aiProfiles)
          ? safeSettings.aiProfiles.map((p: any) =>
              p && typeof p === 'object' ? { ...p, apiKey: '' } : p
            )
          : [],
        ...(isWarehouse
          ? {
              economicCode: '',
              nationalCode: '',
              registrationNumber: '',
              telegramChatId: '',
              aiVoiceAllowedChatIds: '',
            }
          : {}),
      };
    } else {
      safeSettings = {
        ...safeSettings,
        telegramBotTokenConfigured: hasTelegramToken,
        telegramWebhookSecretConfigured: hasTelegramWebhookSecret,
        telegramProxyUrlConfigured: hasTelegramProxyUrl,
        aiApiKeyConfigured: hasAiKey,
      };
    }
  }
  const deletedInvIds = new Set<string>([
    ...(Array.isArray(data.deletedInvoiceIds) ? data.deletedInvoiceIds : []),
    ...(Array.isArray(data.tombstones?.invoices) ? data.tombstones.invoices : []),
  ]);
  const reconciled = reconcileServerExitSlips(
    data.invoices,
    data.products,
    data.exitSlipLogs,
    deletedInvIds
  );

  const safeProducts = canViewBuyPrices && !isWarehouse
    ? data.products
    : (Array.isArray(data.products) ? data.products : []).map((prod: any) => {
        if (!prod || typeof prod !== 'object') return prod;
        return {
          ...prod,
          buyPrice: 0,
          purchasePrice: 0,
          ...(isWarehouse ? { sellPrice: 0 } : {}),
          priceHistory: [],
          ...(Array.isArray(prod.variants)
            ? {
                variants: prod.variants.map((v: any) =>
                  v && typeof v === 'object'
                    ? { ...v, buyPrice: 0, ...(isWarehouse ? { sellPrice: 0 } : {}) }
                    : v
                ),
              }
            : {}),
        };
      });

  const safeInvoices = (Array.isArray(reconciled.invoices) ? reconciled.invoices : []).map((inv: any) => {
    if (!inv || typeof inv !== 'object') return inv;
    const sanitizedItems =
      !Array.isArray(inv.items)
        ? inv.items
        : isWarehouse
          ? inv.items.map((it: any) =>
              it && typeof it === 'object'
                ? {
                    ...it,
                    buyPrice: 0,
                    unitPrice: 0,
                    price: 0,
                    sellPrice: 0,
                    discount: 0,
                    total: 0,
                    tax: 0,
                    vatAmount: 0,
                  }
                : it
            )
          : canViewBuyPrices
            ? inv.items
            : inv.items.map((it: any) =>
                it && typeof it === 'object' ? { ...it, buyPrice: 0 } : it
              );
    if (isWarehouse) {
      return {
        ...inv,
        subtotal: 0,
        totalDiscount: 0,
        taxAmount: 0,
        shippingCost: 0,
        finalTotal: 0,
        paidAmount: 0,
        discount: 0,
        tax: 0,
        vatAmount: 0,
        vatPercent: 0,
        taxRate: 0,
        payments: [],
        paymentHistory: [],
        paymentMethod: undefined,
        paymentStatus: undefined,
        notes: '',
        transferDescription: '',
        customerPhone: '',
        customerAddress: '',
        customerNationalId: '',
        customerEconomicCode: '',
        customerPostalCode: '',
        chequeNumber: '',
        chequeDueDate: '',
        chequeName: '',
        chequeDetails: undefined,
        ...(sanitizedItems ? { items: sanitizedItems } : {}),
        ...(inv.shareLink ? { shareLink: undefined } : {}),
      };
    }
    return {
      ...inv,
      ...(sanitizedItems ? { items: sanitizedItems } : {}),
      ...(inv.shareLink ? { shareLink: sanitizeShareLinkForClient(inv.shareLink, canManageShareLinks) } : {}),
    };
  });

  const safeCustomers = isWarehouse
    ? (Array.isArray(data.customers) ? data.customers : []).map((c: any) => {
        if (!c || typeof c !== 'object') return c;
        return {
          id: c.id,
          name: c.name,
          code: c.code || '',
          phone: '',
          mobile: '',
          nationalId: '',
          economicCode: '',
          postalCode: '',
          address: '',
          balance: 0,
          debt: 0,
          creditLimit: 0,
          createdAt: c.createdAt || '',
        };
      })
    : (Array.isArray(data.customers) ? data.customers : []).map((c: any) => {
        if (!c || typeof c !== 'object' || !c.shareLink) return c;
        return {
          ...c,
          shareLink: sanitizeShareLinkForClient(c.shareLink, canManageShareLinks),
        };
      });

  const safeCustomerTransactions = isWarehouse
    ? []
    : (Array.isArray(data.customerTransactions) ? data.customerTransactions : []);

  const safeInboundReceipts = canViewBuyPrices
    ? data.inboundReceipts
    : (Array.isArray(data.inboundReceipts) ? data.inboundReceipts : []).map((r: any) => {
        if (!r || typeof r !== 'object' || !Array.isArray(r.items)) return r;
        return {
          ...r,
          items: r.items.map((it: any) =>
            it && typeof it === 'object' ? { ...it, buyPrice: 0, ...(isWarehouse ? { total: 0, unitPrice: 0, sellPrice: 0 } : {}) } : it
          ),
        };
      });

  const safePurchaseInvoices = !canViewPurchases
    ? []
    : canViewBuyPrices
      ? data.purchaseInvoices
      : (Array.isArray(data.purchaseInvoices) ? data.purchaseInvoices : []).map((pi: any) => {
          if (!pi || typeof pi !== 'object') return pi;
          return {
            ...pi,
            subtotal: 0,
            totalDiscount: 0,
            taxAmount: 0,
            shippingCost: 0,
            finalTotal: 0,
            paidAmount: 0,
            items: Array.isArray(pi.items)
              ? pi.items.map((it: any) =>
                  it && typeof it === 'object' ? { ...it, buyPrice: 0, discount: 0, total: 0 } : it
                )
              : pi.items,
          };
        });

  const sanitizedMessages = filterUserMessagesForClient(
    data.userMessages,
    authUser?.userId,
    data.settings
  );
  const safeRecipients = buildSafeMessageRecipients(allUsers, authUser, data.settings);
  return {
    ...data,
    products: safeProducts,
    invoices: safeInvoices,
    customers: safeCustomers,
    customerTransactions: safeCustomerTransactions,
    inboundReceipts: safeInboundReceipts,
    purchaseInvoices: safePurchaseInvoices,
    exitSlipLogs: reconciled.exitSlipLogs,
    users: safeUsers,
    userMessages: sanitizedMessages,
    messageRecipients: safeRecipients,
    activityLogs: canViewLogs ? mergeActivityLogs(data.activityLogs, []) : [],
    ...(safeSettings ? { settings: safeSettings } : {}),
  };
}

function getSafeUserRoleTitleServer(u: any): string {
  if (u?.roleTitle && String(u.roleTitle).trim()) return String(u.roleTitle).trim();
  switch (u?.role) {
    case 'admin': return 'مدیر کل سیستم';
    case 'supervisor': return 'سرپرست فروش و عملیات';
    case 'cashier': return 'صندوق‌دار و فروشنده';
    case 'warehouse': return 'انباردار';
    case 'accountant': return 'حسابدار';
    default: return 'کاربر سیستم';
  }
}

function canUserSendMessagesServer(userOrAuth: any, settings?: any): boolean {
  if (!userOrAuth) return false;
  if (settings?.enableUserMessaging === false) return false;
  if (isAdminUser(userOrAuth) || userOrAuth.role === 'supervisor' || userOrAuth.permissions?.canManageUsers) {
    return true;
  }
  return settings?.allowAllUsersToSendMessages !== false;
}

function buildSafeMessageRecipients(allUsers: any[], authUser?: AuthSessionPayload, settings?: any): any[] {
  if (!authUser || settings?.enableUserMessaging === false) return [];
  if (!canUserSendMessagesServer(authUser, settings)) return [];
  return (Array.isArray(allUsers) ? allUsers : [])
    .filter((u: any) => u && u.id && u.isActive !== false && u.id !== authUser.userId)
    .map((u: any) => ({
      id: String(u.id),
      fullName: String(u.fullName || u.name || 'کاربر'),
      role: String(u.role || 'custom'),
      roleTitle: getSafeUserRoleTitleServer(u),
      avatarColor: u.avatarColor || 'emerald',
      isActive: true,
    }));
}

function filterUserMessagesForClient(rawMessages: any, userId?: string, settings?: any): any[] {
  if (!userId || !Array.isArray(rawMessages) || settings?.enableUserMessaging === false) return [];
  return rawMessages
    .filter((m: any) => {
      if (!m || !m.id) return false;
      const deletedFor = Array.isArray(m.deletedFor) ? m.deletedFor : [];
      if (deletedFor.includes(userId)) return false;
      if (m.senderId === userId) return true;
      if (m.recipientType === 'all') return true;
      return Array.isArray(m.recipientIds) && m.recipientIds.includes(userId);
    })
    .sort((a: any, b: any) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 300);
}

function signSessionToken(user: any): string {
  const payload: AuthSessionPayload = {
    userId: String(user.id || ''),
    username: String(user.username || ''),
    role: String(user.role || 'cashier'),
    permissions: normalizeUserPermissionsServer(String(user.role || 'cashier'), user.permissions),
    pwSig: computeSessionFingerprint(user),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token?: string | null): AuthSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf-8');
  const expBuf = Buffer.from(expectedSig, 'utf-8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as AuthSessionPayload;
    if (!parsed || !parsed.userId || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function extractAuthToken(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}

function setSessionCookie(req: express.Request, res: express.Response, token: string) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const isSecure = Boolean(req.secure || forwardedProto === 'https');
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    isSecure ? 'SameSite=None' : 'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isSecure) {
    attrs.push('Secure');
    attrs.push('Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(res: express.Response, req?: express.Request) {
  const forwardedProto = req
    ? String(req.headers['x-forwarded-proto'] || '')
        .split(',')[0]
        .trim()
        .toLowerCase()
    : '';
  const isSecure = Boolean(req && (req.secure || forwardedProto === 'https'));
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    isSecure ? 'SameSite=None' : 'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isSecure) {
    attrs.push('Secure');
    attrs.push('Partitioned');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

// Server-side brute-force lockout tracker (5 consecutive failures -> 60s lockout)
interface LoginAttemptState {
  count: number;
  lockedUntil: number;
  updatedAt: number;
}
const loginAttemptsMap = new Map<string, LoginAttemptState>();
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 60 * 1000;

function getLoginAttemptKey(req: express.Request, username: string): string {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return `${ip}:${username.trim().toLowerCase()}`;
}

function checkLoginLockout(key: string): number {
  const rec = loginAttemptsMap.get(key);
  if (!rec) return 0;
  if (rec.lockedUntil > Date.now()) {
    return Math.ceil((rec.lockedUntil - Date.now()) / 1000);
  }
  if (rec.lockedUntil > 0 && rec.lockedUntil <= Date.now()) {
    loginAttemptsMap.delete(key);
  }
  return 0;
}

function recordFailedLoginAttempt(key: string): { attemptsLeft: number; lockedSeconds: number } {
  const now = Date.now();
  const rec = loginAttemptsMap.get(key) || { count: 0, lockedUntil: 0, updatedAt: now };
  rec.count += 1;
  rec.updatedAt = now;
  if (rec.count >= MAX_LOGIN_ATTEMPTS) {
    rec.lockedUntil = now + LOCKOUT_DURATION_MS;
    loginAttemptsMap.set(key, rec);
    return { attemptsLeft: 0, lockedSeconds: Math.ceil(LOCKOUT_DURATION_MS / 1000) };
  }
  loginAttemptsMap.set(key, rec);
  return { attemptsLeft: MAX_LOGIN_ATTEMPTS - rec.count, lockedSeconds: 0 };
}

function clearLoginAttempts(key: string) {
  loginAttemptsMap.delete(key);
}

// Safe HTML escaping for Telegram Bot HTML parse_mode messages
function escapeTelegramHtml(val: any): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Merge helper for stale-revision concurrent POST /api/db requests
function mergeCollectionById(currentArr: any[], incomingArr: any[], delSet: Set<string>): any[] {
  const map = new Map<string, any>();
  for (const item of Array.isArray(currentArr) ? currentArr : []) {
    if (item && item.id && !delSet.has(item.id)) {
      map.set(item.id, item);
    }
  }
  for (const item of Array.isArray(incomingArr) ? incomingArr : []) {
    if (item && item.id && !delSet.has(item.id)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

// -------------------------------------------------------------
// ACCURATE & TAMPER-RESISTANT ACTIVITY AUDIT LOGGING HELPERS
// -------------------------------------------------------------
const MAX_ACTIVITY_LOGS = 2000;
const WEAK_PASSWORDS_SET = new Set([
  '1234', '12345', '123456', '0000', '1111', '111111', '000000',
  '1234567', '12345678', 'abcdef', 'password', 'admin', 'admin123',
]);

function gregorianToJalaliServer(gy: number, gm: number, gd: number): [number, number, number] {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979;
  let adjGy = gy - (gy <= 1600 ? 621 : 1600);
  const gy2 = gm > 2 ? adjGy + 1 : adjGy;
  let days =
    365 * adjGy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) -
    80 +
    gd +
    g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  jy += Math.floor((days - 1) / 365);
  if (days > 0) {
    days = (days - 1) % 365;
  }
  let jm: number;
  let jd: number;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  return [jy, jm, jd];
}

function getTehranJalaliDateTime(date: Date = new Date()): { dateOnly: string; time: string; timestamp: string; createdAtMs: number } {
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const getPart = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
    const gy = getPart('year') || date.getFullYear();
    const gm = getPart('month') || date.getMonth() + 1;
    const gd = getPart('day') || date.getDate();
    const hh = getPart('hour') % 24;
    const mm = getPart('minute');
    const ss = getPart('second');
    const [jy, jm, jd] = gregorianToJalaliServer(gy, gm, gd);
    const dateOnly = `${jy}/${pad(jm)}/${pad(jd)}`;
    const time = `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
    return { dateOnly, time, timestamp: `${dateOnly} - ${time}`, createdAtMs: date.getTime() };
  } catch {
    const [jy, jm, jd] = gregorianToJalaliServer(date.getFullYear(), date.getMonth() + 1, date.getDate());
    const dateOnly = `${jy}/${pad(jm)}/${pad(jd)}`;
    const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    return { dateOnly, time, timestamp: `${dateOnly} - ${time}`, createdAtMs: date.getTime() };
  }
}

function getRequestClientIp(req?: express.Request): string {
  if (!req || typeof req !== 'object') return 'system';
  const headers = (req as any).headers;
  if (!headers && !req.ip && !req.socket?.remoteAddress) return 'system';
  const fwd = headers?.['x-forwarded-for'];
  let ip = '';
  if (typeof fwd === 'string' && fwd.trim()) {
    ip = fwd.split(',')[0].trim();
  } else if (Array.isArray(fwd) && fwd.length > 0) {
    ip = String(fwd[0]).trim();
  } else {
    ip = String(req.ip || req.socket?.remoteAddress || '').trim();
  }
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip === '::1') ip = '127.0.0.1';
  return ip || 'نامشخص';
}

function parseUserAgentSummary(req?: express.Request): string {
  if (!req || typeof req !== 'object' || !(req as any).headers) return 'هسته سرور';
  const ua = String(req.headers['user-agent'] || '');
  if (!ua) return 'مرورگر وب';
  if (/curl|wget|node-fetch|undici|python/i.test(ua)) return 'درخواست API / اسکریپت';

  let os = 'نامشخص';
  let form = 'رایانه';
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

function inferActivitySeverityServer(actionType?: string, category?: string): 'info' | 'warning' | 'critical' {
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

function isLegacyDemoSeedLog(log: any): boolean {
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

function normalizeLogMetadata(rawMeta: any): Record<string, string | number | boolean | null> | undefined {
  if (!rawMeta || typeof rawMeta !== 'object' || Array.isArray(rawMeta)) return undefined;
  const cleaned: Record<string, string | number | boolean | null> = {};
  let count = 0;
  for (const [k, v] of Object.entries(rawMeta)) {
    if (count >= 16) break;
    const key = String(k || '').trim().slice(0, 60);
    if (!key) continue;
    if (v === null) {
      cleaned[key] = null;
      count++;
    } else if (typeof v === 'string') {
      cleaned[key] = v.slice(0, 300);
      count++;
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      cleaned[key] = v;
      count++;
    }
  }
  return count > 0 ? cleaned : undefined;
}

function computeLogSortMs(log: any): number {
  if (typeof log?.createdAtMs === 'number' && Number.isFinite(log.createdAtMs) && log.createdAtMs > 0) {
    return log.createdAtMs;
  }
  const idMatch = String(log?.id || '').match(/^log-(\d{12,15})(?:-|$)/);
  if (idMatch) {
    return Number(idMatch[1]);
  }
  const ts = normalizePersianDigitsServer(String(log?.timestamp || log?.dateOnly || ''));
  const match = ts.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\D+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (match) {
    const [gy, gm, gd] = jalaliToGregorianServer(Number(match[1]), Number(match[2]), Number(match[3]));
    const hh = Number(match[4] || 0);
    const mm = Number(match[5] || 0);
    const ss = Number(match[6] || 0);
    // Tehran wall clock is UTC+03:30
    return Date.UTC(gy, gm - 1, gd, hh, mm, ss) - 3.5 * 3600 * 1000;
  }
  return 0;
}

function mergeActivityLogs(existingArr: any, incomingArr: any, maxItems: number = MAX_ACTIVITY_LOGS): any[] {
  const map = new Map<string, any>();
  const addItems = (arr: any) => {
    if (!Array.isArray(arr)) return;
    for (const raw of arr) {
      if (!raw || typeof raw !== 'object' || !raw.id || isLegacyDemoSeedLog(raw)) continue;
      const id = String(raw.id);
      const prev = map.get(id);
      const normalized = {
        ...raw,
        id,
        severity: raw.severity || inferActivitySeverityServer(raw.actionType, raw.category),
        ...(typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs) ? { createdAtMs: raw.createdAtMs } : {}),
      };
      if (!prev) {
        map.set(id, normalized);
      } else if (prev.source === 'server') {
        // Server-stamped audit entries are authoritative and cannot be overwritten by incoming client payloads
        map.set(id, { ...prev });
      } else {
        map.set(id, {
          ...prev,
          ...normalized,
          ipAddress: prev.ipAddress || normalized.ipAddress,
          source: normalized.source === 'server' ? 'server' : (normalized.source || prev.source),
          createdAtMs: prev.createdAtMs || normalized.createdAtMs,
        });
      }
    }
  };

  addItems(existingArr);
  addItems(incomingArr);

  return Array.from(map.values())
    .sort((a, b) => computeLogSortMs(b) - computeLogSortMs(a))
    .slice(0, maxItems);
}

function buildServerLogEntry(
  req: express.Request | undefined,
  params: {
    userId?: string;
    userName?: string;
    userRole?: string;
    userRoleTitle?: string;
    category: string;
    actionType: string;
    actionTitle: string;
    details: string;
    severity?: 'info' | 'warning' | 'critical';
    source?: 'client' | 'server';
    entityType?: string;
    entityId?: string;
    entityLabel?: string;
    metadata?: Record<string, string | number | boolean | null>;
    deviceInfo?: string;
  }
) {
  const dt = getTehranJalaliDateTime();
  return {
    id: `log-${dt.createdAtMs}-${crypto.randomBytes(3).toString('hex')}`,
    userId: params.userId || 'system',
    userName: params.userName || 'سیستم',
    userRole: params.userRole || 'system',
    userRoleTitle: params.userRoleTitle,
    category: params.category,
    actionType: params.actionType,
    actionTitle: String(params.actionTitle || '').slice(0, 140),
    details: String(params.details || '').slice(0, 800),
    timestamp: dt.timestamp,
    dateOnly: dt.dateOnly,
    createdAtMs: dt.createdAtMs,
    severity: params.severity || inferActivitySeverityServer(params.actionType, params.category),
    source: params.source || 'server',
    ipAddress: getRequestClientIp(req),
    deviceInfo: params.deviceInfo || parseUserAgentSummary(req),
    ...(params.entityType ? { entityType: params.entityType } : {}),
    ...(params.entityId ? { entityId: params.entityId } : {}),
    ...(params.entityLabel ? { entityLabel: params.entityLabel } : {}),
    ...(params.metadata ? { metadata: normalizeLogMetadata(params.metadata) } : {}),
  };
}

function appendLogToDbObject(
  dbObj: any,
  req: express.Request | undefined,
  params: Parameters<typeof buildServerLogEntry>[1]
) {
  const entry = buildServerLogEntry(req, params);
  dbObj.activityLogs = mergeActivityLogs([entry], dbObj.activityLogs);
  return entry;
}

async function recordServerActivityLog(
  req: express.Request | undefined,
  params: Parameters<typeof buildServerLogEntry>[1]
) {
  try {
    return await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const updatedDb = { ...currentDb };
      const entry = appendLogToDbObject(updatedDb, req, params);
      updatedDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
      updatedDb.updatedAt = new Date().toISOString();

      await writeDatabaseAsync(updatedDb, true, false);
      if (getPostgresStatus().connected) {
        try {
          await saveStateToPostgres(updatedDb);
        } catch (pgErr: any) {
          console.warn('[Postgres Audit Log Sync Notice]:', pgErr?.message);
        }
      }
      return entry;
    });
  } catch (err: any) {
    console.warn('[Audit Log Record Error]:', err?.message);
    return null;
  }
}

// -------------------------------------------------------------
// REST API ENDPOINTS
// -------------------------------------------------------------

// 1. Unified fast async healthcheck & status endpoint (extracted to server/routes/systemRoutes.ts)
registerHealthRoute(app, {
  dbFile: DB_FILE,
  backupsDir: BACKUPS_DIR,
  getPostgresStatus,
});

// 1.0 Public Auth Bootstrap (non-sensitive login screen branding & recovery availability only)
app.get('/api/auth/bootstrap', async (_req, res) => {
  try {
    setNoCacheHeaders(res);
    const { data } = await getLatestConvergedDatabase();
    const s = data?.settings || {};
    const tgToken = sanitizeTelegramBotToken(s.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
    const tgChatId = String(s.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();
    res.json({
      success: true,
      requiresAuth: true,
      branding: {
        appName: s.appName || DEFAULT_INITIAL_DATA.settings.appName,
        storeName: s.storeName || DEFAULT_INITIAL_DATA.settings.storeName,
        tagline: s.tagline || DEFAULT_INITIAL_DATA.settings.tagline,
        showStoreEditionBadge: s.showStoreEditionBadge !== false,
      },
      recovery: {
        telegramEnabled: Boolean(tgToken && tgChatId),
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Admin Telegram OTP recovery state (in-memory, short-lived, single-use)
const adminRecoveryCodesMap = new Map<
  string,
  { codeHash: string; expiresAt: number; attempts: number; lastSentAt: number }
>();
const ADMIN_RECOVERY_TTL_MS = 5 * 60 * 1000; // 5 minutes
const ADMIN_RECOVERY_COOLDOWN_MS = 60 * 1000; // 60 seconds between sends
const ADMIN_RECOVERY_MAX_ATTEMPTS = 5;

const authCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [k, v] of adminRecoveryCodesMap.entries()) {
    if (now > v.expiresAt) {
      adminRecoveryCodesMap.delete(k);
    }
  }
  for (const [k, v] of loginAttemptsMap.entries()) {
    if ((v.lockedUntil > 0 && now > v.lockedUntil) || now - v.updatedAt > 15 * 60 * 1000) {
      loginAttemptsMap.delete(k);
    }
  }
}, 5 * 60 * 1000);
authCleanupTimer.unref();

// 1.0.0a Public Admin Recovery Step 1: Send 6-digit OTP to configured Admin Telegram Chat
app.post('/api/auth/recovery/request-telegram', authLoginLimiter, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const rawUsername = String(req.body?.username || 'admin').trim().toLowerCase();
    if (!rawUsername) {
      return res.status(400).json({ success: false, message: 'لطفاً نام کاربری ادمین را وارد نمایید.' });
    }

    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};
    const botToken = sanitizeTelegramBotToken(
      serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN
    );
    const adminChatId = String(
      serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || ''
    ).trim();

    if (!botToken || !adminChatId) {
      return res.status(400).json({
        success: false,
        message: 'ربات تلگرام یا شناسه چت مدیر در سیستم پیکربندی نشده است. لطفاً از طریق ترمینال سرور (./reset-admin.sh) اقدام کنید.',
      });
    }

    const usersList = Array.isArray(dbData?.users) && dbData.users.length > 0
      ? dbData.users
      : DEFAULT_INITIAL_DATA.users;

    const targetAdmin = usersList.find(
      (u: any) => String(u?.username || '').trim().toLowerCase() === rawUsername && isAdminUser(u)
    );

    const genericSuccessResponse = {
      success: true,
      expiresInSeconds: Math.floor(ADMIN_RECOVERY_TTL_MS / 1000),
      message: 'در صورت معتبر بودن نام کاربری مدیر، کد تأیید ۶ رقمی به تلگرام مدیر سیستم ارسال شد.',
    };

    if (!targetAdmin) {
      return res.json(genericSuccessResponse);
    }

    const existing = adminRecoveryCodesMap.get(rawUsername);
    const now = Date.now();
    if (existing && now - existing.lastSentAt < ADMIN_RECOVERY_COOLDOWN_MS) {
      return res.json(genericSuccessResponse);
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const storeName = escapeTelegramHtml(serverSettings?.storeName || serverSettings?.appName || 'سامانه فاکتور و انبارداری');
    const safeUser = escapeTelegramHtml(targetAdmin.username || rawUsername);
    const tgMessage = [
      `🔐 <b>کد بازیابی رمز عبور مدیر سیستم</b>`,
      `🏪 سامانه: <b>${storeName}</b>`,
      `👤 نام کاربری: <code>${safeUser}</code>`,
      ``,
      `🔑 کد تأیید ۶ رقمی شما:`,
      `<code>${otpCode}</code>`,
      ``,
      `⏱ اعتبار این کد <b>۵ دقیقه</b> است و فقط یک بار قابل استفاده می‌باشد.`,
      `⚠️ اگر این درخواست توسط شما انجام نشده، این پیام را نادیده بگیرید.`,
    ].join('\n');

    const tgResult = await callTelegramApi('sendMessage', {
      token: botToken,
      body: {
        chat_id: adminChatId,
        text: tgMessage,
        parse_mode: 'HTML',
      },
    });

    if (!tgResult.ok || tgResult.data?.ok === false) {
      return res.status(502).json({
        success: false,
        message: 'ارسال پیام به تلگرام با خطا مواجه شد. لطفاً اتصال ربات تلگرام را بررسی کرده یا از دستور ./reset-admin.sh در ترمینال VPS استفاده کنید.',
      });
    }

    if (adminRecoveryCodesMap.size >= 200 && !adminRecoveryCodesMap.has(rawUsername)) {
      for (const [k, v] of adminRecoveryCodesMap.entries()) {
        if (now > v.expiresAt) adminRecoveryCodesMap.delete(k);
      }
      if (adminRecoveryCodesMap.size >= 200) {
        const oldestKey = adminRecoveryCodesMap.keys().next().value;
        if (oldestKey) adminRecoveryCodesMap.delete(oldestKey);
      }
    }
    adminRecoveryCodesMap.set(rawUsername, {
      codeHash: hashSecret(otpCode),
      expiresAt: now + ADMIN_RECOVERY_TTL_MS,
      attempts: 0,
      lastSentAt: now,
    });

    await recordServerActivityLog(req, {
      userId: targetAdmin.id,
      userName: targetAdmin.fullName || targetAdmin.username,
      userRole: targetAdmin.role,
      userRoleTitle: targetAdmin.roleTitle || 'مدیر سیستم',
      category: 'auth',
      actionType: 'password_recovery_request',
      actionTitle: 'درخواست کد بازیابی رمز مدیر',
      details: `ارسال کد تأیید ۶ رقمی بازیابی رمز عبور برای نام کاربری «${rawUsername}» به تلگرام`,
      severity: 'warning',
      entityType: 'user',
      entityId: targetAdmin.id,
      entityLabel: targetAdmin.username,
    });

    return res.json(genericSuccessResponse);
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'خطا در ارسال کد بازیابی به تلگرام.',
    });
  }
});

// 1.0.0b Public Admin Recovery Step 2: Verify OTP and set new scrypt-hashed admin password
app.post('/api/auth/recovery/confirm-telegram', authLoginLimiter, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const rawUsername = String(req.body?.username || 'admin').trim().toLowerCase();
    const rawCode = normalizePersianDigitsServer(String(req.body?.code || '')).replace(/\s+/g, '');
    const rawNewPassword = String(req.body?.newPassword || '').trim();

    if (!rawUsername || !rawCode || !rawNewPassword) {
      return res.status(400).json({
        success: false,
        message: 'لطفاً نام کاربری، کد تأیید ۶ رقمی و رمز عبور جدید را کامل وارد نمایید.',
      });
    }

    if (rawNewPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.',
      });
    }
    if (WEAK_PASSWORDS_SET.has(normalizePersianDigitsServer(rawNewPassword).toLowerCase())) {
      return res.status(400).json({
        success: false,
        message: 'استفاده از رمزهای ساده و پیش‌فرض مجاز نیست. لطفاً رمز قویتری انتخاب کنید.',
      });
    }

    const record = adminRecoveryCodesMap.get(rawUsername);
    if (!record || Date.now() > record.expiresAt) {
      adminRecoveryCodesMap.delete(rawUsername);
      return res.status(400).json({
        success: false,
        message: 'کد تأیید منقضی شده یا نامعتبر است. لطفاً مجدداً درخواست ارسال کد دهید.',
      });
    }

    if (!verifySecret(rawCode, record.codeHash)) {
      record.attempts += 1;
      if (record.attempts >= ADMIN_RECOVERY_MAX_ATTEMPTS) {
        adminRecoveryCodesMap.delete(rawUsername);
        return res.status(429).json({
          success: false,
          message: 'تعداد تلاش‌های اشتباه بیش از حد مجاز شد. کد قبلی باطل گردید؛ لطفاً کد جدید دریافت کنید.',
        });
      }
      adminRecoveryCodesMap.set(rawUsername, record);
      return res.status(401).json({
        success: false,
        message: `کد تأیید اشتباه است. (${toPersianDigitsServer(ADMIN_RECOVERY_MAX_ATTEMPTS - record.attempts)} تلاش باقی‌مانده)`,
      });
    }

    // Consume OTP immediately (single-use)
    adminRecoveryCodesMap.delete(rawUsername);

    const newHash = hashSecret(rawNewPassword);
    let updatedAdminName = rawUsername;

    await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const users = Array.isArray(currentDb.users) && currentDb.users.length > 0
        ? [...currentDb.users]
        : [...DEFAULT_INITIAL_DATA.users];

      const idx = users.findIndex(
        (u: any) => String(u?.username || '').trim().toLowerCase() === rawUsername && isAdminUser(u)
      );
      if (idx === -1) {
        throw new Error('حساب مدیر با این نام کاربری یافت نشد.');
      }

      updatedAdminName = users[idx].fullName || users[idx].username;
      users[idx] = {
        ...users[idx],
        password: newHash,
        pin: newHash,
        isActive: true,
      };

      const nextRev = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
      const nowIso = new Date().toISOString();
      const nextDb: any = {
        ...currentDb,
        users,
        revision: nextRev,
        updatedAt: nowIso,
        lastUpdated: Date.now(),
      };
      appendLogToDbObject(nextDb, req, {
        userId: users[idx].id,
        userName: updatedAdminName,
        userRole: users[idx].role,
        userRoleTitle: users[idx].roleTitle || 'مدیر سیستم',
        category: 'auth',
        actionType: 'password_recovery_reset',
        actionTitle: 'بازنشانی رمز مدیر از طریق تلگرام',
        details: `تغییر و بازنشانی رمز عبور حساب مدیر «${updatedAdminName}» (${rawUsername}) با تأیید کد تلگرام`,
        severity: 'critical',
        entityType: 'user',
        entityId: users[idx].id,
        entityLabel: rawUsername,
      });
      await writeDatabaseAsync(nextDb, false, false);
      if (getPostgresStatus().connected) {
        await saveStateToPostgres(nextDb);
      }
    });

    // Clear any brute-force lockout entries for this username across all IPs
    for (const key of Array.from(loginAttemptsMap.keys())) {
      if (key.endsWith(`:${rawUsername}`)) {
        loginAttemptsMap.delete(key);
      }
    }

    console.log(`[Security Recovery] Admin password reset via Telegram OTP for user: ${rawUsername} (${updatedAdminName})`);
    return res.json({
      success: true,
      message: 'رمز عبور مدیر با موفقیت بازنشانی شد. اکنون می‌توانید با رمز جدید وارد شوید.',
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'خطا در ثبت رمز عبور جدید.',
    });
  }
});

// 1.0.1 Public Login Endpoint with server-side scrypt verification & brute-force lockout
app.post('/api/auth/login', authLoginLimiter, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const rawUsername = String(req.body?.username || '').trim().toLowerCase();
    const rawPassword = String(req.body?.password || '').trim();

    if (!rawUsername || !rawPassword) {
      return res.status(400).json({
        success: false,
        message: 'لطفاً نام کاربری و رمز عبور را وارد نمایید.',
      });
    }

    const attemptKey = getLoginAttemptKey(req, rawUsername);
    const lockedSeconds = checkLoginLockout(attemptKey);
    if (lockedSeconds > 0) {
      return res.status(429).json({
        success: false,
        retryAfterSeconds: lockedSeconds,
        message: `به دلیل ۵ تلاش ناموفق پیاپی، دسترسی ورود به مدت ${toPersianDigitsServer(lockedSeconds)} ثانیه مسدود است.`,
      });
    }

    const { data: dbData } = await getLatestConvergedDatabase();
    const usersList = Array.isArray(dbData?.users) && dbData.users.length > 0
      ? dbData.users
      : DEFAULT_INITIAL_DATA.users;

    const matchedUser = usersList.find(
      (u: any) => String(u?.username || '').trim().toLowerCase() === rawUsername
    );

    if (!matchedUser) {
      const fail = recordFailedLoginAttempt(attemptKey);
      await recordServerActivityLog(req, {
        userId: 'unknown',
        userName: `کاربر ناشناس (${rawUsername})`,
        userRole: 'unknown',
        category: 'auth',
        actionType: fail.lockedSeconds > 0 ? 'failed_login_lockout' : 'failed_login',
        actionTitle: fail.lockedSeconds > 0 ? 'مسدودسازی موقت ورود به سامانه' : 'تلاش ناموفق برای ورود',
        details: fail.lockedSeconds > 0
          ? `مسدودسازی ۶۰ ثانیه‌ای به دلیل ۵ تلاش ناموفق با نام کاربری نامعتبر «${rawUsername}»`
          : `تلاش ناموفق ورود با نام کاربری یافت‌نشده «${rawUsername}» (${toPersianDigitsServer(fail.attemptsLeft)} تلاش باقی‌مانده)`,
        severity: fail.lockedSeconds > 0 ? 'critical' : 'warning',
      });
      return res.status(fail.lockedSeconds > 0 ? 429 : 401).json({
        success: false,
        attemptsLeft: fail.attemptsLeft,
        retryAfterSeconds: fail.lockedSeconds,
        message:
          fail.lockedSeconds > 0
            ? 'به دلیل ۵ تلاش ناموفق پیاپی، دسترسی ورود موقتاً به مدت ۶۰ ثانیه مسدود گردید.'
            : `نام کاربری یا رمز عبور اشتباه است. (${toPersianDigitsServer(fail.attemptsLeft)} تلاش باقی‌مانده)`,
      });
    }

    if (matchedUser.isActive === false) {
      await recordServerActivityLog(req, {
        userId: matchedUser.id,
        userName: matchedUser.fullName || matchedUser.username,
        userRole: matchedUser.role,
        userRoleTitle: matchedUser.roleTitle,
        category: 'auth',
        actionType: 'failed_login',
        actionTitle: 'تلاش ورود به حساب غیرفعال',
        details: `جلوگیری از ورود حساب کاربری غیرفعال «${matchedUser.fullName || matchedUser.username}» (${matchedUser.username})`,
        severity: 'warning',
      });
      return res.status(403).json({
        success: false,
        message: 'این حساب کاربری غیرفعال شده است. لطفاً با مدیر سیستم تماس بگیرید.',
      });
    }

    const isPasswordMatch = verifyUserPasswordServer(matchedUser, rawPassword);

    if (!isPasswordMatch) {
      const fail = recordFailedLoginAttempt(attemptKey);
      await recordServerActivityLog(req, {
        userId: matchedUser.id,
        userName: matchedUser.fullName || matchedUser.username,
        userRole: matchedUser.role,
        userRoleTitle: matchedUser.roleTitle,
        category: 'auth',
        actionType: fail.lockedSeconds > 0 ? 'failed_login_lockout' : 'failed_login',
        actionTitle: fail.lockedSeconds > 0 ? 'قفل شدن ورود به دلیل رمز اشتباه' : 'ورود ناموفق (رمز عبور نادرست)',
        details: fail.lockedSeconds > 0
          ? `مسدودسازی موقت ورود حساب «${matchedUser.fullName || matchedUser.username}» (${matchedUser.username}) پس از ۵ بار رمز اشتباه`
          : `وارد کردن رمز عبور اشتباه برای «${matchedUser.fullName || matchedUser.username}» (${toPersianDigitsServer(fail.attemptsLeft)} تلاش باقی‌مانده)`,
        severity: fail.lockedSeconds > 0 ? 'critical' : 'warning',
      });
      return res.status(fail.lockedSeconds > 0 ? 429 : 401).json({
        success: false,
        attemptsLeft: fail.attemptsLeft,
        retryAfterSeconds: fail.lockedSeconds,
        message:
          fail.lockedSeconds > 0
            ? 'به دلیل ۵ تلاش ناموفق پیاپی، دسترسی ورود موقتاً به مدت ۶۰ ثانیه مسدود گردید.'
            : `نام کاربری یا رمز عبور اشتباه است. (${toPersianDigitsServer(fail.attemptsLeft)} تلاش باقی‌مانده)`,
      });
    }

    clearLoginAttempts(attemptKey);

    // Upgrade legacy plaintext password (if needed) and record server-verified login log atomically
    await enqueueDbWrite(async () => {
      const { data: latestDb } = await getLatestConvergedDatabase(true);
      const hashedResult = !isHashedSecret(matchedUser.password)
        ? ensureUsersPasswordsHashed(latestDb.users || [])
        : { changed: false, users: latestDb.users };
      if (hashedResult.changed) {
        latestDb.users = hashedResult.users;
      }
      appendLogToDbObject(latestDb, req, {
        userId: matchedUser.id,
        userName: matchedUser.fullName || matchedUser.username,
        userRole: matchedUser.role,
        userRoleTitle: matchedUser.roleTitle,
        category: 'auth',
        actionType: 'login',
        actionTitle: 'ورود موفق به سامانه',
        details: `ورود موفق کاربر «${matchedUser.fullName || matchedUser.username}» (${matchedUser.username}) با نقش ${matchedUser.roleTitle || matchedUser.role}`,
        severity: 'info',
        entityType: 'user',
        entityId: matchedUser.id,
        entityLabel: matchedUser.username,
      });
      if (hashedResult.changed) {
        latestDb.revision = (typeof latestDb.revision === 'number' ? latestDb.revision : 1) + 1;
      }
      latestDb.updatedAt = new Date().toISOString();
      await writeDatabaseAsync(latestDb, true, false);
      if (getPostgresStatus().connected) {
        saveStateToPostgres(latestDb).catch(() => {});
      }
    }).catch(() => {});

    const token = signSessionToken(matchedUser);
    setSessionCookie(req, res, token);

    return res.json({
      success: true,
      token,
      user: sanitizeUserForClient(matchedUser),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// 1.0.2 Public Logout Endpoint (logs authenticated user logout cleanly before clearing cookie)
app.post('/api/auth/logout', async (req, res) => {
  setNoCacheHeaders(res);
  try {
    const token = extractAuthToken(req);
    const payload = verifySessionToken(token);
    if (payload) {
      const { data: dbData } = await getLatestConvergedDatabase();
      const liveUser = (dbData?.users || []).find((u: any) => u.id === payload.userId);
      await recordServerActivityLog(req, {
        userId: payload.userId,
        userName: liveUser?.fullName || payload.username,
        userRole: liveUser?.role || payload.role,
        userRoleTitle: liveUser?.roleTitle,
        category: 'auth',
        actionType: 'logout',
        actionTitle: 'خروج از حساب کاربری',
        details: `خروج کاربر «${liveUser?.fullName || payload.username}» (${payload.username}) از سامانه`,
        severity: 'info',
        entityType: 'user',
        entityId: payload.userId,
        entityLabel: payload.username,
      });
    }
  } catch {
    // Do not block logout if logging fails
  }
  // Guard against a delayed logout request clearing a newer session cookie issued by a subsequent login
  const authHeader = req.headers.authorization;
  const bearerToken =
    typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME] || '';
  if (!bearerToken || !cookieToken || bearerToken === cookieToken) {
    clearSessionCookie(res, req);
  }
  res.json({ success: true });
});

// 1.0.3 Central Authentication Middleware for all protected /api/* routes (hydrates live DB role, active state & password fingerprint)
const authGuardMiddleware: express.RequestHandler = async (req, res, next) => {
  try {
    if (req.method === 'OPTIONS') return next();
    const p = req.path;
    if (
      p === '/health' ||
      p === '/auth/bootstrap' ||
      p === '/auth/login' ||
      p === '/auth/logout' ||
      p === '/auth/recovery/request-telegram' ||
      p === '/auth/recovery/confirm-telegram' ||
      p === '/telegram/webhook' ||
      p.startsWith('/peer-sync/') ||
      p.startsWith('/public/invoice/')
    ) {
      return next();
    }

    const hasBearerToken =
      typeof req.headers.authorization === 'string' &&
      req.headers.authorization.startsWith('Bearer ') &&
      req.headers.authorization.slice(7).trim().length > 0;
    const methodUpper = req.method.toUpperCase();
    if (!hasBearerToken && !['GET', 'HEAD', 'OPTIONS'].includes(methodUpper)) {
      const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
      const refererHeader = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
      const sourceOrigin = originHeader || (() => {
        if (!refererHeader) return '';
        try { return new URL(refererHeader).origin; } catch { return ''; }
      })();
      if (sourceOrigin) {
        const host = sanitizeHostHeaderServer(req.headers.host);
        const forwardedHost = sanitizeHostHeaderServer(req.headers['x-forwarded-host']);
        const matchesHost = Boolean(
          (host && (sourceOrigin === `https://${host}` || sourceOrigin === `http://${host}`)) ||
          (forwardedHost && (sourceOrigin === `https://${forwardedHost}` || sourceOrigin === `http://${forwardedHost}`)) ||
          ALLOWED_ORIGINS.includes(sourceOrigin)
        );
        if (!matchesHost) {
          return res.status(403).json({
            success: false,
            code: 'CSRF_ORIGIN_MISMATCH',
            message: 'درخواست تغییر داده از مبدا نامعتبر مسدود شد.',
          });
        }
      } else {
        const xrw = String(req.headers['x-requested-with'] || '').trim();
        if (!xrw) {
          return res.status(403).json({
            success: false,
            code: 'CSRF_HEADER_REQUIRED',
            message: 'درخواست تغییر داده فاقد هدر امنیتی معتبر است.',
          });
        }
      }
    }

    const token = extractAuthToken(req);
    const payload = verifySessionToken(token);
    if (!payload) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'نشست کاربری معتبر نیست یا منقضی شده است. لطفاً مجدداً وارد سیستم شوید.',
      });
    }

    const converged = await getLatestConvergedDatabase();
    (req as any)._convergedDb = converged;
    const { data: dbData } = converged;
    const usersList = Array.isArray(dbData?.users) && dbData.users.length > 0
      ? dbData.users
      : DEFAULT_INITIAL_DATA.users;
    const liveUser = usersList.find((u: any) => u?.id === payload.userId);

    if (!liveUser || liveUser.isActive === false) {
      clearSessionCookie(res, req);
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'حساب کاربری غیرفعال یا حذف شده است. لطفاً مجدداً وارد سیستم شوید.',
      });
    }

    // Revoke session immediately when the user's password/PIN was changed
    if (payload.pwSig && payload.pwSig !== computeSessionFingerprint(liveUser)) {
      clearSessionCookie(res, req);
      return res.status(401).json({
        success: false,
        code: 'SESSION_REVOKED',
        message: 'رمز عبور تغییر کرده است و نشست قبلی منقضی شد. لطفاً مجدداً وارد شوید.',
      });
    }

    (req as AuthenticatedRequest).authUser = {
      ...payload,
      username: String(liveUser.username || payload.username),
      role: String(liveUser.role || payload.role),
      permissions: normalizeUserPermissionsServer(liveUser.role, liveUser.permissions),
    };
    next();
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

app.use('/api', authGuardMiddleware);

// Strict read-only guard for 'accountant' role on all mutating /api/* endpoints (verifying live DB role)
const readOnlyAccountantGuard: express.RequestHandler = async (req, res, next) => {
  try {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      return next();
    }
    const p = req.path;
    if (
      p === '/auth/login' ||
      p === '/auth/logout' ||
      p === '/auth/switch-user' ||
      p === '/auth/recovery/request-telegram' ||
      p === '/auth/recovery/confirm-telegram' ||
      p === '/telegram/webhook' ||
      p.startsWith('/peer-sync/') ||
      p.startsWith('/messages') ||
      p.startsWith('/public/invoice/')
    ) {
      return next();
    }

    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) return next();

    if (isReadOnlyRoleUser(authUser)) {
      return res.status(403).json({
        success: false,
        code: 'READ_ONLY_ACCOUNTANT',
        message: 'حساب کاربری با سطح دسترسی حسابدار فقط مجاز به مشاهده اطلاعات است و امکان ثبت، ویرایش یا حذف ندارد.',
      });
    }

    return next();
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

app.use('/api', readOnlyAccountantGuard);

// Admin RBAC middleware verifying live DB role & active state
const requireAdmin: express.RequestHandler = async (req, res, next) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }
    if (!isAdminUser(authUser)) {
      return res.status(403).json({
        success: false,
        message: 'این عملیات منحصراً برای مدیر سیستم مجاز است.',
      });
    }
    next();
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

const requireAdminOrInventory: express.RequestHandler = async (req, res, next) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }
    if (!isAdminUser(authUser) && !authUser.permissions?.canManageInventory) {
      return res.status(403).json({
        success: false,
        message: 'این عملیات فقط برای مدیر سیستم یا مسئول انبار مجاز است.',
      });
    }
    next();
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// 1.0.4 Authenticated Session Verification Endpoint
app.get('/api/auth/me', async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser!;
    const { data: dbData } = await getRequestConvergedDatabase(req);
    const liveUser = (dbData?.users || []).find((u: any) => u.id === authUser.userId);
    if (!liveUser || liveUser.isActive === false) {
      clearSessionCookie(res, req);
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'حساب کاربری غیرفعال یا حذف شده است.',
      });
    }
    // Issue refreshed token if role/permissions changed
    const refreshedToken = signSessionToken(liveUser);
    setSessionCookie(req, res, refreshedToken);
    return res.json({
      success: true,
      token: refreshedToken,
      user: sanitizeUserForClient(liveUser),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// 1.0.5 Authenticated Switch-User Endpoint
app.post('/api/auth/switch-user', authLoginLimiter, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser!;
    const { targetUserId, username, password, directAdminSwitch } = req.body || {};

    const { data: dbData } = await getLatestConvergedDatabase();
    const usersList = Array.isArray(dbData?.users) ? dbData.users : DEFAULT_INITIAL_DATA.users;
    const callerUser = usersList.find((u: any) => u.id === authUser.userId);
    const callerIsAdmin = Boolean(callerUser && callerUser.isActive !== false && callerUser.role === 'admin');

    let targetUser: any = null;
    if (targetUserId) {
      targetUser = usersList.find((u: any) => u.id === targetUserId);
    } else if (username) {
      const cleanU = String(username).trim().toLowerCase();
      targetUser = usersList.find((u: any) => String(u?.username || '').trim().toLowerCase() === cleanU);
    }

    if (!targetUser) {
      return res.status(401).json({ success: false, message: 'نام کاربری یا رمز عبور اشتباه است.' });
    }
    if (targetUser.isActive === false) {
      return res.status(403).json({ success: false, message: 'این حساب کاربری غیرفعال است.' });
    }

    // Admin switching directly from UsersManager without re-typing password
    if (directAdminSwitch === true) {
      if (!callerIsAdmin) {
        return res.status(403).json({ success: false, message: 'فقط مدیر کل مجاز به تغییر مستقیم نشست است.' });
      }
    } else {
      const rawPass = String(password || '').trim();
      const attemptKey = getLoginAttemptKey(req, targetUser.username || String(targetUserId || 'switch'));
      const lockedSeconds = checkLoginLockout(attemptKey);
      if (lockedSeconds > 0) {
        return res.status(429).json({
          success: false,
          retryAfterSeconds: lockedSeconds,
          message: `به دلیل تلاش‌های ناموفق پیاپی، ورود به مدت ${toPersianDigitsServer(lockedSeconds)} ثانیه قفل است.`,
        });
      }

      const matchesTarget = verifyUserPasswordServer(targetUser, rawPass);
      const matchesCallerAdmin =
        callerIsAdmin && callerUser
          ? verifyUserPasswordServer(callerUser, rawPass)
          : false;

      if (!matchesTarget && !matchesCallerAdmin) {
        const fail = recordFailedLoginAttempt(attemptKey);
        await recordServerActivityLog(req, {
          userId: targetUser.id,
          userName: targetUser.fullName || targetUser.username,
          userRole: targetUser.role,
          userRoleTitle: targetUser.roleTitle,
          category: 'auth',
          actionType: fail.lockedSeconds > 0 ? 'failed_login_lockout' : 'failed_login',
          actionTitle: fail.lockedSeconds > 0 ? 'قفل موقت تعویض کاربر' : 'تلاش ناموفق برای تعویض کاربر',
          details: `رمز عبور اشتباه هنگام تعویض نشست به کاربر «${targetUser.fullName || targetUser.username}» توسط «${callerUser?.fullName || authUser.username}»`,
          severity: fail.lockedSeconds > 0 ? 'critical' : 'warning',
        });
        return res.status(fail.lockedSeconds > 0 ? 429 : 401).json({
          success: false,
          attemptsLeft: fail.attemptsLeft,
          retryAfterSeconds: fail.lockedSeconds,
          message:
            fail.lockedSeconds > 0
              ? 'به دلیل ۵ تلاش ناموفق پیاپی، ورود به مدت ۶۰ ثانیه قفل گردید.'
              : `رمز عبور وارد شده نادرست است. (${toPersianDigitsServer(fail.attemptsLeft)} تلاش باقی‌مانده)`,
        });
      }
      clearLoginAttempts(attemptKey);
    }

    await recordServerActivityLog(req, {
      userId: targetUser.id,
      userName: targetUser.fullName || targetUser.username,
      userRole: targetUser.role,
      userRoleTitle: targetUser.roleTitle,
      category: 'auth',
      actionType: 'switch_user',
      actionTitle: directAdminSwitch ? 'تغییر مستقیم نشست کاربر توسط مدیر' : 'ورود / تعویض نشست کاربری',
      details: `تغییر کاربر فعال از «${callerUser?.fullName || authUser.username}» به «${targetUser.fullName || targetUser.username}» (${targetUser.roleTitle || targetUser.role})`,
      severity: directAdminSwitch ? 'warning' : 'info',
      entityType: 'user',
      entityId: targetUser.id,
      entityLabel: targetUser.username,
    });

    const token = signSessionToken(targetUser);
    setSessionCookie(req, res, token);
    return res.json({
      success: true,
      token,
      user: sanitizeUserForClient(targetUser),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

// 1.1 & 1.2 Database Diagnostic Status & Connection Test (extracted to server/routes/systemRoutes.ts)
registerDatabaseDiagnosticRoutes(app, {
  dbFile: DB_FILE,
  testPostgresConnectionDetails,
  getBackupsList,
  requireAdmin,
});

// 1.3 Force Synchronization from Local to PostgreSQL or vice versa
app.post('/api/database/force-sync', requireAdmin, async (req, res) => {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const dataToSync = dbData || await loadStateFromPostgres() || readDatabase();
    const pgStatus = getPostgresStatus();
    
    if (!pgStatus.connected) {
      // Try testing connection
      const test = await testPostgresConnectionDetails();
      if (!test.connected) {
        return res.status(503).json({
          success: false,
          message: 'امکان اتصال به پایگاه داده PostgreSQL وجود ندارد. لطفاً از روشن بودن کانتینر دیتابیس اطمینان حاصل کنید.',
          details: test,
        });
      }
    }

    const saved = await saveStateToPostgres(dataToSync);
    if (saved) {
      return res.json({
        success: true,
        message: 'کلیه اطلاعات سیستم با موفقیت در جداول پایگاه‌داده PostgreSQL (mana_db) همگام‌سازی و ذخیره شد.',
      });
    } else {
      const errDetail = getLastPostgresSaveError();
      return res.status(500).json({
        success: false,
        message: errDetail
          ? `خطا در ثبت اطلاعات در دیتابیس PostgreSQL: ${errDetail}`
          : 'خطا در ثبت اطلاعات در دیتابیس PostgreSQL. لطفاً از اتصال کانتینر اطمینان حاصل فرمایید.',
      });
    }
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 1.4 Secure Non-Blocking Database Dump Endpoint (100% Read-Only, Isolated ACID Snapshot, Zero Table Wipe)
const handleSecureDatabaseDump = async (req: express.Request, res: express.Response) => {
  try {
    setNoCacheHeaders(res);
    const dump = await exportLiveDatabaseDump(async () => {
      const { data } = await getLatestConvergedDatabase();
      return data || readDatabase();
    });

    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${dump.filename}"`);
    res.send(dump.sql);
  } catch (err: any) {
    console.error('[Database Dump Error]:', err);
    res.status(500).json({ success: false, message: `خطا در تهیه خروجی پشتیبان دیتابیس: ${err.message}` });
  }
};

app.get('/api/database/dump-sql', requireAdmin, handleSecureDatabaseDump);
app.all('/api/database/export-sql', requireAdmin, handleSecureDatabaseDump);

// 1.5 Import SQL Script or Raw Data directly into PostgreSQL mana_db
app.post('/api/database/import-sql', requireAdmin, express.text({ type: ['application/sql', 'text/plain'], limit: '50mb' }), async (req, res) => {
  try {
    if (String(req.headers['x-confirm-sql-import'] || '').toLowerCase() !== 'true') {
      return res.status(400).json({
        success: false,
        message: 'برای اجرای فایل SQL تایید صریح مدیر الزامی است.',
      });
    }

    const rawSql = typeof req.body === 'string' ? req.body : req.body?.sql;
    if (!rawSql || typeof rawSql !== 'string' || rawSql.trim().length === 0) {
      return res.status(400).json({ success: false, message: 'محتوای فایل SQL ارسال نشده است.' });
    }

    // Strip SQL block/line comments before scanning so comment-split keywords cannot bypass validation
    const strippedSqlForScan = rawSql
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/--[^\r\n]*/g, ' ');
    const forbiddenSqlPatterns: Array<{ pattern: RegExp; label: string }> = [
      { pattern: /\bALTER\s+SYSTEM\b/i, label: 'ALTER SYSTEM' },
      { pattern: /\b(?:CREATE|ALTER|DROP)\s+(?:ROLE|USER)\b/i, label: 'مدیریت نقش یا کاربر پایگاه‌داده' },
      { pattern: /\b(?:CREATE|ALTER|DROP)\s+DATABASE\b/i, label: 'ایجاد، تغییر یا حذف پایگاه‌داده' },
      { pattern: /\b(?:CREATE|ALTER|DROP)\s+SCHEMA\b/i, label: 'تغییر ساختار Schema پایگاه‌داده' },
      { pattern: /\b(?:CREATE|ALTER)\s+(?:EXTENSION|FUNCTION|PROCEDURE)\b/i, label: 'ایجاد افزونه یا تابع پایگاه‌داده' },
      { pattern: /\b(?:CREATE|ALTER|DROP)\s+(?:EVENT\s+)?TRIGGER\b/i, label: 'ایجاد یا تغییر Trigger پایگاه‌داده' },
      { pattern: /\bSECURITY\s+DEFINER\b/i, label: 'SECURITY DEFINER' },
      { pattern: /\bDO\s+(?:\$\$|\$[a-zA-Z0-9_]*\$|')/i, label: 'بلوک اجرایی PL/pgSQL (DO)' },
      { pattern: /\b(?:EXECUTE|PREPARE|DEALLOCATE|CALL|LOAD)\b/i, label: 'دستور اجرایی پویا (EXECUTE/PREPARE/CALL/LOAD)' },
      { pattern: /\b(?:GRANT|REVOKE)\b/i, label: 'تغییر مجوزهای پایگاه‌داده' },
      { pattern: /\bSET\s+(?:ROLE|SESSION\s+AUTHORIZATION|(?:LOCAL\s+|SESSION\s+)?search_path)\b/i, label: 'تغییر نقش یا مسیر جستجوی نشست پایگاه‌داده' },
      { pattern: /\b(?:INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP)\b[\s\S]*?\bpg_(?:catalog|proc|authid|roles|shadow|class|extension)\b/i, label: 'دستکاری جداول سیستمی PostgreSQL' },
      { pattern: /\bCOPY\b[\s\S]*?\b(?:PROGRAM|FROM\s+['"])/i, label: 'COPY PROGRAM / FILE' },
      { pattern: /\bpg_execute_server_program\b/i, label: 'pg_execute_server_program' },
      { pattern: /\bpg_read_(?:server_|binary_)?file\b/i, label: 'pg_read_file' },
      { pattern: /\bpg_write_file\b/i, label: 'pg_write_file' },
      { pattern: /\bpg_(?:ls_dir|stat_file)\b/i, label: 'دسترسی به فایل‌سیستم سرور' },
      { pattern: /\bdblink\b/i, label: 'dblink' },
      { pattern: /\blo_import\b|\blo_export\b/i, label: 'lo_import / lo_export' },
      { pattern: /(^|\n)\s*\\!/, label: 'دستور سیستمی psql' },
    ];
    for (const rule of forbiddenSqlPatterns) {
      if (rule.pattern.test(strippedSqlForScan) || rule.pattern.test(rawSql)) {
        return res.status(400).json({
          success: false,
          message: `عملیات مسدود شد: فایل SQL حاوی دستور غیرمجاز (${rule.label}) است.`,
        });
      }
    }

    const pgStatus = getPostgresStatus();
    if (!pgStatus.connected) {
      // If postgres is not reachable, check if it contains valid JSON or state to sync locally
      return res.status(503).json({
        success: false,
        message: 'پایگاه‌داده PostgreSQL متصل نیست. برای اجرای دستورات SQL دیتابیس باید فعال باشد.',
      });
    }

    const freshData = await enqueueDbWrite(async () => {
      const execResult = await executeRawSql(rawSql);
      if (!execResult.success) {
        const err: any = new Error(execResult.message || 'خطا در اجرای اسکریپت SQL');
        err.execResult = execResult;
        throw err;
      }

      // Reload system_state from PostgreSQL if updated
      const reloaded = await loadStateFromPostgres();
      if (reloaded) {
        await writeDatabaseAsync(reloaded, true, false);
      }
      return reloaded;
    }).catch((err: any) => {
      if (err?.execResult) {
        res.status(500).json(err.execResult);
        return undefined;
      }
      throw err;
    });
    if (res.headersSent) return;

    const authUser = (req as AuthenticatedRequest).authUser;
    const liveUsers = freshData?.users || [];
    const actor = liveUsers.find((u: any) => u.id === authUser?.userId);
    await recordServerActivityLog(req, {
      userId: authUser?.userId || 'admin',
      userName: actor?.fullName || authUser?.username || 'مدیر سیستم',
      userRole: actor?.role || authUser?.role || 'admin',
      userRoleTitle: actor?.roleTitle,
      category: 'system',
      actionType: 'import_sql',
      actionTitle: 'اجرای اسکریپت بازیابی SQL',
      details: `اجرای مستقیم فایل SQL روی پایگاه‌داده PostgreSQL توسط مدیر سیستم (${actor?.fullName || authUser?.username || 'admin'})`,
      severity: 'critical',
    });

    res.json({
      success: true,
      message: 'فایل اسکریپت SQL پایگاه داده با موفقیت در دیتابیس mana_db اجرا و بازیابی شد.',
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 1.6 Create direct snapshot record in PostgreSQL db_backups table
app.post('/api/database/snapshot', requireAdmin, async (req, res) => {
  try {
    const label = req.body?.label || 'نسخه پشتیبان مستقیم دیتابیس';
    let data = await loadStateFromPostgres();
    if (!data) {
      data = readDatabase();
    }

    const snapResult = await createPostgresDbBackupRecord(label, data);
    res.json(snapResult);
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// -------------------------------------------------------------
// DUAL PERSISTENCE CONVERGENCE & WRITE SERIALIZATION (ZERO LOSS ENGINE)
// -------------------------------------------------------------

// Sequential promise chain to serialize all database writes and eliminate race conditions
let dbWriteQueue: Promise<any> = Promise.resolve();
let activeWriteQueueCount = 0;

function enqueueDbWrite<T>(task: () => Promise<T>): Promise<T> {
  const runTask = async () => {
    activeWriteQueueCount++;
    try {
      return await task();
    } finally {
      activeWriteQueueCount = Math.max(0, activeWriteQueueCount - 1);
    }
  };
  const next = dbWriteQueue.then(runTask, runTask);
  dbWriteQueue = next.catch(() => {});
  return next;
}

// Bi-directional state convergence: resolve to authoritative data with short TTL + mtime cache
async function getLatestConvergedDatabase(forceFresh = false): Promise<{ data: any; source: 'postgresql' | 'local-file' }> {
  if (!forceFresh && activeWriteQueueCount === 0 && convergedDbCache) {
    const age = Date.now() - convergedDbCache.loadedAt;
    const currentMtime = await getDbFileMtimeMsAsync();
    if (age < CONVERGED_CACHE_TTL_MS && currentMtime === convergedDbCache.fileMtimeMs) {
      return { data: convergedDbCache.data, source: convergedDbCache.source };
    }
  }

  const localData = readDatabase();
  const localRev = typeof localData?.revision === 'number' ? localData.revision : 1;
  const localUpdated = localData?.updatedAt ? new Date(localData.updatedAt).getTime() : 0;

  let pgData: any = null;
  if (getPostgresStatus().connected) {
    try {
      pgData = await loadStateFromPostgres();
    } catch (e: any) {
      console.warn('[Postgres Read Warning]:', e.message);
    }
  }

  const hasBusinessRecords = (candidate: any): boolean => {
    if (!candidate || typeof candidate !== 'object') return false;
    return (
      (Array.isArray(candidate.products) && candidate.products.length > 0) ||
      (Array.isArray(candidate.invoices) && candidate.invoices.length > 0) ||
      (Array.isArray(candidate.customers) && candidate.customers.length > 0) ||
      (Array.isArray(candidate.purchaseInvoices) && candidate.purchaseInvoices.length > 0) ||
      (Array.isArray(candidate.inboundReceipts) && candidate.inboundReceipts.length > 0)
    );
  };

  let resolved: { data: any; source: 'postgresql' | 'local-file' } = {
    data: localData,
    source: 'local-file',
  };

  if (pgData && typeof pgData === 'object') {
    const pgRev = typeof pgData.revision === 'number' ? pgData.revision : 1;
    const pgUpdated = pgData.updatedAt ? new Date(pgData.updatedAt).getTime() : 0;
    const pgHasEntities = hasBusinessRecords(pgData);
    const localHasEntities = hasBusinessRecords(localData);

    // Do not allow an unpopulated fresh PostgreSQL DB (rev <= 1, no records) to overwrite populated local state
    if (!pgHasEntities && pgRev <= 1 && localHasEntities) {
      resolved = { data: localData, source: 'local-file' };
    } else if (!localHasEntities && localRev <= 1 && pgHasEntities) {
      // Fresh local seed should always yield to populated PostgreSQL state
      resolved = { data: pgData, source: 'postgresql' };
    } else if (localRev > pgRev || (localRev === pgRev && localUpdated > pgUpdated)) {
      resolved = { data: localData, source: 'local-file' };
    } else {
      resolved = { data: pgData, source: 'postgresql' };
    }
  }

  updateConvergedDbCache(resolved.data, resolved.source);
  return resolved;
}

async function getRequestConvergedDatabase(req: express.Request): Promise<{ data: any; source: 'postgresql' | 'local-file' }> {
  const cached = (req as any)._convergedDb;
  if (cached && cached.data) return cached;
  const fresh = await getLatestConvergedDatabase();
  (req as any)._convergedDb = fresh;
  return fresh;
}

// Helper to set aggressive no-cache headers on real-time sync endpoints
function setNoCacheHeaders(res: express.Response) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
}

// 2. Fetch all shared data (Central synchronization with dual persistence & auto-convergence)
app.get('/api/db', async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const { data, source } = await getRequestConvergedDatabase(req);
    const authUser = (req as AuthenticatedRequest).authUser;
    const knownRev = Number(req.query.knownRev || 0);
    const knownChecksum = String(req.query.knownChecksum || '').trim();
    const currentRev = typeof data?.revision === 'number' ? data.revision : 1;
    const currentChecksum = String(data?.checksum || '').trim();

    if (
      knownRev > 0 &&
      knownRev === currentRev &&
      knownChecksum &&
      knownChecksum === currentChecksum
    ) {
      return res.json({
        success: true,
        unchanged: true,
        revision: currentRev,
        checksum: currentChecksum,
        source,
        database: 'mana_db',
        serverTime: new Date().toISOString(),
      });
    }

    res.json({
      success: true,
      data: sanitizeDbForClient(data, authUser),
      source,
      database: 'mana_db',
      serverTime: new Date().toISOString(),
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 3. Save or update database (Dual persistence: PostgreSQL mana_db + Local Snapshot with Serialized Queue & Zero Data Loss)
app.post('/api/db', dbWriteLimiter, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const incomingData = req.body;
    const authUser = (req as AuthenticatedRequest).authUser;
    if (isReadOnlyRoleUser(authUser)) {
      return res.status(403).json({
        success: false,
        code: 'READ_ONLY_ACCOUNTANT',
        message: 'کاربر حسابدار فقط مجاز به مشاهده اطلاعات است و امکان تغییر داده‌ها را ندارد.',
      });
    }
    const callerIsAdmin = isAdminUser(authUser);
    const callerCanManageUsers = callerIsAdmin || Boolean(authUser?.permissions?.canManageUsers);
    
    // Schema and structure validation
    const validation = validateDatabaseSchema(incomingData);
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: validation.error });
    }

    // Anti-prototype pollution check
    if (hasDangerousObjectKeysServer(incomingData)) {
      console.warn('[Security Alert] Blocked suspicious prototype-pollution key in /api/db payload');
      return res.status(403).json({ success: false, message: 'درخواست غیرمجاز شناسایی و مسدود شد.' });
    }

    // Execute save operation inside the serialized write queue to prevent concurrent race conditions
    const result = await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const currentRev = typeof currentDb.revision === 'number' ? currentDb.revision : 1;
      const nowIso = new Date().toISOString();
      const isStaleRevision =
        typeof incomingData.baseRevision === 'number' &&
        incomingData.baseRevision > 0 &&
        incomingData.baseRevision < currentRev;
      
      // Protect settings: only full admins may modify global settings; inventory managers may adjust safe warehouse/exit-slip fields only
      let mergedSettings = currentDb.settings;
      if (incomingData.settings && typeof incomingData.settings === 'object') {
        if (callerIsAdmin) {
          mergedSettings = {
            ...(currentDb.settings || {}),
            ...incomingData.settings,
            updatedAt: incomingData.settings.updatedAt || nowIso,
          };
          if (Array.isArray(incomingData.settings.warehouses)) {
            mergedSettings.warehouses = incomingData.settings.warehouses;
          }
        } else if (authUser?.permissions?.canManageInventory) {
          const whPatch: Record<string, any> = {};
          const safeWarehouseKeys = [
            'warehouses',
            'defaultWarehouseId',
            'originWarehouseName',
            'originWarehouseCode',
            'originWarehouseAddress',
            'originWarehousePhone',
            'originWarehouseManager',
            'exitSlipPrintLayout',
          ];
          for (const k of safeWarehouseKeys) {
            if (Object.prototype.hasOwnProperty.call(incomingData.settings, k)) {
              whPatch[k] = incomingData.settings[k];
            }
          }
          if (Object.keys(whPatch).length > 0) {
            mergedSettings = {
              ...(currentDb.settings || {}),
              ...whPatch,
              updatedAt: nowIso,
            };
          }
        }
      }

      // Comprehensive multi-entity tombstones to prevent zombie resurrections across all devices
      const prevTombstones = currentDb.tombstones || {};
      const incomingTombstones = incomingData.tombstones || {};

      const mergeTombstoneList = (entityKey: string, extraIds: string[] = []): string[] => {
        const set = new Set<string>();
        const existing = Array.isArray(prevTombstones[entityKey]) ? prevTombstones[entityKey] : [];
        const incoming = Array.isArray(incomingTombstones[entityKey]) ? incomingTombstones[entityKey] : [];
        existing.forEach((id: string) => { if (typeof id === 'string' && id.trim()) set.add(id.trim()); });
        incoming.forEach((id: string) => { if (typeof id === 'string' && id.trim()) set.add(id.trim()); });
        extraIds.forEach((id: string) => { if (typeof id === 'string' && id.trim()) set.add(id.trim()); });
        return Array.from(set).slice(-2000);
      };

      const extraDeletedInvoiceIds = Array.isArray(incomingData.deletedInvoiceIds) ? incomingData.deletedInvoiceIds : [];
      const currentLegacyDeleted = Array.isArray(currentDb.deletedInvoiceIds) ? currentDb.deletedInvoiceIds : [];

      const findAddedIds = (entityKey: string, extraIds: string[] = []): string[] => {
        const prevSet = new Set(
          (Array.isArray(prevTombstones[entityKey]) ? prevTombstones[entityKey] : []).map((x: any) => String(x || '').trim())
        );
        const incoming = Array.isArray(incomingTombstones[entityKey]) ? incomingTombstones[entityKey] : [];
        const added: string[] = [];
        for (const rawId of [...incoming, ...extraIds]) {
          const clean = String(rawId || '').trim();
          if (clean && !prevSet.has(clean)) added.push(clean);
        }
        return added;
      };

      const callerIsWarehouse = authUser?.role === 'warehouse';
      const canDeleteInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canDeleteInvoice));
      const canManageInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canManageInventory));
      const canCreatePurch = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canCreatePurchaseInvoice));
      const canManageCust = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canManageCustomers));
      const canSettleInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canSettleInvoices));

      if (callerIsWarehouse) {
        const warehouseBlockedDeletes =
          findAddedIds('invoices', extraDeletedInvoiceIds).length > 0 ||
          findAddedIds('products').length > 0 ||
          findAddedIds('inboundReceipts').length > 0 ||
          findAddedIds('directTransfers').length > 0 ||
          findAddedIds('categories').length > 0 ||
          findAddedIds('purchaseInvoices').length > 0 ||
          findAddedIds('customers').length > 0 ||
          findAddedIds('customerTransactions').length > 0 ||
          findAddedIds('savedVehicles').length > 0 ||
          findAddedIds('users').length > 0;
        if (warehouseBlockedDeletes) {
          const err: any = new Error('کاربر انباردار فقط مجاز به ثبت ورود و خروج حواله‌ها است و امکان حذف اطلاعات را ندارد.');
          err.statusCode = 403;
          throw err;
        }
      }

      if (!canDeleteInv && findAddedIds('invoices', extraDeletedInvoiceIds).length > 0) {
        const err: any = new Error('شما مجوز حذف یا ابطال فاکتورهای فروش را ندارید.');
        err.statusCode = 403;
        throw err;
      }
      if (!canManageInv && (
        findAddedIds('products').length > 0 ||
        findAddedIds('inboundReceipts').length > 0 ||
        findAddedIds('directTransfers').length > 0 ||
        findAddedIds('categories').length > 0
      )) {
        const err: any = new Error('شما مجوز حذف اقلام انبار، دسته‌بندی‌ها یا حواله‌ها را ندارید.');
        err.statusCode = 403;
        throw err;
      }
      if (!canDeleteInv && !canCreatePurch && findAddedIds('purchaseInvoices').length > 0) {
        const err: any = new Error('شما مجوز حذف فاکتور خرید را ندارید.');
        err.statusCode = 403;
        throw err;
      }
      if (!canManageCust && findAddedIds('customers').length > 0) {
        const err: any = new Error('شما مجوز حذف مشتریان را ندارید.');
        err.statusCode = 403;
        throw err;
      }
      if (!canManageCust && !canSettleInv && findAddedIds('customerTransactions').length > 0) {
        const err: any = new Error('شما مجوز حذف تراکنش‌های مالی مشتری را ندارید.');
        err.statusCode = 403;
        throw err;
      }
      if (!callerCanManageUsers && findAddedIds('users').length > 0) {
        const err: any = new Error('شما مجوز حذف کاربران را ندارید.');
        err.statusCode = 403;
        throw err;
      }

      const normalizeServerCategory = (val: any) =>
        String(val || '')
          .replace(/[\u200B\uFEFF]/g, '')
          .replace(/[يیى]/g, 'ی')
          .replace(/[كک]/g, 'ک')
          .replace(/\s+/g, ' ')
          .trim();
      const normalizeServerCategoryKey = (val: any) => normalizeServerCategory(val).toLowerCase();

      const revivedCatSet = new Set<string>(
        canManageInv && Array.isArray(incomingData.reviveCategories)
          ? incomingData.reviveCategories.map((c: string) => normalizeServerCategoryKey(c)).filter(Boolean)
          : []
      );

      const copyPrevTombstones = (entityKey: string): string[] =>
        Array.isArray(prevTombstones[entityKey]) ? prevTombstones[entityKey].map(String) : [];

      const combinedTombstones = callerIsWarehouse
        ? {
            invoices: mergeTombstoneList('invoices', [...currentLegacyDeleted]).filter((id) =>
              copyPrevTombstones('invoices').includes(id) || currentLegacyDeleted.includes(id)
            ),
            products: copyPrevTombstones('products'),
            customers: copyPrevTombstones('customers'),
            purchaseInvoices: copyPrevTombstones('purchaseInvoices'),
            inboundReceipts: copyPrevTombstones('inboundReceipts'),
            directTransfers: copyPrevTombstones('directTransfers'),
            savedVehicles: copyPrevTombstones('savedVehicles'),
            customerTransactions: copyPrevTombstones('customerTransactions'),
            users: copyPrevTombstones('users'),
            categories: copyPrevTombstones('categories'),
          }
        : {
            invoices: mergeTombstoneList('invoices', [...extraDeletedInvoiceIds, ...currentLegacyDeleted]),
            products: mergeTombstoneList('products'),
            customers: mergeTombstoneList('customers'),
            purchaseInvoices: mergeTombstoneList('purchaseInvoices'),
            inboundReceipts: mergeTombstoneList('inboundReceipts'),
            directTransfers: mergeTombstoneList('directTransfers'),
            savedVehicles: mergeTombstoneList('savedVehicles'),
            customerTransactions: mergeTombstoneList('customerTransactions'),
            users: callerCanManageUsers ? mergeTombstoneList('users') : copyPrevTombstones('users'),
            categories: canManageInv
              ? mergeTombstoneList('categories').filter((c: string) => {
                  const k = normalizeServerCategoryKey(c);
                  return Boolean(k) && k !== 'عمومی' && !revivedCatSet.has(k);
                })
              : copyPrevTombstones('categories'),
          };

      const invoiceDelSet = new Set<string>(combinedTombstones.invoices);
      const productDelSet = new Set<string>(combinedTombstones.products);
      const customerDelSet = new Set<string>(combinedTombstones.customers);
      const purchaseDelSet = new Set<string>(combinedTombstones.purchaseInvoices);
      const inboundDelSet = new Set<string>(combinedTombstones.inboundReceipts);
      const transferDelSet = new Set<string>(combinedTombstones.directTransfers);
      const vehicleDelSet = new Set<string>(combinedTombstones.savedVehicles);
      const transactionDelSet = new Set<string>(combinedTombstones.customerTransactions || []);
      const userDelSet = new Set<string>(combinedTombstones.users);
      const categoryDelSet = new Set<string>(
        combinedTombstones.categories.map((c: string) => normalizeServerCategoryKey(c)).filter((k: string) => Boolean(k) && k !== 'عمومی')
      );

      const resolveCollection = (currentArr: any[], incomingArr: any, delSet: Set<string>): any[] => {
        if (!Array.isArray(incomingArr)) {
          return (Array.isArray(currentArr) ? currentArr : []).filter((item: any) => !delSet.has(item?.id));
        }
        if (isStaleRevision) {
          return mergeCollectionById(currentArr, incomingArr, delSet);
        }
        return incomingArr.filter((item: any) => !delSet.has(item?.id));
      };

      const preserveReminderMarkers = (prevArr: any[], resolvedArr: any[]) => {
        const prevMap = new Map<string, any>();
        (Array.isArray(prevArr) ? prevArr : []).forEach((item: any) => {
          if (item?.id) prevMap.set(item.id, item);
        });
        return resolvedArr.map((item: any) => {
          const prev = item?.id ? prevMap.get(item.id) : null;
          if (!prev) return item;
          const next = { ...item };
          if (!next.proformaReminderSentAt && prev.proformaReminderSentAt) {
            next.proformaReminderSentAt = prev.proformaReminderSentAt;
          }
          const prevDueNorm = normalizeJalaliDateServer(prev.chequeDueDate);
          const nextDueNorm = normalizeJalaliDateServer(next.chequeDueDate);
          if (
            prev.chequeReminderSentForDate &&
            prevDueNorm &&
            nextDueNorm === prevDueNorm &&
            !next.chequeReminderSentForDate
          ) {
            next.chequeReminderSentForDate = prev.chequeReminderSentForDate;
            if (prev.chequeReminderSentAt) {
              next.chequeReminderSentAt = prev.chequeReminderSentAt;
            }
          }
          return next;
        });
      };

      const callerCanViewBuyPrices = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canViewBuyPrices));
      const canCreateSalesInv = !callerIsWarehouse && (callerIsAdmin || Boolean(authUser?.permissions?.canCreateInvoice));
      const canViewPurch =
        !callerIsWarehouse &&
        (callerIsAdmin ||
          Boolean(authUser?.permissions?.canViewPurchaseInvoices) ||
          canCreatePurch);

      const canFullWriteSalesInvoices = canCreateSalesInv || canDeleteInv;
      const canSettleSalesInvoicesOnly = !canFullWriteSalesInvoices && canSettleInv;

      const canManageProductCatalog = callerIsAdmin || canManageInv || canCreatePurch;
      const canAdjustProductStockOnly = !canManageProductCatalog && (canCreateSalesInv || callerIsWarehouse);

      const canWriteCustomers = callerIsAdmin || canManageCust;

      const canFullWritePurchases = callerIsAdmin || canCreatePurch;
      const canSyncPurchaseStatusOnly = !canFullWritePurchases && (canManageInv || callerIsWarehouse);
      const canSettlePurchasesOnly = !canFullWritePurchases && canSettleInv && canViewPurch && callerCanViewBuyPrices;

      const canWriteInboundReceipts = callerIsAdmin || canManageInv || canCreatePurch || callerIsWarehouse;
      const canWriteVehicles = callerIsAdmin || canManageInv || canCreatePurch || canCreateSalesInv || callerIsWarehouse;
      const canWriteMovements = callerIsAdmin || canManageInv || canCreatePurch || canCreateSalesInv || canDeleteInv || callerIsWarehouse;

      const currentProductsList = Array.isArray(currentDb.products) ? currentDb.products : [];
      const currentProductsById = new Map<string, any>();
      currentProductsList.forEach((p: any) => {
        if (p?.id) currentProductsById.set(p.id, p);
      });
      const currentInvoicesList = Array.isArray(currentDb.invoices) ? currentDb.invoices : [];
      const currentInvoicesById = new Map<string, any>();
      currentInvoicesList.forEach((inv: any) => {
        if (inv?.id) currentInvoicesById.set(inv.id, inv);
      });
      const currentPurchasesList = Array.isArray(currentDb.purchaseInvoices) ? currentDb.purchaseInvoices : [];
      const currentPurchasesById = new Map<string, any>();
      currentPurchasesList.forEach((p: any) => {
        if (p?.id) currentPurchasesById.set(p.id, p);
      });
      const currentInboundList = Array.isArray(currentDb.inboundReceipts) ? currentDb.inboundReceipts : [];
      const currentInboundById = new Map<string, any>();
      currentInboundList.forEach((r: any) => {
        if (r?.id) currentInboundById.set(r.id, r);
      });

      const lookupServerBuyPrice = (productId?: string, variantId?: string): number => {
        if (!productId) return 0;
        const prod = currentProductsById.get(productId);
        if (!prod) return 0;
        if (variantId && Array.isArray(prod.variants)) {
          const v = prod.variants.find((vr: any) => vr?.id === variantId);
          if (v && Number(v.buyPrice) > 0) return Number(v.buyPrice);
        }
        return Math.max(0, Number(prod.buyPrice ?? prod.purchasePrice) || 0);
      };

      // 1. Products (enforce catalog vs stock-only permissions + protect hidden buy prices)
      let finalProducts: any[];
      if (canManageProductCatalog) {
        const resolvedProducts = resolveCollection(currentProductsList, incomingData.products, productDelSet);
        finalProducts = callerCanViewBuyPrices
          ? resolvedProducts
          : resolvedProducts.map((prod: any) => {
              if (!prod || typeof prod !== 'object') return prod;
              const prevProd = prod.id ? currentProductsById.get(prod.id) : null;
              const prevVarMap = new Map<string, any>();
              if (prevProd && Array.isArray(prevProd.variants)) {
                prevProd.variants.forEach((v: any) => {
                  if (v?.id) prevVarMap.set(v.id, v);
                });
              }
              const nextVariants = Array.isArray(prod.variants)
                ? prod.variants.map((v: any) => {
                    if (!v || typeof v !== 'object') return v;
                    const pv = v.id ? prevVarMap.get(v.id) : null;
                    return {
                      ...v,
                      buyPrice: pv ? Math.max(0, Number(pv.buyPrice) || 0) : 0,
                    };
                  })
                : prod.variants;
              return {
                ...prod,
                buyPrice: prevProd ? Math.max(0, Number(prevProd.buyPrice ?? prevProd.purchasePrice) || 0) : 0,
                purchasePrice: prevProd ? Math.max(0, Number(prevProd.purchasePrice ?? prevProd.buyPrice) || 0) : 0,
                priceHistory: prevProd && Array.isArray(prevProd.priceHistory) ? prevProd.priceHistory : [],
                ...(nextVariants !== undefined ? { variants: nextVariants } : {}),
              };
            });
      } else if (canAdjustProductStockOnly && Array.isArray(incomingData.products)) {
        const allowNegativeStock = Boolean(currentDb.settings?.allowNegativeStock);
        const incomingProdById = new Map<string, any>();
        incomingData.products.forEach((p: any) => {
          if (p?.id) incomingProdById.set(p.id, p);
        });
        finalProducts = currentProductsList.map((prevProd: any) => {
          const incProd = prevProd?.id ? incomingProdById.get(prevProd.id) : null;
          if (!incProd) return prevProd;
          const hasVars = Boolean(prevProd.hasVariants && Array.isArray(prevProd.variants) && prevProd.variants.length > 0);
          if (hasVars && Array.isArray(incProd.variants)) {
            const incVarById = new Map<string, any>();
            incProd.variants.forEach((v: any) => {
              if (v?.id) incVarById.set(v.id, v);
            });
            const nextVariants = prevProd.variants.map((pv: any) => {
              const iv = pv?.id ? incVarById.get(pv.id) : null;
              if (!iv || iv.stock === undefined) return pv;
              const parsedStock = Number(iv.stock);
              if (!Number.isFinite(parsedStock) || (!allowNegativeStock && parsedStock < 0)) {
                const err: any = new Error('مقدار موجودی کالا نامعتبر است یا با تنظیمات عدم فروش منفی مغایرت دارد.');
                err.statusCode = 400;
                throw err;
              }
              return { ...pv, stock: parsedStock };
            });
            const totalStock = nextVariants.reduce((sum: number, v: any) => sum + (Number(v.stock) || 0), 0);
            return {
              ...prevProd,
              variants: nextVariants,
              stock: totalStock,
              updatedAt: typeof incProd.updatedAt === 'string' ? incProd.updatedAt.slice(0, 60) : prevProd.updatedAt,
            };
          }
          if (incProd.stock === undefined) return prevProd;
          const parsedStock = Number(incProd.stock);
          if (!Number.isFinite(parsedStock) || (!allowNegativeStock && parsedStock < 0)) {
            const err: any = new Error('مقدار موجودی کالا نامعتبر است یا با تنظیمات عدم فروش منفی مغایرت دارد.');
            err.statusCode = 400;
            throw err;
          }
          if (parsedStock === Number(prevProd.stock)) {
            return prevProd;
          }
          return {
            ...prevProd,
            stock: parsedStock,
            updatedAt: typeof incProd.updatedAt === 'string' ? incProd.updatedAt.slice(0, 60) : prevProd.updatedAt,
          };
        });
      } else {
        finalProducts = currentProductsList;
      }

      const callerCanManageShareLinks = callerIsAdmin || canCreateSalesInv || canManageCust;

      // 2. Sales Invoices (full create/edit/delete vs settlement-only + protect hidden item buyPrice & shareLink secrets)
      let finalInvoices: any[];
      if (canFullWriteSalesInvoices) {
        const resolvedInvoices = preserveReminderMarkers(
          currentInvoicesList,
          resolveCollection(currentInvoicesList, incomingData.invoices, invoiceDelSet)
        );
        finalInvoices = resolvedInvoices.map((inv: any) => {
          if (!inv || typeof inv !== 'object') return inv;
          const prevInv = inv.id ? currentInvoicesById.get(inv.id) : null;
          let nextInv = inv;
          if (!callerCanViewBuyPrices && Array.isArray(inv.items)) {
            const prevItemsById = new Map<string, any>();
            if (prevInv && Array.isArray(prevInv.items)) {
              prevInv.items.forEach((it: any) => {
                if (it?.id) prevItemsById.set(it.id, it);
              });
            }
            nextInv = {
              ...inv,
              items: inv.items.map((it: any) => {
                if (!it || typeof it !== 'object') return it;
                const prevIt = it.id ? prevItemsById.get(it.id) : null;
                const serverBuy =
                  prevIt && Number(prevIt.buyPrice) > 0
                    ? Number(prevIt.buyPrice)
                    : lookupServerBuyPrice(it.productId, it.variantId);
                return { ...it, buyPrice: serverBuy };
              }),
            };
          }
          if (callerCanManageShareLinks && nextInv.shareLink) {
            nextInv = { ...nextInv, shareLink: sealShareLinkServer(nextInv.shareLink, prevInv?.shareLink) };
          } else if (prevInv?.shareLink) {
            nextInv = { ...nextInv, shareLink: prevInv.shareLink };
          }
          return nextInv;
        });
      } else if (canSettleSalesInvoicesOnly && Array.isArray(incomingData.invoices)) {
        const incomingInvById = new Map<string, any>();
        incomingData.invoices.forEach((inv: any) => {
          if (inv?.id) incomingInvById.set(inv.id, inv);
        });
        finalInvoices = currentInvoicesList.map((prevInv: any) => {
          const incInv = prevInv?.id ? incomingInvById.get(prevInv.id) : null;
          if (!incInv) return prevInv;
          const maxTotal = Math.max(0, Number(prevInv.finalTotal) || 0);
          let nextPaidAmount = prevInv.paidAmount;
          if (incInv.paidAmount !== undefined) {
            const parsedPaid = Number(incInv.paidAmount);
            if (!Number.isFinite(parsedPaid) || parsedPaid < 0 || parsedPaid > maxTotal + 0.01) {
              const err: any = new Error('مبلغ پرداختی باید عددی معتبر بین صفر تا جمع کل فاکتور باشد.');
              err.statusCode = 400;
              throw err;
            }
            nextPaidAmount = Math.min(parsedPaid, maxTotal);
          }
          let nextPaymentHistory = prevInv.paymentHistory;
          if (Array.isArray(incInv.paymentHistory)) {
            let sumHistory = 0;
            const sanitizedHistory = incInv.paymentHistory
              .filter((r: any) => r && typeof r === 'object')
              .slice(0, 200)
              .map((r: any, idx: number) => {
                const amt = Number(r.amount);
                if (!Number.isFinite(amt) || amt < 0 || amt > maxTotal + 0.01) {
                  const err: any = new Error('مبلغ یکی از دریافتی‌های ثبت‌شده نامعتبر است.');
                  err.statusCode = 400;
                  throw err;
                }
                sumHistory += amt;
                return {
                  id: String(r.id || `pay-${prevInv.id}-${idx}`).slice(0, 120),
                  amount: amt,
                  date: String(r.date || prevInv.date || '').slice(0, 30),
                  paymentMethod: r.paymentMethod,
                  chequeNumber: r.chequeNumber ? String(r.chequeNumber).slice(0, 80) : undefined,
                  chequeDueDate: r.chequeDueDate ? String(r.chequeDueDate).slice(0, 30) : undefined,
                  chequeName: r.chequeName ? String(r.chequeName).slice(0, 120) : undefined,
                  trackingNumber: r.trackingNumber ? String(r.trackingNumber).slice(0, 100) : undefined,
                  notes: r.notes ? String(r.notes).slice(0, 500) : undefined,
                  recordedBy: r.recordedBy ? String(r.recordedBy).slice(0, 120) : undefined,
                  createdAt: String(r.createdAt || new Date().toISOString()).slice(0, 60),
                };
              });
            if (sumHistory > maxTotal + 0.01) {
              const err: any = new Error('جمع دریافتی‌های ثبت‌شده نمی‌تواند از مبلغ کل فاکتور بیشتر باشد.');
              err.statusCode = 400;
              throw err;
            }
            nextPaymentHistory = sanitizedHistory;
          }
          const dueChanged =
            incInv.paymentMethod === 'cheque' &&
            normalizeJalaliDateServer(incInv.chequeDueDate) !== normalizeJalaliDateServer(prevInv.chequeDueDate);
          return {
            ...prevInv,
            paymentStatus: incInv.paymentStatus ?? prevInv.paymentStatus,
            paidAmount: nextPaidAmount,
            paidDate: incInv.paidDate !== undefined ? incInv.paidDate : prevInv.paidDate,
            paymentHistory: nextPaymentHistory,
            paymentMethod: incInv.paymentMethod ?? prevInv.paymentMethod,
            chequeNumber: incInv.chequeNumber !== undefined ? incInv.chequeNumber : prevInv.chequeNumber,
            chequeDueDate: incInv.chequeDueDate !== undefined ? incInv.chequeDueDate : prevInv.chequeDueDate,
            chequeName: incInv.chequeName !== undefined ? incInv.chequeName : prevInv.chequeName,
            transferDescription:
              incInv.transferDescription !== undefined ? incInv.transferDescription : prevInv.transferDescription,
            chequeReminderSentAt: dueChanged ? undefined : prevInv.chequeReminderSentAt,
            chequeReminderSentForDate: dueChanged ? undefined : prevInv.chequeReminderSentForDate,
            updatedAt: incInv.updatedAt || prevInv.updatedAt,
          };
        });
      } else if (callerIsWarehouse && Array.isArray(incomingData.invoices)) {
        const incomingInvById = new Map<string, any>();
        incomingData.invoices.forEach((inv: any) => {
          if (inv?.id) incomingInvById.set(inv.id, inv);
        });
        const allowedExitFields = [
          'printCount',
          'lastPrintedAt',
          'lastPrintedBy',
          'history',
          'isDelivered',
          'deliveryStatus',
          'deliveryBatches',
          'deliveredAt',
          'deliveredBy',
          'receiverName',
          'receiverPhone',
          'vehicleInfo',
          'deliveryNotes',
        ];
        finalInvoices = currentInvoicesList.map((prevInv: any) => {
          if (!prevInv || typeof prevInv !== 'object' || prevInv.isProforma) return prevInv;
          const incInv = prevInv.id ? incomingInvById.get(prevInv.id) : null;
          if (!incInv || !incInv.exitSlip || typeof incInv.exitSlip !== 'object') return prevInv;
          const prevExit = prevInv.exitSlip && typeof prevInv.exitSlip === 'object' ? prevInv.exitSlip : {};
          const nextExit: Record<string, any> = { ...prevExit };
          for (const field of allowedExitFields) {
            if (Object.prototype.hasOwnProperty.call(incInv.exitSlip, field) && incInv.exitSlip[field] !== undefined) {
              nextExit[field] = incInv.exitSlip[field];
            }
          }
          // Preserve immutable exit slip identity fields
          nextExit.invoiceId = prevInv.id;
          if (prevExit.slipNumber) {
            nextExit.slipNumber = prevExit.slipNumber;
          }
          return {
            ...prevInv,
            exitSlip: nextExit,
          };
        });
      } else {
        finalInvoices = currentInvoicesList;
      }

      // 3. Customers (protect & seal customer portal shareLink PINs)
      const currentCustomersList = Array.isArray(currentDb.customers) ? currentDb.customers : [];
      const currentCustomersById = new Map<string, any>();
      currentCustomersList.forEach((c: any) => {
        if (c?.id) currentCustomersById.set(c.id, c);
      });
      const finalCustomers = canWriteCustomers
        ? resolveCollection(currentCustomersList, incomingData.customers, customerDelSet).map((c: any) => {
            if (!c || typeof c !== 'object') return c;
            const prevC = c.id ? currentCustomersById.get(c.id) : null;
            if (callerCanManageShareLinks && c.shareLink) {
              return { ...c, shareLink: sealShareLinkServer(c.shareLink, prevC?.shareLink) };
            }
            if (prevC?.shareLink) {
              return { ...c, shareLink: prevC.shareLink };
            }
            return c;
          })
        : currentCustomersList;

      // 4. Purchase Invoices (full write vs status/settlement-only; cashiers cannot mutate purchase invoices)
      let finalPurchases: any[];
      if (canFullWritePurchases) {
        const resolvedPurchases = preserveReminderMarkers(
          currentPurchasesList,
          resolveCollection(currentPurchasesList, incomingData.purchaseInvoices, purchaseDelSet)
        );
        finalPurchases = callerCanViewBuyPrices
          ? resolvedPurchases
          : resolvedPurchases.map((pi: any) => {
              if (!pi || typeof pi !== 'object') return pi;
              const prevPi = pi.id ? currentPurchasesById.get(pi.id) : null;
              if (!prevPi) return pi;
              const prevPiItems = Array.isArray(prevPi.items) ? prevPi.items : [];
              const prevPiItemsById = new Map<string, any>();
              prevPiItems.forEach((it: any) => {
                if (it?.id) prevPiItemsById.set(it.id, it);
              });
              let itemsChanged = !Array.isArray(pi.items) || pi.items.length !== prevPiItems.length;
              const nextItems = Array.isArray(pi.items)
                ? pi.items.map((it: any) => {
                    if (!it || typeof it !== 'object') return it;
                    const prevIt = it?.id ? prevPiItemsById.get(it.id) : null;
                    if (prevIt) {
                      const nextQty = Number(it.quantity) || 0;
                      const prevQty = Number(prevIt.quantity) || 0;
                      const unitBuy = Number(prevIt.buyPrice) || 0;
                      const disc = Number(prevIt.discount) || 0;
                      if (nextQty !== prevQty) itemsChanged = true;
                      const lineTotal =
                        nextQty === prevQty
                          ? (prevIt.total ?? Math.max(0, nextQty * unitBuy - disc))
                          : Math.max(0, nextQty * unitBuy - disc);
                      return { ...it, buyPrice: prevIt.buyPrice, discount: prevIt.discount, total: lineTotal };
                    }
                    itemsChanged = true;
                    const serverBuy = it.isService ? 0 : lookupServerBuyPrice(it.productId, it.variantId);
                    const nextQty = Number(it.quantity) || 0;
                    const lineTotal = Math.max(0, nextQty * serverBuy);
                    return { ...it, buyPrice: serverBuy, discount: 0, total: lineTotal };
                  })
                : pi.items;
              const recomputedSubtotal = itemsChanged && Array.isArray(nextItems)
                ? nextItems.reduce((sum: number, it: any) => sum + (Number(it?.total) || 0), 0)
                : (prevPi.subtotal ?? pi.subtotal);
              const totalDiscount = prevPi.totalDiscount ?? pi.totalDiscount ?? 0;
              const taxAmount = prevPi.taxAmount ?? pi.taxAmount ?? 0;
              const shippingCost = prevPi.shippingCost ?? pi.shippingCost ?? 0;
              const recomputedFinalTotal = itemsChanged
                ? Math.max(0, recomputedSubtotal - Number(totalDiscount || 0) + Number(taxAmount || 0) + Number(shippingCost || 0))
                : (prevPi.finalTotal ?? pi.finalTotal);
              return {
                ...pi,
                subtotal: recomputedSubtotal,
                totalDiscount,
                taxAmount,
                shippingCost,
                finalTotal: recomputedFinalTotal,
                paidAmount: prevPi.paidAmount ?? pi.paidAmount,
                paymentStatus: prevPi.paymentStatus ?? pi.paymentStatus,
                items: nextItems,
              };
            });
      } else if ((canSyncPurchaseStatusOnly || canSettlePurchasesOnly) && Array.isArray(incomingData.purchaseInvoices)) {
        const incomingPiById = new Map<string, any>();
        incomingData.purchaseInvoices.forEach((pi: any) => {
          if (pi?.id) incomingPiById.set(pi.id, pi);
        });
        const allowedPurchaseStatuses = new Set(['pending_receipt', 'has_discrepancy', 'completed', 'cancelled']);
        const allowedPayStatuses = new Set(['paid', 'partial', 'unpaid']);
        const allowedPayMethods = new Set(['cash', 'pos', 'transfer', 'cheque', 'credit']);
        finalPurchases = currentPurchasesList.map((prevPi: any) => {
          const incPi = prevPi?.id ? incomingPiById.get(prevPi.id) : null;
          if (!incPi) return prevPi;
          const nextPi = { ...prevPi };
          if (canSyncPurchaseStatusOnly && incPi.status !== undefined) {
            if (!allowedPurchaseStatuses.has(String(incPi.status))) {
              const err: any = new Error('وضعیت فاکتور خرید نامعتبر است.');
              err.statusCode = 400;
              throw err;
            }
            nextPi.status = incPi.status;
          }
          if (canSettlePurchasesOnly) {
            const maxTotal = Math.max(0, Number(prevPi.finalTotal) || 0);
            if (incPi.paidAmount !== undefined) {
              const parsedPaid = Number(incPi.paidAmount);
              if (!Number.isFinite(parsedPaid) || parsedPaid < 0 || parsedPaid > maxTotal + 0.01) {
                const err: any = new Error('مبلغ پرداختی فاکتور خرید باید عددی معتبر بین صفر تا جمع کل فاکتور باشد.');
                err.statusCode = 400;
                throw err;
              }
              nextPi.paidAmount = Math.min(parsedPaid, maxTotal);
            }
            if (incPi.paymentStatus !== undefined) {
              if (!allowedPayStatuses.has(String(incPi.paymentStatus))) {
                const err: any = new Error('وضعیت تسویه فاکتور خرید نامعتبر است.');
                err.statusCode = 400;
                throw err;
              }
              nextPi.paymentStatus = incPi.paymentStatus;
            }
            if (incPi.paymentMethod !== undefined) {
              if (!allowedPayMethods.has(String(incPi.paymentMethod))) {
                const err: any = new Error('روش پرداخت فاکتور خرید نامعتبر است.');
                err.statusCode = 400;
                throw err;
              }
              nextPi.paymentMethod = incPi.paymentMethod;
            }
            const dueChanged =
              nextPi.paymentMethod === 'cheque' &&
              normalizeJalaliDateServer(incPi.chequeDueDate) !== normalizeJalaliDateServer(prevPi.chequeDueDate);
            nextPi.chequeNumber =
              incPi.chequeNumber !== undefined
                ? (incPi.chequeNumber ? String(incPi.chequeNumber).slice(0, 80) : undefined)
                : prevPi.chequeNumber;
            nextPi.chequeDueDate =
              incPi.chequeDueDate !== undefined
                ? (incPi.chequeDueDate ? String(incPi.chequeDueDate).slice(0, 30) : undefined)
                : prevPi.chequeDueDate;
            nextPi.chequeName =
              incPi.chequeName !== undefined
                ? (incPi.chequeName ? String(incPi.chequeName).slice(0, 120) : undefined)
                : prevPi.chequeName;
            nextPi.transferDescription =
              incPi.transferDescription !== undefined
                ? (incPi.transferDescription ? String(incPi.transferDescription).slice(0, 300) : undefined)
                : prevPi.transferDescription;
            if (dueChanged) {
              nextPi.chequeReminderSentAt = undefined;
              nextPi.chequeReminderSentForDate = undefined;
            }
          }
          nextPi.updatedAt = typeof incPi.updatedAt === 'string' ? incPi.updatedAt.slice(0, 60) : prevPi.updatedAt;
          return nextPi;
        });
      } else {
        finalPurchases = currentPurchasesList;
      }

      // 5. Inbound Receipts (warehouse & purchase creators only — never cashiers)
      let finalInbound: any[];
      if (callerIsWarehouse) {
        const ALLOWED_INBOUND_STATUSES = new Set([
          'pending_verification',
          'confirmed',
          'has_discrepancy',
          'rejected',
        ]);
        const incomingInboundById = new Map<string, any>();
        if (Array.isArray(incomingData.inboundReceipts)) {
          incomingData.inboundReceipts.forEach((r: any) => {
            if (r?.id) incomingInboundById.set(r.id, r);
          });
        }
        finalInbound = currentInboundList.map((prevR: any) => {
          if (!prevR || typeof prevR !== 'object') return prevR;
          const incR = prevR.id ? incomingInboundById.get(prevR.id) : null;
          if (!incR) return prevR;
          const prevItemsById = new Map<string, any>();
          if (Array.isArray(prevR.items)) {
            prevR.items.forEach((it: any) => {
              if (it?.id) prevItemsById.set(it.id, it);
            });
          }
          const nextItems = Array.isArray(incR.items)
            ? incR.items.map((it: any) => {
                if (!it || typeof it !== 'object') return it;
                const prevIt = it.id ? prevItemsById.get(it.id) : null;
                const serverBuy =
                  prevIt && Number(prevIt.buyPrice) > 0
                    ? Number(prevIt.buyPrice)
                    : lookupServerBuyPrice(it.productId, it.variantId);
                const prevExpected = Number(prevIt?.expectedQuantity ?? it.expectedQuantity);
                const safeExpected = Number.isFinite(prevExpected) ? Math.max(0, prevExpected) : 0;
                const rawReceived =
                  it.receivedQuantity !== undefined
                    ? Number(it.receivedQuantity)
                    : Number(prevIt?.receivedQuantity);
                const safeReceived = Number.isFinite(rawReceived)
                  ? Math.max(0, rawReceived)
                  : Math.max(0, Number(prevIt?.receivedQuantity) || 0);
                const rawDiscrepancy =
                  it.discrepancy !== undefined
                    ? Number(it.discrepancy)
                    : safeReceived - safeExpected;
                const safeDiscrepancy = Number.isFinite(rawDiscrepancy)
                  ? rawDiscrepancy
                  : safeReceived - safeExpected;
                return {
                  ...(prevIt || {}),
                  receivedQuantity: safeReceived,
                  discrepancy: safeDiscrepancy,
                  discrepancyReason:
                    typeof it.discrepancyReason === 'string'
                      ? it.discrepancyReason.slice(0, 500)
                      : prevIt?.discrepancyReason,
                  buyPrice: serverBuy,
                };
              })
            : prevR.items;
          const computedTotalReceived = Array.isArray(nextItems)
            ? nextItems.reduce((sum: number, item: any) => sum + (Math.max(0, Number(item?.receivedQuantity) || 0)), 0)
            : Number(prevR.totalReceivedQuantity) || 0;
          const computedTotalDiscrepancy = Array.isArray(nextItems)
            ? nextItems.reduce((sum: number, item: any) => sum + (Number(item?.discrepancy) || 0), 0)
            : Number(prevR.totalDiscrepancy) || 0;
          const nextStatus =
            typeof incR.status === 'string' && ALLOWED_INBOUND_STATUSES.has(incR.status)
              ? incR.status
              : prevR.status;
          return {
            ...prevR,
            items: nextItems,
            totalReceivedQuantity: computedTotalReceived,
            totalDiscrepancy: computedTotalDiscrepancy,
            status: nextStatus,
            warehouseNotes:
              typeof incR.warehouseNotes === 'string'
                ? incR.warehouseNotes.slice(0, 1500)
                : prevR.warehouseNotes,
            verifiedBy:
              typeof incR.verifiedBy === 'string'
                ? incR.verifiedBy.slice(0, 120)
                : prevR.verifiedBy,
            verifiedDate:
              typeof incR.verifiedDate === 'string'
                ? incR.verifiedDate.slice(0, 60)
                : prevR.verifiedDate,
            updatedAt: typeof incR.updatedAt === 'string' ? incR.updatedAt.slice(0, 60) : nowIso,
          };
        });
        // Auto-sync linked purchase invoice status when warehouse verifies an inbound receipt
        const updatedStatusByPurchaseId = new Map<string, string>();
        finalInbound.forEach((r: any) => {
          if (r?.purchaseInvoiceId && (r.status === 'confirmed' || r.status === 'has_discrepancy')) {
            updatedStatusByPurchaseId.set(r.purchaseInvoiceId, r.status === 'has_discrepancy' ? 'has_discrepancy' : 'completed');
          }
        });
        if (updatedStatusByPurchaseId.size > 0) {
          finalPurchases = finalPurchases.map((pi: any) => {
            if (!pi?.id) return pi;
            const syncedStatus = updatedStatusByPurchaseId.get(pi.id);
            if (!syncedStatus || pi.status === syncedStatus) return pi;
            return { ...pi, status: syncedStatus, updatedAt: nowIso };
          });
        }
      } else if (canWriteInboundReceipts) {
        const resolvedInbound = resolveCollection(currentInboundList, incomingData.inboundReceipts, inboundDelSet);
        const resolvedIds = new Set(resolvedInbound.map((r: any) => r?.id).filter(Boolean));
        const preservedServerTelegramReceipts = Array.isArray(incomingData.inboundReceipts)
          ? currentInboundList.filter(
              (r: any) =>
                r &&
                r.id &&
                !resolvedIds.has(r.id) &&
                !inboundDelSet.has(r.id) &&
                (r.source === 'telegram_photo' || r.source === 'telegram_voice')
            )
          : [];
        const combinedInbound =
          preservedServerTelegramReceipts.length > 0
            ? [...preservedServerTelegramReceipts, ...resolvedInbound]
            : resolvedInbound;
        finalInbound = callerCanViewBuyPrices
          ? combinedInbound
          : combinedInbound.map((r: any) => {
              if (!r || !Array.isArray(r.items)) return r;
              const prevR = r.id ? currentInboundById.get(r.id) : null;
              const prevItemsById = new Map<string, any>();
              if (prevR && Array.isArray(prevR.items)) {
                prevR.items.forEach((it: any) => {
                  if (it?.id) prevItemsById.set(it.id, it);
                });
              }
              return {
                ...r,
                items: r.items.map((it: any) => {
                  if (!it || typeof it !== 'object') return it;
                  const prevIt = it.id ? prevItemsById.get(it.id) : null;
                  const serverBuy =
                    prevIt && Number(prevIt.buyPrice) > 0
                      ? Number(prevIt.buyPrice)
                      : lookupServerBuyPrice(it.productId, it.variantId);
                  return { ...it, buyPrice: serverBuy };
                }),
              };
            });
      } else {
        finalInbound = currentInboundList;
      }

      const finalTransfers = canManageInv
        ? resolveCollection(currentDb.directTransfers, incomingData.directTransfers, transferDelSet)
        : callerIsWarehouse && Array.isArray(incomingData.directTransfers)
        ? (() => {
            const prevMap = new Map<string, any>();
            for (const t of Array.isArray(currentDb.directTransfers) ? currentDb.directTransfers : []) {
              if (t && t.id) prevMap.set(t.id, t);
            }
            return mergeCollectionById(currentDb.directTransfers, incomingData.directTransfers, transferDelSet).map((t: any) => {
              const prev = t?.id ? prevMap.get(t.id) : null;
              if (!prev) return t;
              return {
                ...t,
                id: prev.id,
                transferNumber: prev.transferNumber ?? t.transferNumber,
                createdAt: prev.createdAt ?? t.createdAt,
                createdBy: prev.createdBy ?? t.createdBy,
              };
            });
          })()
        : (Array.isArray(currentDb.directTransfers) ? currentDb.directTransfers : []);
      const finalVehicles = canWriteVehicles
        ? resolveCollection(currentDb.savedVehicles, incomingData.savedVehicles, vehicleDelSet)
        : (Array.isArray(currentDb.savedVehicles) ? currentDb.savedVehicles : []);
      const finalTransactions = (callerIsAdmin || canManageCust || canSettleInv)
        ? preserveReminderMarkers(
            currentDb.customerTransactions,
            resolveCollection(currentDb.customerTransactions, incomingData.customerTransactions, transactionDelSet)
          )
        : (Array.isArray(currentDb.customerTransactions) ? currentDb.customerTransactions : []);

      // 6. Stock Movements (Kardex) — preserve newest-first ordering and merge concurrently on stale revision
      const currentMovementsList = Array.isArray(currentDb.movements) ? currentDb.movements : [];
      let finalMovements: any[];
      if (canWriteMovements && Array.isArray(incomingData.movements)) {
        if (isStaleRevision) {
          const movMap = new Map<string, any>();
          for (const m of incomingData.movements) {
            if (m && m.id && !movMap.has(m.id)) movMap.set(m.id, m);
          }
          for (const m of currentMovementsList) {
            if (m && m.id && !movMap.has(m.id)) movMap.set(m.id, m);
          }
          finalMovements = Array.from(movMap.values());
        } else {
          finalMovements = incomingData.movements;
        }
      } else {
        finalMovements = currentMovementsList;
      }

      // Protect users array: only admin / canManageUsers may alter users; always preserve & scrypt-hash passwords
      const existingUsersById = new Map<string, any>();
      (Array.isArray(currentDb.users) ? currentDb.users : []).forEach((u: any) => {
        if (u?.id) existingUsersById.set(u.id, u);
      });

      let finalUsers: any[];
      if (!callerCanManageUsers || !Array.isArray(incomingData.users)) {
        finalUsers = Array.isArray(currentDb.users) ? currentDb.users : [];
      } else {
        // Guard: verify caller didn't add tombstone for protected user, self, or last admin
        for (const delUid of userDelSet) {
          const prevTarget = existingUsersById.get(delUid);
          if (delUid === authUser?.userId) {
            const err: any = new Error('امکان حذف حساب کاربری جاری خودتان وجود ندارد.');
            err.statusCode = 403;
            throw err;
          }
          if (!callerIsAdmin && prevTarget && isAdminUser(prevTarget)) {
            const err: any = new Error('شما مجوز حذف حساب‌های مدیر سیستم را ندارید.');
            err.statusCode = 403;
            throw err;
          }
        }

        const candidateUsers = isStaleRevision
          ? mergeCollectionById(currentDb.users, incomingData.users, userDelSet)
          : incomingData.users.filter((u: any) => !userDelSet.has(u?.id));

        // Enforce privilege escalation, uniqueness, username format & self-lockout protections
        const seenUsernames = new Set<string>();
        const WEAK_PASSWORDS = WEAK_PASSWORDS_SET;

        for (const u of candidateUsers) {
          const prev = u?.id ? existingUsersById.get(u.id) : null;
          const nextUsername = String(u?.username || '').trim().toLowerCase();
          if (!nextUsername || nextUsername.length < 3 || !/^[a-z0-9._-]+$/i.test(nextUsername)) {
            const err: any = new Error('نام کاربری باید حداقل ۳ کاراکتر لاتین (حروف، اعداد، نقطه، خط تیره یا زیرخط) باشد.');
            err.statusCode = 400;
            throw err;
          }
          if (seenUsernames.has(nextUsername)) {
            const err: any = new Error(`نام کاربری «${nextUsername}» تکراری است. هر کاربر باید نام کاربری یکتا داشته باشد.`);
            err.statusCode = 400;
            throw err;
          }
          seenUsernames.add(nextUsername);

          const nextNormPerms = normalizeUserPermissionsServer(String(u?.role || 'cashier'), u?.permissions);
          const nextIsPrivileged = u?.role === 'admin' || nextNormPerms.canAccessAdmin === true;

          if (!callerIsAdmin) {
            // Non-admin manager cannot create/promote admin or grant canAccessAdmin
            if (!prev && nextIsPrivileged) {
              const err: any = new Error('فقط مدیر کل سیستم مجاز به تعریف کاربر مدیر یا اعطای دسترسی پنل مدیریت است.');
              err.statusCode = 403;
              throw err;
            }
            if (prev && isAdminUser(prev)) {
              const incomingPass = typeof u.password === 'string' && u.password.trim() ? u.password.trim() : '';
              const incomingPin = typeof u.pin === 'string' && u.pin.trim() ? u.pin.trim() : '';
              const prevPermsJson = JSON.stringify(normalizeUserPermissionsServer(prev.role, prev.permissions));
              const nextPermsJson = JSON.stringify(nextNormPerms);
              if (
                incomingPass ||
                incomingPin ||
                u.role !== prev.role ||
                Boolean(u.isActive !== false) !== Boolean(prev.isActive !== false) ||
                nextUsername !== String(prev.username || '').trim().toLowerCase() ||
                String(u.fullName || '').trim() !== String(prev.fullName || '').trim() ||
                String(u.roleTitle || '').trim() !== String(prev.roleTitle || '').trim() ||
                String(u.phone || '').trim() !== String(prev.phone || '').trim() ||
                String(u.avatarColor || '').trim() !== String(prev.avatarColor || '').trim() ||
                prevPermsJson !== nextPermsJson
              ) {
                const err: any = new Error('شما مجوز تغییر اطلاعات یا رمز حساب‌های مدیر سیستم را ندارید.');
                err.statusCode = 403;
                throw err;
              }
            }
            if (prev && !isAdminUser(prev) && nextIsPrivileged) {
              const err: any = new Error('شما مجوز ارتقای کاربر به مدیر کل یا اعطای دسترسی پنل مدیریت را ندارید.');
              err.statusCode = 403;
              throw err;
            }
          }

          if (prev && prev.id === authUser?.userId) {
            if (u.isActive === false) {
              const err: any = new Error('امکان غیرفعال‌سازی حساب کاربری فعال خودتان وجود ندارد.');
              err.statusCode = 400;
              throw err;
            }
            if (callerIsAdmin && (!nextNormPerms.canAccessAdmin || (prev.role === 'admin' && u.role !== 'admin'))) {
              const err: any = new Error('امکان سلب دسترسی مدیر کل از حساب کاربری فعلی خودتان وجود ندارد.');
              err.statusCode = 400;
              throw err;
            }
            if (!callerIsAdmin && !nextNormPerms.canManageUsers) {
              const err: any = new Error('امکان سلب دسترسی مدیریت کاربران از حساب کاربری فعلی خودتان وجود ندارد.');
              err.statusCode = 400;
              throw err;
            }
          }
        }

        // Preserve any admin users omitted accidentally by a non-admin manager
        if (!callerIsAdmin) {
          for (const [id, prev] of existingUsersById.entries()) {
            if (isAdminUser(prev) && !candidateUsers.some((cu: any) => cu?.id === id)) {
              candidateUsers.push(prev);
            }
          }
        }

        finalUsers = candidateUsers.map((u: any) => {
          const prev = existingUsersById.get(u.id);
          const incomingPass = typeof u.password === 'string' && u.password.trim() ? u.password.trim() : '';
          const incomingPin = typeof u.pin === 'string' && u.pin.trim() ? u.pin.trim() : '';
          const chosenNewPass = incomingPass || incomingPin;
          if (chosenNewPass) {
            const normalizedNewPass = normalizePersianDigitsServer(chosenNewPass).toLowerCase();
            if (chosenNewPass.length < 6) {
              const err: any = new Error('رمز عبور کاربر باید حداقل ۶ کاراکتر باشد.');
              err.statusCode = 400;
              throw err;
            }
            if (WEAK_PASSWORDS.has(normalizedNewPass)) {
              const err: any = new Error('استفاده از رمزهای ساده و پیش‌فرض مجاز نیست. لطفاً رمز قویتری انتخاب کنید.');
              err.statusCode = 400;
              throw err;
            }
          }
          const cleanUsername = String(u.username || prev?.username || '').trim().toLowerCase();
          const cleanFullName = String(u.fullName || u.name || prev?.fullName || cleanUsername).trim();
          if (chosenNewPass && cleanUsername) {
            for (const key of Array.from(loginAttemptsMap.keys())) {
              if (key.endsWith(`:${cleanUsername}`)) {
                loginAttemptsMap.delete(key);
              }
            }
          }
          if (!chosenNewPass && !prev?.password && !prev?.pin) {
            const err: any = new Error('برای ایجاد کاربر جدید، تعیین رمز عبور الزامی است.');
            err.statusCode = 400;
            throw err;
          }
          const nextPassword = incomingPass
            ? hashSecret(incomingPass)
            : incomingPin
            ? hashSecret(incomingPin)
            : prev?.password
            ? (isHashedSecret(prev.password) ? prev.password : hashSecret(prev.password))
            : (isHashedSecret(prev.pin) ? prev.pin : hashSecret(prev.pin));
          const nextPin = incomingPin
            ? hashSecret(incomingPin)
            : incomingPass
            ? nextPassword
            : prev?.pin
            ? (isHashedSecret(prev.pin) ? prev.pin : hashSecret(prev.pin))
            : nextPassword;
          const { hasPassword: _hp, ...cleanUser } = u;
          const normalizedPerms = normalizeUserPermissionsServer(String(cleanUser.role || 'cashier'), cleanUser.permissions);
          return {
            ...cleanUser,
            username: cleanUsername,
            fullName: cleanFullName,
            name: cleanFullName,
            permissions: normalizedPerms,
            password: nextPassword,
            pin: nextPin,
          };
        });

        const activeAdminCount = finalUsers.filter((u: any) => u?.role === 'admin' && u?.isActive !== false).length;
        if (activeAdminCount < 1) {
          const err: any = new Error('حداقل یک حساب مدیر کل فعال باید در سامانه باقی بماند.');
          err.statusCode = 400;
          throw err;
        }
      }

      const rawCategories = canManageInv && Array.isArray(incomingData.categories)
        ? incomingData.categories
        : (currentDb.categories || []);
      const seenCatKeys = new Set<string>();
      const finalCategories: string[] = [];
      for (const rawCat of rawCategories) {
        const clean = normalizeServerCategory(rawCat);
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (key !== 'عمومی' && categoryDelSet.has(key)) continue;
        if (seenCatKeys.has(key)) continue;
        seenCatKeys.add(key);
        finalCategories.push(key === 'عمومی' ? 'عمومی' : clean);
      }
      if (!seenCatKeys.has('عمومی')) {
        finalCategories.unshift('عمومی');
      }

      // Merge & reconcile exitSlipLogs and invoice.exitSlip on the server so every official physical-goods invoice
      // is guaranteed to have a sequential EXT-xxxx exit slip even across concurrent writes or network delays
      const rawExitLogs = callerIsAdmin || canFullWriteSalesInvoices
        ? { ...(currentDb.exitSlipLogs || {}), ...(incomingData.exitSlipLogs || {}) }
        : { ...(currentDb.exitSlipLogs || {}) };
      const reconciledExit = reconcileServerExitSlips(
        finalInvoices,
        finalProducts,
        rawExitLogs,
        invoiceDelSet
      );

      // Append-only ID-based union merge for activityLogs: concurrent devices never wipe peer logs & POST /api/db cannot erase audit history
      const finalActivityLogs = Array.isArray(incomingData.activityLogs)
        ? mergeActivityLogs(currentDb.activityLogs, incomingData.activityLogs)
        : mergeActivityLogs(currentDb.activityLogs, []);

      const updatedDb: any = {
        ...currentDb,
        invoices: reconciledExit.invoices,
        products: finalProducts,
        customers: finalCustomers,
        purchaseInvoices: finalPurchases,
        inboundReceipts: finalInbound,
        movements: finalMovements,
        directTransfers: finalTransfers,
        savedVehicles: finalVehicles,
        customerTransactions: finalTransactions,
        users: finalUsers,
        categories: finalCategories,
        activityLogs: finalActivityLogs,
        exitSlipLogs: reconciledExit.exitSlipLogs,
        deletedInvoiceIds: combinedTombstones.invoices,
        tombstones: combinedTombstones,
        ...(mergedSettings ? { settings: mergedSettings } : {}),
        revision: currentRev + 1,
        updatedAt: nowIso,
      };
      delete updatedDb.reviveCategories;
      delete updatedDb.baseRevision;

      // Dual-write: writeDatabaseAsync calculates checksum and writes formatted JSON without blocking the event loop
      const successLocal = await writeDatabaseAsync(updatedDb, true, false);

      // Write to PostgreSQL mana_db
      let pgSaved = false;
      if (getPostgresStatus().connected) {
        try {
          pgSaved = await saveStateToPostgres(updatedDb);
        } catch (err: any) {
          console.warn('[Postgres Save In Queue Warning]:', err.message);
        }
      }

      if (!successLocal && !pgSaved) {
        throw new Error('خطا در ذخیره‌سازی داده‌ها در سرور (هارد دیسک و دیتابیس در دسترس نیستند)');
      }

      const hadPreservedTelegramInbound =
        Array.isArray(incomingData?.inboundReceipts) &&
        finalInbound.some((r: any) => r?.id && !incomingData.inboundReceipts.some((ir: any) => ir?.id === r.id));

      return {
        success: true,
        revision: updatedDb.revision,
        checksum: updatedDb.checksum,
        updatedAt: updatedDb.updatedAt,
        mergedConcurrentWrite: isStaleRevision || hadPreservedTelegramInbound,
        storage: {
          local: successLocal,
          postgresql: pgSaved,
          database: 'mana_db',
        },
        message: 'داده‌ها با موفقیت در پایگاه‌داده ذخیره شدند.',
      };
    });

    res.json(result);
    scheduleServerChequeReminderCheck();
  } catch (error: any) {
    const status = typeof error?.statusCode === 'number' ? error.statusCode : 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// DEDICATED ACTIVITY LOGS AUDIT ENDPOINTS
// -------------------------------------------------------------
app.get('/api/activity-logs', async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }
    const { data: dbData } = await getLatestConvergedDatabase();
    const liveUser = (dbData?.users || []).find((u: any) => u.id === authUser.userId);
    const canViewLogs =
      liveUser &&
      liveUser.isActive !== false &&
      (isAdminUser(liveUser) || Boolean(liveUser.permissions?.canManageUsers));
    if (!canViewLogs) {
      return res.status(403).json({
        success: false,
        message: 'فقط مدیر سیستم یا مسئول مدیریت کاربران مجاز به مشاهده لاگ‌های ممیزی است.',
      });
    }

    const logs = mergeActivityLogs(dbData?.activityLogs, []);
    res.json({
      success: true,
      logs,
      total: logs.length,
      serverTime: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/activity-logs', activityLogWriteLimiter, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }
    const body = req.body || {};
    const category = String(body.category || '').trim();
    const actionType = String(body.actionType || '').trim();
    const actionTitle = String(body.actionTitle || '').trim();
    const details = String(body.details || '').trim();

    if (!category || !actionType || !actionTitle) {
      return res.status(400).json({ success: false, message: 'اطلاعات رویداد ناقص است.' });
    }

    const savedLog = await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const liveUser = (currentDb?.users || []).find((u: any) => u.id === authUser.userId);
      if (!liveUser || liveUser.isActive === false) {
        throw new Error('حساب کاربری معتبر نیست.');
      }

      const dt = getTehranJalaliDateTime();
      const serverSeverity = inferActivitySeverityServer(actionType, category);

      const entry: any = {
        id: `log-${dt.createdAtMs}-${crypto.randomBytes(4).toString('hex')}`,
        // Always derive actor identity, timestamp, and severity authoritatively on the server
        userId: liveUser.id,
        userName: liveUser.fullName || liveUser.username,
        userRole: liveUser.role,
        userRoleTitle: liveUser.roleTitle,
        category: category.slice(0, 40),
        actionType: actionType.slice(0, 80),
        actionTitle: actionTitle.slice(0, 140),
        details: details.slice(0, 1000),
        timestamp: dt.timestamp,
        dateOnly: dt.dateOnly,
        createdAtMs: dt.createdAtMs,
        severity: serverSeverity,
        source: 'client',
        ipAddress: getRequestClientIp(req),
        deviceInfo:
          typeof body.deviceInfo === 'string' && body.deviceInfo.trim()
            ? body.deviceInfo.trim().slice(0, 120)
            : parseUserAgentSummary(req),
        ...(typeof body.entityType === 'string' && body.entityType.trim() ? { entityType: body.entityType.trim().slice(0, 40) } : {}),
        ...(typeof body.entityId === 'string' && body.entityId.trim() ? { entityId: body.entityId.trim().slice(0, 80) } : {}),
        ...(typeof body.entityLabel === 'string' && body.entityLabel.trim() ? { entityLabel: body.entityLabel.trim().slice(0, 120) } : {}),
        ...(normalizeLogMetadata(body.metadata) ? { metadata: normalizeLogMetadata(body.metadata) } : {}),
      };

      const updatedDb = { ...currentDb };
      updatedDb.activityLogs = mergeActivityLogs([entry], currentDb.activityLogs);
      updatedDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
      updatedDb.updatedAt = new Date().toISOString();

      await writeDatabaseAsync(updatedDb, true, false);
      if (getPostgresStatus().connected) {
        try {
          await saveStateToPostgres(updatedDb);
        } catch (pgErr: any) {
          console.warn('[Postgres Activity Log Sync Notice]:', pgErr?.message);
        }
      }
      return entry;
    });

    res.json({ success: true, log: savedLog });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.delete('/api/activity-logs', requireAdmin, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser!;
    const result = await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const prevCount = Array.isArray(currentDb.activityLogs) ? currentDb.activityLogs.length : 0;
      const liveUser = (currentDb?.users || []).find((u: any) => u.id === authUser.userId);
      const updatedDb = { ...currentDb, activityLogs: [] as any[] };
      const clearEntry = appendLogToDbObject(updatedDb, req, {
        userId: authUser.userId,
        userName: liveUser?.fullName || authUser.username,
        userRole: liveUser?.role || authUser.role,
        userRoleTitle: liveUser?.roleTitle,
        category: 'system',
        actionType: 'clear_logs',
        actionTitle: 'پاکسازی آرشیو لاگ‌های فعالیت',
        details: `پاکسازی کامل ${toPersianDigitsServer(prevCount)} رکورد لاگ سیستم توسط مدیر «${liveUser?.fullName || authUser.username}»`,
        severity: 'critical',
        metadata: { clearedCount: prevCount },
      });
      updatedDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
      updatedDb.updatedAt = new Date().toISOString();

      await writeDatabaseAsync(updatedDb, true, false);
      if (getPostgresStatus().connected) {
        try {
          await saveStateToPostgres(updatedDb);
        } catch (pgErr: any) {
          console.warn('[Postgres Clear Logs Notice]:', pgErr?.message);
        }
      }
      return { logs: updatedDb.activityLogs, auditEntry: clearEntry };
    });

    res.json({
      success: true,
      logs: result.logs,
      message: 'آرشیو لاگ‌های قبلی با ثبت رکورد ممیزی جدید پاکسازی شد.',
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// -------------------------------------------------------------
// 3.4 INTERNAL USER MESSAGING & LOGIN NOTICE ENDPOINTS
// -------------------------------------------------------------
app.get('/api/messages', async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }
    const { data: dbData } = await getLatestConvergedDatabase();
    const settings = dbData?.settings || {};
    if (settings.enableUserMessaging === false) {
      return res.json({
        success: true,
        enabled: false,
        canSend: false,
        messages: [],
        recipients: [],
        unreadCount: 0,
      });
    }
    const messages = filterUserMessagesForClient(dbData?.userMessages, authUser.userId, settings);
    const recipients = buildSafeMessageRecipients(dbData?.users || [], authUser, settings);
    const canSend = canUserSendMessagesServer(authUser, settings);
    const unreadCount = messages.filter(
      (m: any) => m.senderId !== authUser.userId && (!m.readBy || !m.readBy[authUser.userId])
    ).length;

    return res.json({
      success: true,
      enabled: true,
      canSend,
      messages,
      recipients,
      unreadCount,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/messages', dbWriteLimiter, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }

    const { title, body, recipientType, recipientIds, priority, showOnLogin, replyToMessageId } = req.body || {};
    const cleanBody = String(body || '').trim();
    const cleanTitle = String(title || '').trim();

    if (!cleanBody) {
      return res.status(400).json({ success: false, message: 'متن پیام نمی‌تواند خالی باشد.' });
    }
    if (cleanBody.length > 4000) {
      return res.status(400).json({ success: false, message: 'طول متن پیام نباید بیشتر از ۴۰۰۰ کاراکتر باشد.' });
    }
    if (cleanTitle.length > 160) {
      return res.status(400).json({ success: false, message: 'موضوع پیام نباید بیشتر از ۱۶۰ کاراکتر باشد.' });
    }

    const mode: 'all' | 'specific' = recipientType === 'all' ? 'all' : 'specific';
    const safePriority: 'normal' | 'important' | 'urgent' =
      priority === 'urgent' ? 'urgent' : priority === 'important' ? 'important' : 'normal';
    const shouldShowOnLogin = showOnLogin !== false;

    const result = await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const settings = currentDb?.settings || {};
      if (settings.enableUserMessaging === false) {
        const err: any = new Error('ماژول پیام‌رسان داخلی توسط مدیر غیرفعال شده است.');
        err.statusCode = 403;
        throw err;
      }

      const usersList = Array.isArray(currentDb?.users) ? currentDb.users : [];
      const senderUser = usersList.find((u: any) => u?.id === authUser.userId);
      if (!canUserSendMessagesServer(senderUser || authUser, settings)) {
        const err: any = new Error('ارسال پیام جدید در حال حاضر فقط برای مدیران و سرپرستان مجاز است.');
        err.statusCode = 403;
        throw err;
      }

      const activeUsers = usersList.filter((u: any) => u && u.id && u.isActive !== false);
      let finalRecipientIds: string[] = [];
      let finalRecipientNames: string[] = [];

      if (mode === 'all') {
        const otherActive = activeUsers.filter((u: any) => u.id !== authUser.userId);
        if (otherActive.length === 0) {
          const err: any = new Error('هیچ کاربر فعال دیگری برای دریافت پیام یافت نشد.');
          err.statusCode = 400;
          throw err;
        }
        finalRecipientIds = otherActive.map((u: any) => String(u.id));
        finalRecipientNames = ['همه کاربران سیستم'];
      } else {
        const requestedIds = Array.isArray(recipientIds)
          ? Array.from(new Set(recipientIds.map((id: any) => String(id || '').trim()).filter(Boolean)))
          : [];
        const validTargets = activeUsers.filter(
          (u: any) => u.id !== authUser.userId && requestedIds.includes(String(u.id))
        );
        if (validTargets.length === 0) {
          const err: any = new Error('لطفاً حداقل یک کاربر فعال را به‌عنوان گیرنده پیام انتخاب کنید.');
          err.statusCode = 400;
          throw err;
        }
        finalRecipientIds = validTargets.map((u: any) => String(u.id));
        finalRecipientNames = validTargets.map((u: any) => String(u.fullName || u.name || 'کاربر'));
      }

      const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
      let replyToTitle: string | undefined;
      if (replyToMessageId) {
        const parentMsg = existingMessages.find((m: any) => m?.id === replyToMessageId);
        if (parentMsg) {
          replyToTitle = String(parentMsg.title || parentMsg.body || '').slice(0, 80);
        }
      }

      const now = new Date();
      const dt = getTehranJalaliDateTime(now);
      const newMessage = {
        id: `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        senderId: authUser.userId,
        senderName: String(senderUser?.fullName || senderUser?.name || authUser.username || 'کاربر'),
        senderRoleTitle: getSafeUserRoleTitleServer(senderUser || authUser),
        senderAvatarColor: senderUser?.avatarColor || 'emerald',
        recipientType: mode,
        recipientIds: finalRecipientIds,
        recipientNames: finalRecipientNames,
        title: cleanTitle || (mode === 'all' ? 'اطلاعیه عمومی' : 'پیام جدید'),
        body: cleanBody,
        priority: safePriority,
        showOnLogin: shouldShowOnLogin,
        readBy: {},
        readByJalali: {},
        deletedFor: [],
        ...(replyToMessageId ? { replyToMessageId: String(replyToMessageId), replyToTitle } : {}),
        createdAt: now.toISOString(),
        jalaliDate: dt.dateOnly,
        jalaliTime: dt.time.slice(0, 5),
      };

      const nextMessages = [newMessage, ...existingMessages].slice(0, 500);
      currentDb.userMessages = nextMessages;
      appendLogToDbObject(currentDb, req, {
        userId: authUser.userId,
        userName: newMessage.senderName,
        userRole: senderUser?.role || authUser.role,
        userRoleTitle: newMessage.senderRoleTitle,
        category: 'users',
        actionType: 'send_user_message',
        actionTitle: mode === 'all' ? 'ارسال اطلاعیه همگانی به کاربران' : 'ارسال پیام داخلی به کاربر',
        details: `ارسال پیام «${newMessage.title}» به ${finalRecipientNames.join('، ')}`,
        severity: safePriority === 'urgent' ? 'warning' : 'info',
        entityType: 'user_message',
        entityId: newMessage.id,
        entityLabel: newMessage.title,
      });

      currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
      currentDb.updatedAt = now.toISOString();

      const successLocal = await writeDatabaseAsync(currentDb, true, false);
      let pgSaved = false;
      if (getPostgresStatus().connected) {
        try {
          pgSaved = await saveStateToPostgres(currentDb);
        } catch {}
      }
      if (!successLocal && !pgSaved) {
        throw new Error('خطا در ذخیره‌سازی پیام در سرور.');
      }
      return {
        message: newMessage,
        messages: filterUserMessagesForClient(currentDb.userMessages, authUser.userId, settings),
      };
    });

    return res.json({
      success: true,
      messageData: result.message,
      messages: result.messages,
    });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    return res.status(status).json({ success: false, message: err.message });
  }
});

app.post('/api/messages/read-all', async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }

    const result = await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
      const now = new Date();
      const dt = getTehranJalaliDateTime(now);
      const jalaliStamp = `${dt.dateOnly} - ${dt.time.slice(0, 5)}`;
      let changed = false;

      currentDb.userMessages = existingMessages.map((m: any) => {
        if (!m || m.senderId === authUser.userId) return m;
        const isRecipient =
          m.recipientType === 'all' ||
          (Array.isArray(m.recipientIds) && m.recipientIds.includes(authUser.userId));
        if (!isRecipient) return m;
        if (m.readBy && m.readBy[authUser.userId]) return m;
        changed = true;
        return {
          ...m,
          readBy: { ...(m.readBy || {}), [authUser.userId]: now.toISOString() },
          readByJalali: { ...(m.readByJalali || {}), [authUser.userId]: jalaliStamp },
        };
      });

      if (changed) {
        currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
        currentDb.updatedAt = now.toISOString();
        await writeDatabaseAsync(currentDb, true, false);
        if (getPostgresStatus().connected) {
          saveStateToPostgres(currentDb).catch(() => {});
        }
      }

      return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
    });

    return res.json({ success: true, messages: result });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/messages/:id/read', async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }
    const targetId = String(req.params.id || '').trim();
    if (!targetId) {
      return res.status(400).json({ success: false, message: 'شناسه پیام نامعتبر است.' });
    }

    const result = await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
      const now = new Date();
      const dt = getTehranJalaliDateTime(now);
      const jalaliStamp = `${dt.dateOnly} - ${dt.time.slice(0, 5)}`;
      let found = false;
      let changed = false;

      currentDb.userMessages = existingMessages.map((m: any) => {
        if (!m || m.id !== targetId) return m;
        const isRecipient =
          m.recipientType === 'all' ||
          (Array.isArray(m.recipientIds) && m.recipientIds.includes(authUser.userId));
        if (!isRecipient && m.senderId !== authUser.userId) return m;
        found = true;
        if (m.senderId === authUser.userId || (m.readBy && m.readBy[authUser.userId])) return m;
        changed = true;
        return {
          ...m,
          readBy: { ...(m.readBy || {}), [authUser.userId]: now.toISOString() },
          readByJalali: { ...(m.readByJalali || {}), [authUser.userId]: jalaliStamp },
        };
      });

      if (!found) {
        const err: any = new Error('پیام مورد نظر یافت نشد.');
        err.statusCode = 404;
        throw err;
      }

      if (changed) {
        currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
        currentDb.updatedAt = now.toISOString();
        await writeDatabaseAsync(currentDb, true, false);
        if (getPostgresStatus().connected) {
          saveStateToPostgres(currentDb).catch(() => {});
        }
      }

      return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
    });

    return res.json({ success: true, messages: result });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    return res.status(status).json({ success: false, message: err.message });
  }
});

app.delete('/api/messages/:id', async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }
    const targetId = String(req.params.id || '').trim();
    const deleteAllScope = req.query?.scope === 'all';

    const result = await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
      const targetMsg = existingMessages.find((m: any) => m?.id === targetId);
      if (!targetMsg) {
        const err: any = new Error('پیام مورد نظر یافت نشد.');
        err.statusCode = 404;
        throw err;
      }

      const isOwnerOrAdmin = isAdminUser(authUser) || targetMsg.senderId === authUser.userId;
      const isRecipient =
        targetMsg.recipientType === 'all' ||
        (Array.isArray(targetMsg.recipientIds) && targetMsg.recipientIds.includes(authUser.userId));

      if (!isOwnerOrAdmin && !isRecipient) {
        const err: any = new Error('شما مجاز به حذف این پیام نیستید.');
        err.statusCode = 403;
        throw err;
      }

      if (deleteAllScope && isOwnerOrAdmin) {
        currentDb.userMessages = existingMessages.filter((m: any) => m?.id !== targetId);
      } else {
        currentDb.userMessages = existingMessages.map((m: any) => {
          if (!m || m.id !== targetId) return m;
          const prevDel = Array.isArray(m.deletedFor) ? m.deletedFor : [];
          if (prevDel.includes(authUser.userId)) return m;
          return { ...m, deletedFor: [...prevDel, authUser.userId] };
        });
      }

      currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
      currentDb.updatedAt = new Date().toISOString();
      await writeDatabaseAsync(currentDb, true, false);
      if (getPostgresStatus().connected) {
        saveStateToPostgres(currentDb).catch(() => {});
      }

      return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
    });

    return res.json({ success: true, messages: result });
  } catch (err: any) {
    const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
    return res.status(status).json({ success: false, message: err.message });
  }
});

// 3.5 Dedicated atomic endpoint for item deletion across all devices
app.post('/api/db/delete-item', dbWriteLimiter, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser;
    if (isReadOnlyRoleUser(authUser) || authUser?.role === 'warehouse') {
      const isWarehouse = authUser?.role === 'warehouse';
      return res.status(403).json({
        success: false,
        code: isWarehouse ? 'FORBIDDEN_DELETE_WAREHOUSE' : 'READ_ONLY_ACCOUNTANT',
        message: isWarehouse
          ? 'کاربر انباردار مجاز به حذف آیتم‌ها نیست.'
          : 'کاربر حسابدار فقط مجاز به مشاهده اطلاعات است و امکان حذف آیتم‌ها را ندارد.',
      });
    }
    const { type, id } = req.body;
    if (!type || !id || typeof id !== 'string') {
      return res.status(400).json({ success: false, message: 'نوع موجودیت و شناسه برای حذف الزامی است.' });
    }
    const callerIsAdmin = isAdminUser(authUser);
    const callerCanManageUsers = callerIsAdmin || Boolean(authUser?.permissions?.canManageUsers);
    const callerCanDeleteInvoice = callerIsAdmin || Boolean(authUser?.permissions?.canDeleteInvoice);
    const callerCanManageInventory = callerIsAdmin || Boolean(authUser?.permissions?.canManageInventory);
    const callerCanManageCustomers = callerIsAdmin || Boolean(authUser?.permissions?.canManageCustomers);
    const callerCanSettle = callerIsAdmin || Boolean(authUser?.permissions?.canSettleInvoices);
    const callerCanCreatePurchase = callerIsAdmin || Boolean(authUser?.permissions?.canCreatePurchaseInvoice);

    if (type === 'user' && !callerCanManageUsers) {
      return res.status(403).json({ success: false, message: 'شما مجوز حذف کاربران را ندارید.' });
    }
    if (type === 'invoice' && !callerCanDeleteInvoice) {
      return res.status(403).json({ success: false, message: 'شما مجوز حذف فاکتور را ندارید.' });
    }
    if ((type === 'product' || type === 'inboundReceipt' || type === 'directTransfer' || type === 'category') && !callerCanManageInventory) {
      return res.status(403).json({ success: false, message: 'شما مجوز حذف اقلام انبار یا دسته‌بندی را ندارید.' });
    }
    if (type === 'purchaseInvoice' && !callerCanDeleteInvoice && !callerCanCreatePurchase) {
      return res.status(403).json({ success: false, message: 'شما مجوز حذف فاکتور خرید را ندارید.' });
    }
    if (type === 'customer' && !callerCanManageCustomers) {
      return res.status(403).json({ success: false, message: 'شما مجوز حذف مشتریان را ندارید.' });
    }
    if (type === 'customerTransaction' && !callerCanManageCustomers && !callerCanSettle) {
      return res.status(403).json({ success: false, message: 'شما مجوز حذف اسناد مالی مشتری را ندارید.' });
    }
    if (type === 'savedVehicle' && !callerCanManageInventory && !authUser?.permissions?.canCreateInvoice) {
      return res.status(403).json({ success: false, message: 'شما مجوز حذف خودروی ثبت‌شده را ندارید.' });
    }

    const allowedTypes = new Set([
      'customerTransaction', 'invoice', 'product', 'customer',
      'purchaseInvoice', 'inboundReceipt', 'directTransfer',
      'savedVehicle', 'user', 'category'
    ]);
    if (!allowedTypes.has(type)) {
      return res.status(400).json({ success: false, message: 'نوع موجودیت نامعتبر است.' });
    }

    const cleanId = id.trim();
    const result = await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      if (type === 'user') {
        if (cleanId === authUser?.userId) {
          const err: any = new Error('امکان حذف حساب کاربری فعال خودتان وجود ندارد.');
          err.statusCode = 400;
          throw err;
        }
        const currentUsers = Array.isArray(currentDb.users) ? currentDb.users : [];
        const targetUser = currentUsers.find((u: any) => u?.id === cleanId);
        if (targetUser && !callerIsAdmin && isAdminUser(targetUser)) {
          const err: any = new Error('فقط مدیر کل مجاز به حذف حساب‌های مدیر است.');
          err.statusCode = 403;
          throw err;
        }
        if (targetUser && targetUser.role === 'admin' && targetUser.isActive !== false) {
          const remainingActiveAdmins = currentUsers.filter(
            (u: any) => u?.id !== cleanId && u?.role === 'admin' && u?.isActive !== false
          );
          if (remainingActiveAdmins.length < 1) {
            const err: any = new Error('حداقل یک کاربر مدیر کل فعال باید در سامانه باقی بماند.');
            err.statusCode = 400;
            throw err;
          }
        }
      }
      const currentRev = typeof currentDb.revision === 'number' ? currentDb.revision : 1;
      const nowIso = new Date().toISOString();

      const tombstones = {
        invoices: [...(currentDb.tombstones?.invoices || currentDb.deletedInvoiceIds || [])],
        products: [...(currentDb.tombstones?.products || [])],
        customers: [...(currentDb.tombstones?.customers || [])],
        purchaseInvoices: [...(currentDb.tombstones?.purchaseInvoices || [])],
        inboundReceipts: [...(currentDb.tombstones?.inboundReceipts || [])],
        directTransfers: [...(currentDb.tombstones?.directTransfers || [])],
        savedVehicles: [...(currentDb.tombstones?.savedVehicles || [])],
        customerTransactions: [...(currentDb.tombstones?.customerTransactions || [])],
        users: [...(currentDb.tombstones?.users || [])],
        categories: [...(currentDb.tombstones?.categories || [])],
      };

      const updatedDb = { ...currentDb };

      switch (type) {
        case 'customerTransaction':
          if (!tombstones.customerTransactions.includes(cleanId)) tombstones.customerTransactions.push(cleanId);
          updatedDb.customerTransactions = (currentDb.customerTransactions || []).filter((t: any) => t.id !== cleanId);
          break;
        case 'invoice':
          if (!tombstones.invoices.includes(cleanId)) tombstones.invoices.push(cleanId);
          updatedDb.invoices = (currentDb.invoices || []).filter((i: any) => i.id !== cleanId);
          if (updatedDb.exitSlipLogs && updatedDb.exitSlipLogs[cleanId]) {
            const logs = { ...updatedDb.exitSlipLogs };
            delete logs[cleanId];
            updatedDb.exitSlipLogs = logs;
          }
          break;
        case 'product':
          if (!tombstones.products.includes(cleanId)) tombstones.products.push(cleanId);
          updatedDb.products = (currentDb.products || []).filter((p: any) => p.id !== cleanId);
          break;
        case 'customer':
          if (!tombstones.customers.includes(cleanId)) tombstones.customers.push(cleanId);
          updatedDb.customers = (currentDb.customers || []).filter((c: any) => c.id !== cleanId);
          break;
        case 'purchaseInvoice':
          if (!tombstones.purchaseInvoices.includes(cleanId)) tombstones.purchaseInvoices.push(cleanId);
          updatedDb.purchaseInvoices = (currentDb.purchaseInvoices || []).filter((p: any) => p.id !== cleanId);
          break;
        case 'inboundReceipt':
          if (!tombstones.inboundReceipts.includes(cleanId)) tombstones.inboundReceipts.push(cleanId);
          updatedDb.inboundReceipts = (currentDb.inboundReceipts || []).filter((r: any) => r.id !== cleanId);
          break;
        case 'directTransfer':
          if (!tombstones.directTransfers.includes(cleanId)) tombstones.directTransfers.push(cleanId);
          updatedDb.directTransfers = (currentDb.directTransfers || []).filter((t: any) => t.id !== cleanId);
          break;
        case 'savedVehicle':
          if (!tombstones.savedVehicles.includes(cleanId)) tombstones.savedVehicles.push(cleanId);
          updatedDb.savedVehicles = (currentDb.savedVehicles || []).filter((v: any) => v.id !== cleanId);
          break;
        case 'user':
          if (!tombstones.users.includes(cleanId)) tombstones.users.push(cleanId);
          updatedDb.users = (currentDb.users || []).filter((u: any) => u.id !== cleanId);
          break;
        case 'category': {
          const cleanCat = cleanId
            .replace(/[\u200B\uFEFF]/g, '')
            .replace(/[يیى]/g, 'ی')
            .replace(/[كک]/g, 'ک')
            .replace(/\s+/g, ' ')
            .trim();
          const cleanCatKey = cleanCat.toLowerCase();
          if (cleanCatKey && cleanCatKey !== 'عمومی') {
            if (!tombstones.categories.some((c: string) => c.trim().toLowerCase() === cleanCatKey)) {
              tombstones.categories.push(cleanCat);
            }
            updatedDb.categories = (currentDb.categories || []).filter(
              (c: string) =>
                String(c || '')
                  .replace(/[\u200B\uFEFF]/g, '')
                  .replace(/[يیى]/g, 'ی')
                  .replace(/[كک]/g, 'ک')
                  .replace(/\s+/g, ' ')
                  .trim()
                  .toLowerCase() !== cleanCatKey
            );
          }
          break;
        }
      }

      updatedDb.tombstones = tombstones;
      updatedDb.deletedInvoiceIds = tombstones.invoices;
      updatedDb.revision = currentRev + 1;
      updatedDb.updatedAt = nowIso;

      const successLocal = await writeDatabaseAsync(updatedDb, true, false);
      let pgSaved = false;
      if (getPostgresStatus().connected) {
        try {
          pgSaved = await saveStateToPostgres(updatedDb);
        } catch (err: any) {
          console.warn('[Postgres Delete Item Warning]:', err.message);
        }
      }

      return {
        success: true,
        revision: updatedDb.revision,
        checksum: updatedDb.checksum,
        type,
        deletedId: cleanId,
        storage: { local: successLocal, postgresql: pgSaved },
        message: `مورد مورد نظر با شناسه ${cleanId} با موفقیت در پایگاه‌داده سراسری حذف شد.`,
      };
    });

    res.json(result);
  } catch (error: any) {
    const status = typeof error?.statusCode === 'number' ? error.statusCode : 500;
    res.status(status).json({ success: false, message: error.message });
  }
});

// 4. Security & Backup Engine Status check
app.get('/api/security/status', requireAdmin, (req, res) => {
  const backups = getBackupsList();
  res.json({
    success: true,
    security: {
      helmet: true,
      hidePoweredBy: true,
      serverAuthentication: 'HMAC-SHA256 Session + HttpOnly Cookie',
      passwordHashing: 'scrypt (per-user salt + timingSafeEqual)',
      corsPolicy: ALLOWED_ORIGINS.length > 0 ? 'Explicit Origin Allowlist' : 'Same-Origin Only',
      rateLimiting: {
        generalApi: '300 req/min',
        databaseWrite: '300 req/min',
        authLogin: '25 req/min',
      },
      prototypePollutionGuard: true,
      bruteForceProtection: 'Server-Side Active (5 attempts -> 60s lockout)',
      databaseHardening: {
        atomicWrites: true,
        schemaValidation: true,
        sha256Checksums: true,
        autoRecoveryOnCorruption: true,
      },
      automatedBackups: {
        enabled: true,
        intervalHours: 4,
        maxRetainedSnapshots: 30,
        totalBackupsStored: backups.length,
        latestBackup: backups[0] || null,
      },
    },
    serverTime: new Date().toISOString(),
  });
});

// 5. Backups API: List all backups
app.get('/api/backups', requireAdmin, (req, res) => {
  try {
    const backups = getBackupsList();
    res.json({
      success: true,
      total: backups.length,
      autoBackupIntervalHours: 4,
      backups,
      serverTime: new Date().toISOString(),
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 6. Backups API: Create manual backup on-demand
app.post('/api/backups/create', requireAdmin, async (req, res) => {
  try {
    const label = req.body?.label?.trim() || 'پشتیبان دستی کاربر';
    const { data: currentData } = await getLatestConvergedDatabase();
    const result = createBackup('manual', label, currentData);
    if (!result.success) {
      return res.status(500).json({ success: false, message: result.error });
    }
    const authUser = (req as AuthenticatedRequest).authUser;
    const actor = (currentData?.users || []).find((u: any) => u.id === authUser?.userId);
    await recordServerActivityLog(req, {
      userId: authUser?.userId || 'admin',
      userName: actor?.fullName || authUser?.username || 'کاربر',
      userRole: actor?.role || authUser?.role || 'admin',
      userRoleTitle: actor?.roleTitle,
      category: 'system',
      actionType: 'create_backup',
      actionTitle: 'ایجاد نسخه پشتیبان دستی در سرور',
      details: `ایجاد فایل پشتیبان «${result.filename}» با برچسب «${label}»`,
      severity: 'info',
      entityType: 'backup',
      entityId: result.filename,
      entityLabel: label,
    });
    const backups = getBackupsList();
    res.json({
      success: true,
      message: 'نسخه پشتیبان با موفقیت بر روی سرور ایجاد شد.',
      filename: result.filename,
      backups,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

function resolveSafeBackupPath(rawFilename: unknown): { safeFilename: string; filePath: string } | null {
  if (!rawFilename || typeof rawFilename !== 'string') return null;
  const safeFilename = path.basename(rawFilename.trim());
  if (
    !safeFilename ||
    !safeFilename.endsWith('.json') ||
    /[\/\\<>:"|?*\x00-\x1f]/.test(safeFilename)
  ) {
    return null;
  }
  const baseDir = path.resolve(BACKUPS_DIR);
  const resolved = path.resolve(baseDir, safeFilename);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return { safeFilename, filePath: resolved };
}

// 6.5. Backups API: Inspect & verify a specific backup file before restore
app.get('/api/backups/inspect/:filename', requireAdmin, (req, res) => {
  try {
    const target = resolveSafeBackupPath(req.params.filename);
    if (!target) {
      return res.status(400).json({ success: false, message: 'نام فایل پشتیبان نامعتبر است.' });
    }
    const { safeFilename, filePath: backupFilePath } = target;

    if (!fs.existsSync(backupFilePath)) {
      return res.status(404).json({ success: false, message: 'فایل پشتیبان یافت نشد.' });
    }

    const stat = fs.statSync(backupFilePath);
    const content = fs.readFileSync(backupFilePath, 'utf-8');
    const parsed = JSON.parse(content);
    const isEnvelope = Boolean(parsed.backupVersion && parsed.data);
    const actualData = isEnvelope ? parsed.data : parsed;
    const computedHash = computeChecksum(actualData);
    const recordedHash = isEnvelope && parsed.checksum ? parsed.checksum : computedHash;
    const checksumValid = !isEnvelope || !parsed.checksum || computedHash === recordedHash;
    const stats = computeBackupStats(actualData);

    res.json({
      success: true,
      filename: safeFilename,
      label: isEnvelope ? parsed.label : 'نسخه پشتیبان سرور',
      trigger: isEnvelope ? parsed.trigger : 'manual',
      createdAt: isEnvelope ? parsed.createdAt : stat.mtime.toISOString(),
      sizeBytes: stat.size,
      checksum: recordedHash,
      checksumValid,
      stats,
      storeName: actualData?.settings?.storeName || '',
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 6.6. Backups API: Prune old auto backups while keeping manual/important ones
app.post('/api/backups/prune', requireAdmin, (req, res) => {
  try {
    const keepAutoCount = typeof req.body?.keepAutoCount === 'number' ? Math.max(1, req.body.keepAutoCount) : 5;
    if (!fs.existsSync(BACKUPS_DIR)) {
      return res.json({ success: true, deletedCount: 0, backups: [] });
    }

    const allBackups = getBackupsList();
    const autoBackups = allBackups.filter((b) => b.trigger === 'auto');
    let deletedCount = 0;

    if (autoBackups.length > keepAutoCount) {
      const toRemove = autoBackups.slice(keepAutoCount);
      for (const b of toRemove) {
        try {
          const target = resolveSafeBackupPath(b.filename);
          if (target && fs.existsSync(target.filePath)) {
            fs.unlinkSync(target.filePath);
            deletedCount++;
          }
        } catch {}
      }
    }

    const updatedBackups = getBackupsList();
    res.json({
      success: true,
      deletedCount,
      message:
        deletedCount > 0
          ? `${deletedCount} نسخه پشتیبان خودکار قدیمی پاکسازی شد.`
          : 'نسخه خودکار قدیمی مازاد برای پاکسازی وجود نداشت.',
      backups: updatedBackups,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 7. Backups API: Restore a specific backup (Full or Selective Modules)
app.post('/api/backups/restore', requireAdmin, async (req, res) => {
  try {
    const rawFilename = req.body?.filename;
    const selectedModules: string[] | undefined = Array.isArray(req.body?.modules) ? req.body.modules : undefined;

    const target = resolveSafeBackupPath(rawFilename);
    if (!target) {
      return res.status(400).json({ success: false, message: 'نام فایل پشتیبان نامعتبر است.' });
    }
    const { safeFilename, filePath: backupFilePath } = target;

    if (!fs.existsSync(backupFilePath)) {
      return res.status(404).json({ success: false, message: 'فایل پشتیبان مورد نظر یافت نشد.' });
    }

    const content = await fs.promises.readFile(backupFilePath, 'utf-8');
    const parsed = JSON.parse(content);
    const targetData =
      parsed?.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
        ? parsed.data
        : parsed;

    const validation = validateDatabaseSchema(targetData);
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: `محتوای فایل پشتیبان معتبر نیست: ${validation.error}` });
    }
    if (hasDangerousObjectKeysServer(targetData)) {
      return res.status(403).json({ success: false, message: 'فایل پشتیبان حاوی ساختار غیرمجاز است.' });
    }

    const authUser = (req as AuthenticatedRequest).authUser;
    const restoreMeta = await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);

      // Safety step: Create a pre-restore backup of the current database before overwriting!
      createBackup('pre-restore', `پشتیبان خودکار اضطراری قبل از بازیابی نسخه ${safeFilename}`, currentDb);

      const meta = prepareRestoredDatabaseStateWithMeta(currentDb, targetData, selectedModules);
      const finalState = meta.state;
      if (Array.isArray(finalState.users)) {
        const hashed = ensureUsersPasswordsHashed(finalState.users);
        finalState.users = hashed.users;
      }

      const actor = (finalState?.users || currentDb?.users || []).find((u: any) => u.id === authUser?.userId);
      appendLogToDbObject(finalState, req, {
        userId: authUser?.userId || 'admin',
        userName: actor?.fullName || authUser?.username || 'مدیر سیستم',
        userRole: actor?.role || authUser?.role || 'admin',
        userRoleTitle: actor?.roleTitle,
        category: 'system',
        actionType: 'restore_backup',
        actionTitle: selectedModules && selectedModules.length > 0 ? 'بازیابی انتخابی از نسخه پشتیبان' : 'بازیابی کامل پایگاه‌داده از پشتیبان',
        details: `بازیابی از فایل «${safeFilename}»${selectedModules && selectedModules.length > 0 ? ` (بخش‌ها: ${selectedModules.join('، ')})` : ' (کامل)'}`,
        severity: 'critical',
        entityType: 'backup',
        entityId: safeFilename,
      });

      // Overwrite database with target backup
      const ok = await writeDatabaseAsync(finalState, false);
      if (!ok) {
        throw new Error('خطا در اعمال اطلاعات نسخه پشتیبان بر روی پایگاه‌داده.');
      }

      // Sync to PostgreSQL if connected
      if (getPostgresStatus().connected) {
        try {
          await saveStateToPostgres(finalState);
        } catch (pgErr: any) {
          console.warn('[PostgreSQL Restore Sync Notice]:', pgErr.message);
        }
      }

      const liveCallerAfter = (finalState.users || []).find((u: any) => u?.id === authUser?.userId);
      const reauthRequired = Boolean(
        authUser?.pwSig &&
        (!liveCallerAfter || liveCallerAfter.isActive === false || computeSessionFingerprint(liveCallerAfter) !== authUser.pwSig)
      );

      return { ...meta, reauthRequired };
    });

    const warnings: string[] = [];
    if (restoreMeta.credentialsPreservedCount > 0) {
      warnings.push(
        `رمز عبور ${restoreMeta.credentialsPreservedCount} کاربر در فایل پشتیبان وجود نداشت؛ رمزهای فعلی سرور حفظ شدند.`
      );
    }
    if (restoreMeta.preservedAdminFallback) {
      warnings.push('برای جلوگیری از قفل شدن دسترسی مدیریت، حساب مدیر فعال فعلی در سیستم حفظ شد.');
    }
    if (restoreMeta.usersWithoutPasswordCount > 0) {
      warnings.push(
        `${restoreMeta.usersWithoutPasswordCount} کاربر جدید فاقد رمز عبور بودند؛ لطفاً از بخش مدیریت کاربران برای آن‌ها رمز تعیین کنید.`
      );
    }
    if (restoreMeta.secretsPreservedKeys.length > 0) {
      warnings.push('تنظیمات امنیتی خالی در فایل پشتیبان (مانند توکن تلگرام یا کلید هوش مصنوعی) با مقادیر فعلی سرور حفظ شدند.');
    }
    if (restoreMeta.reauthRequired) {
      warnings.push('اطلاعات ورود حساب فعلی تغییر کرد؛ لطفاً با نام کاربری و رمز عبور نسخه بازیابی‌شده مجدداً وارد شوید.');
    }

    const baseMessage =
      selectedModules && selectedModules.length > 0
        ? 'بخش‌های انتخاب‌شده با موفقیت از نسخه پشتیبان بازیابی شدند.'
        : 'پایگاه‌داده با موفقیت به نسخه انتخاب‌شده بازگردانی شد.';
    const finalMessage = warnings.length > 0 ? `${baseMessage} ${warnings.join(' ')}` : baseMessage;

    const backups = getBackupsList();
    console.log(`[Backup Engine] Successfully restored database from backup: ${safeFilename}`);
    res.json({
      success: true,
      message: finalMessage,
      warnings,
      reauthRequired: restoreMeta.reauthRequired,
      restoredFrom: safeFilename,
      data: sanitizeDbForClient(restoreMeta.state, authUser),
      backups,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 8. Backups API: Download a specific backup file
app.get('/api/backups/download/:filename', requireAdmin, (req, res) => {
  try {
    const target = resolveSafeBackupPath(req.params.filename);
    if (!target) {
      return res.status(400).json({ success: false, message: 'نام فایل پشتیبان نامعتبر است.' });
    }
    const { safeFilename, filePath: backupFilePath } = target;

    if (!fs.existsSync(backupFilePath)) {
      return res.status(404).json({ success: false, message: 'فایل پشتیبان یافت نشد.' });
    }

    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const content = fs.readFileSync(backupFilePath, 'utf-8');
    res.send(content);
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 9. Backups API: Delete a backup file
app.delete('/api/backups/:filename', requireAdmin, async (req, res) => {
  try {
    const target = resolveSafeBackupPath(req.params.filename);
    if (!target) {
      return res.status(400).json({ success: false, message: 'نام فایل پشتیبان نامعتبر است.' });
    }
    const { safeFilename, filePath: backupFilePath } = target;

    if (!fs.existsSync(backupFilePath)) {
      return res.status(404).json({ success: false, message: 'فایل پشتیبان یافت نشد.' });
    }

    fs.unlinkSync(backupFilePath);
    console.log(`[Backup Engine] Deleted backup file: ${safeFilename}`);
    const authUser = (req as AuthenticatedRequest).authUser;
    await recordServerActivityLog(req, {
      userId: authUser?.userId || 'admin',
      userName: authUser?.username || 'مدیر سیستم',
      userRole: authUser?.role || 'admin',
      category: 'system',
      actionType: 'delete_backup',
      actionTitle: 'حذف فایل نسخه پشتیبان از سرور',
      details: `حذف فایل پشتیبان «${safeFilename}» از آرشیو سرور`,
      severity: 'critical',
      entityType: 'backup',
      entityId: safeFilename,
    });
    const backups = getBackupsList();
    res.json({
      success: true,
      message: 'فایل پشتیبان با موفقیت حذف شد.',
      backups,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 10. Backups API: Upload & Import external backup file (with optional selective module restore)
app.post('/api/backups/upload', requireAdmin, async (req, res) => {
  try {
    const { backupContent, restoreNow, label, modules } = req.body;
    const selectedModules: string[] | undefined = Array.isArray(modules) ? modules : undefined;

    if (!backupContent || typeof backupContent !== 'string') {
      return res.status(400).json({ success: false, message: 'محتوای فایل پشتیبان ارسال نشده است.' });
    }

    let parsed: any;
    try {
      parsed = JSON.parse(backupContent);
    } catch {
      return res.status(400).json({ success: false, message: 'قالب فایل پشتیبان JSON معتبر نیست.' });
    }

    const actualData =
      parsed?.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
        ? parsed.data
        : parsed;
    const validation = validateDatabaseSchema(actualData);
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: `فایل نامعتبر است: ${validation.error}` });
    }
    if (hasDangerousObjectKeysServer(actualData)) {
      return res.status(403).json({ success: false, message: 'فایل بارگذاری‌شده حاوی ساختار غیرمجاز است.' });
    }

    if (!fs.existsSync(BACKUPS_DIR)) {
      fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    }

    // Save as imported backup file atomically
    const timestamp = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const timeStr = `${timestamp.getFullYear()}-${pad(timestamp.getMonth() + 1)}-${pad(timestamp.getDate())}_${pad(timestamp.getHours())}-${pad(timestamp.getMinutes())}-${pad(timestamp.getSeconds())}`;
    const filename = `backup_${timeStr}_manual_imported.json`;
    const targetPath = path.join(BACKUPS_DIR, filename);

    const backupEnvelope = {
      backupVersion: 1,
      createdAt: timestamp.toISOString(),
      trigger: 'manual',
      label: label?.trim() || 'فایل پشتیبان بارگذاری‌شده از دستگاه',
      checksum: computeChecksum(actualData),
      stats: computeBackupStats(actualData),
      data: actualData,
    };

    const tempPath = `${targetPath}.tmp.${Date.now()}`;
    fs.writeFileSync(tempPath, JSON.stringify(backupEnvelope, null, 2), 'utf-8');
    fs.renameSync(tempPath, targetPath);

    const authUser = (req as AuthenticatedRequest).authUser;
    let restoreMeta: (RestoreMergeMeta & { reauthRequired: boolean }) | null = null;

    // If restoreNow was requested
    if (restoreNow) {
      restoreMeta = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        createBackup('pre-restore', 'پشتیبان خودکار قبل از اعمال فایل بارگذاری‌شده', currentDb);

        const meta = prepareRestoredDatabaseStateWithMeta(currentDb, actualData, selectedModules);
        const finalState = meta.state;
        if (Array.isArray(finalState.users)) {
          const hashed = ensureUsersPasswordsHashed(finalState.users);
          finalState.users = hashed.users;
        }
        const actor = (finalState?.users || currentDb?.users || []).find((u: any) => u.id === authUser?.userId);
        appendLogToDbObject(finalState, req, {
          userId: authUser?.userId || 'admin',
          userName: actor?.fullName || authUser?.username || 'مدیر سیستم',
          userRole: actor?.role || authUser?.role || 'admin',
          userRoleTitle: actor?.roleTitle,
          category: 'system',
          actionType: 'upload_restore_backup',
          actionTitle: 'بارگذاری و بازیابی فایل پشتیبان خارجی',
          details: `بارگذاری فایل «${filename}» و بازیابی${selectedModules && selectedModules.length > 0 ? ` بخش‌های (${selectedModules.join('، ')})` : ' کامل سیستم'}`,
          severity: 'critical',
          entityType: 'backup',
          entityId: filename,
        });
        const ok = await writeDatabaseAsync(finalState, false);
        if (!ok) {
          throw new Error('خطا در ذخیره‌سازی اطلاعات بازیابی‌شده روی سرور.');
        }
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(finalState);
          } catch (pgErr: any) {
            console.warn('[PostgreSQL Upload-Restore Sync Notice]:', pgErr.message);
          }
        }
        const liveCallerAfter = (finalState.users || []).find((u: any) => u?.id === authUser?.userId);
        const reauthRequired = Boolean(
          authUser?.pwSig &&
          (!liveCallerAfter || liveCallerAfter.isActive === false || computeSessionFingerprint(liveCallerAfter) !== authUser.pwSig)
        );
        return { ...meta, reauthRequired };
      });
    } else {
      await recordServerActivityLog(req, {
        userId: authUser?.userId || 'admin',
        userName: authUser?.username || 'مدیر سیستم',
        userRole: authUser?.role || 'admin',
        category: 'system',
        actionType: 'upload_backup',
        actionTitle: 'بارگذاری فایل پشتیبان در آرشیو سرور',
        details: `ذخیره فایل پشتیبان «${filename}» در آرشیو بدون بازیابی فوری`,
        severity: 'warning',
        entityType: 'backup',
        entityId: filename,
      });
    }

    const warnings: string[] = [];
    if (restoreMeta) {
      if (restoreMeta.credentialsPreservedCount > 0) {
        warnings.push(
          `رمز عبور ${restoreMeta.credentialsPreservedCount} کاربر در فایل آپلودشده نبود؛ رمزهای فعلی سرور حفظ شدند.`
        );
      }
      if (restoreMeta.preservedAdminFallback) {
        warnings.push('برای جلوگیری از قفل شدن دسترسی مدیریت، حساب مدیر فعال فعلی در سیستم حفظ شد.');
      }
      if (restoreMeta.usersWithoutPasswordCount > 0) {
        warnings.push(
          `${restoreMeta.usersWithoutPasswordCount} کاربر جدید فاقد رمز عبور بودند؛ لطفاً از بخش مدیریت کاربران رمز تعیین کنید.`
        );
      }
      if (restoreMeta.secretsPreservedKeys.length > 0) {
        warnings.push('تنظیمات امنیتی خالی در فایل پشتیبان با مقادیر فعلی سرور حفظ شدند.');
      }
      if (restoreMeta.reauthRequired) {
        warnings.push('اطلاعات ورود حساب فعلی تغییر کرد؛ لطفاً با نام کاربری و رمز عبور نسخه بازیابی‌شده مجدداً وارد شوید.');
      }
    }

    const baseMessage = restoreNow
      ? selectedModules && selectedModules.length > 0
        ? 'فایل پشتیبان بارگذاری شد و بخش‌های انتخاب‌شده با موفقیت بازیابی گردید.'
        : 'فایل پشتیبان بارگذاری و کلیه اطلاعات با موفقیت بازیابی شد.'
      : 'فایل پشتیبان با موفقیت در آرشیو سرور ذخیره شد.';
    const finalMessage = warnings.length > 0 ? `${baseMessage} ${warnings.join(' ')}` : baseMessage;

    const backups = getBackupsList();
    res.json({
      success: true,
      message: finalMessage,
      warnings,
      reauthRequired: Boolean(restoreMeta?.reauthRequired),
      filename,
      restored: !!restoreNow,
      ...(restoreMeta ? { data: sanitizeDbForClient(restoreMeta.state, authUser) } : {}),
      backups,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 11. Download live converged backup JSON with full envelope, hashed credentials & checksum
app.get('/api/backup', requireAdmin, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const { data } = await getLatestConvergedDatabase(true);
    const exportData = { ...(data || {}) };
    if (Array.isArray(exportData.users)) {
      exportData.users = ensureUsersPasswordsHashed(exportData.users).users;
    }
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10);
    const filename = `mana_backup_${dateStr}.json`;
    const envelope = {
      backupVersion: 1,
      createdAt: now.toISOString(),
      trigger: 'manual',
      label: `نسخه پشتیبان کامل سامانه (${dateStr})`,
      checksum: computeChecksum(exportData),
      stats: computeBackupStats(exportData),
      data: exportData,
    };
    res.setHeader('Content-disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-type', 'application/json; charset=utf-8');
    res.send(JSON.stringify(envelope, null, 2));
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// -------------------------------------------------------------
// SERVER-TO-SERVER COMPARISON, APPROVAL-GATED MERGE & STANDBY SYNC
// -------------------------------------------------------------

const peerSyncLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: 'تعداد درخواست‌های همگام‌سازی بین دو سرور بیش از حد مجاز است.',
  },
});

const requirePeerSyncAuth: express.RequestHandler = (req, res, next) => {
  const cfg = loadNodeSyncConfig(DATA_DIR);
  const expectedSecret = getEffectiveSyncSecret(cfg);
  if (!expectedSecret || expectedSecret.length < 8) {
    return res.status(403).json({
      success: false,
      code: 'SYNC_SECRET_NOT_CONFIGURED',
      message: 'کلید امنیتی همگام‌سازی (SYNC_SECRET) روی این سرور تنظیم نشده است.',
    });
  }
  const headerSecret =
    (typeof req.headers['x-sync-secret'] === 'string' ? req.headers['x-sync-secret'] : '') ||
    (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Sync ')
      ? req.headers.authorization.slice(5)
      : '');
  if (!verifySyncSecretHeader(headerSecret, expectedSecret)) {
    return res.status(401).json({
      success: false,
      code: 'INVALID_SYNC_SECRET',
      message: 'کلید امنیتی همگام‌سازی بین دو سرور مطابقت ندارد.',
    });
  }
  next();
};

function sanitizeNodeConfigForClient(cfg: StoredNodeSyncConfig) {
  const envStatus = getEnvSyncSecretStatus();
  const effective = getEffectiveSyncSecret(cfg);
  return {
    serverLabel: cfg.serverLabel,
    nodeRole: cfg.nodeRole,
    peerUrl: cfg.peerUrl,
    syncSecretConfigured: effective.length >= 8,
    envSecretActive: envStatus.active,
    envSecretTooShort: envStatus.tooShort,
    storageWritable: isNodeSyncStorageWritable(DATA_DIR),
    autoSyncEnabled: cfg.autoSyncEnabled,
    autoSyncIntervalMinutes: cfg.autoSyncIntervalMinutes,
    autoSyncDirection: cfg.autoSyncDirection,
    lastSyncAt: cfg.lastSyncAt,
    lastSyncStatus: cfg.lastSyncStatus || 'idle',
    lastSyncMessage: cfg.lastSyncMessage,
    splitBrainPaused: Boolean(cfg.splitBrainPaused),
  };
}

async function fetchFromVerifiedPeer(
  peerUrl: string,
  endpointPath: '/api/peer-sync/ping' | '/api/peer-sync/snapshot' | '/api/peer-sync/push',
  secret: string,
  options?: { method?: 'GET' | 'POST'; body?: any; timeoutMs?: number }
): Promise<{ ok: boolean; status: number; data?: any; error?: string }> {
  const check = await validateSafePeerUrl(peerUrl);
  if (!check.valid || !check.normalizedUrl) {
    return { ok: false, status: 400, error: check.error || 'آدرس سرور مقابل نامعتبر است.' };
  }
  if (!secret || secret.trim().length < 8) {
    return { ok: false, status: 400, error: 'کلید امنیتی همگام‌سازی (حداقل ۸ کاراکتر) تنظیم نشده است.' };
  }

  const targetUrl = `${check.normalizedUrl}${endpointPath}`;
  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? 20000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(targetUrl, {
      method: options?.method || 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Sync-Secret': secret.trim(),
      },
      ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
    const text = await response.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        data: parsed,
        error: parsed?.message || `پاسخ ناموفق از سرور مقابل (کد ${response.status})`,
      };
    }
    return { ok: true, status: response.status, data: parsed };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      status: 504,
      error: isAbort
        ? 'زمان انتظار برای پاسخ سرور مقابل به پایان رسید (عدم دسترسی یا اختلال شبکه).'
        : `عدم امکان برقراری ارتباط با سرور مقابل: ${err?.message || 'خطای شبکه'}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

// Short-lived in-memory peer snapshot cache (avoids re-downloading multi-MB snapshot between Compare & Apply)
interface PeerSnapshotCacheEntry {
  peerUrlNormalized: string;
  secretDigest: string;
  checksum: string;
  remoteLabel: string;
  data: any;
  fetchedAt: number;
}
const PEER_SNAPSHOT_CACHE_TTL_MS = 10 * 60 * 1000;
let cachedPeerSnapshot: PeerSnapshotCacheEntry | null = null;

function setCachedPeerSnapshot(peerUrl: string, secret: string, checksum: string, remoteLabel: string, data: any) {
  if (!checksum || !data) return;
  cachedPeerSnapshot = {
    peerUrlNormalized: String(peerUrl || '').trim().replace(/\/+$/, '').toLowerCase(),
    secretDigest: crypto.createHash('sha256').update(String(secret || '').trim()).digest('hex'),
    checksum,
    remoteLabel,
    data,
    fetchedAt: Date.now(),
  };
}

function getCachedPeerSnapshot(peerUrl: string, secret: string, checksum: string): PeerSnapshotCacheEntry | null {
  if (!cachedPeerSnapshot) return null;
  if (Date.now() - cachedPeerSnapshot.fetchedAt > PEER_SNAPSHOT_CACHE_TTL_MS) {
    cachedPeerSnapshot = null;
    return null;
  }
  const urlNorm = String(peerUrl || '').trim().replace(/\/+$/, '').toLowerCase();
  const secDigest = crypto.createHash('sha256').update(String(secret || '').trim()).digest('hex');
  if (
    cachedPeerSnapshot.peerUrlNormalized === urlNorm &&
    cachedPeerSnapshot.secretDigest === secDigest &&
    cachedPeerSnapshot.checksum === checksum
  ) {
    return cachedPeerSnapshot;
  }
  return null;
}

// A. Peer-to-Peer Signed Endpoints (called by the paired server)
app.get('/api/peer-sync/ping', peerSyncLimiter, requirePeerSyncAuth, async (_req, res) => {
  try {
    setNoCacheHeaders(res);
    const cfg = loadNodeSyncConfig(DATA_DIR);
    const { data } = await getLatestConvergedDatabase(true);
    res.json({
      success: true,
      serverLabel: cfg.serverLabel,
      nodeRole: cfg.nodeRole,
      revision: typeof data?.revision === 'number' ? data.revision : 1,
      updatedAt: data?.updatedAt || '',
      checksum: data?.checksum || computeChecksum(data),
      businessChecksum: computeBusinessChecksum(data),
      counts: computeDbQuickCounts(data),
      serverTime: new Date().toISOString(),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/peer-sync/snapshot', peerSyncLimiter, requirePeerSyncAuth, async (_req, res) => {
  try {
    setNoCacheHeaders(res);
    const cfg = loadNodeSyncConfig(DATA_DIR);
    const { data } = await getLatestConvergedDatabase(true);
    res.json({
      success: true,
      serverLabel: cfg.serverLabel,
      nodeRole: cfg.nodeRole,
      revision: typeof data?.revision === 'number' ? data.revision : 1,
      updatedAt: data?.updatedAt || '',
      checksum: data?.checksum || computeChecksum(data),
      businessChecksum: computeBusinessChecksum(data),
      data,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/peer-sync/push', peerSyncLimiter, requirePeerSyncAuth, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const mode = req.body?.mode === 'auto_mirror' ? 'auto_mirror' : 'approved_overwrite';
    const senderLabel = String(req.body?.senderLabel || 'سرور همتا').slice(0, 80);
    const incomingData = req.body?.data;
    const requestedModules: string[] | undefined =
      mode === 'approved_overwrite' && Array.isArray(req.body?.modules) ? req.body.modules : undefined;
    const preserveNodeNetworkSettings: boolean = req.body?.preserveNodeNetworkSettings !== false;

    const validation = validateDatabaseSchema(incomingData);
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: `داده ارسالی نامعتبر است: ${validation.error}` });
    }
    if (hasDangerousObjectKeysServer(incomingData)) {
      return res.status(403).json({ success: false, message: 'داده ارسالی حاوی ساختار غیرمجاز است.' });
    }

    const incomingBizChecksum = computeBusinessChecksum(incomingData);

    const pushResult = await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const cfg = loadNodeSyncConfig(DATA_DIR);
      const baseline = loadNodeSyncBaseline(DATA_DIR);

      if (mode === 'auto_mirror') {
        const div = detectStandbyDivergence(currentDb, incomingData, baseline);
        if (div.alreadyInSync) {
          saveNodeSyncBaseline(DATA_DIR, currentDb);
          cfg.lastSyncAt = new Date().toISOString();
          cfg.lastSyncStatus = 'success';
          cfg.splitBrainPaused = false;
          cfg.lastSyncMessage = `پایگاه‌داده با «${senderLabel}» کاملاً همگام است (بدون نیاز به تغییر).`;
          cfg.lastKnownPeerChecksum = String(incomingData?.checksum || '');
          cfg.lastKnownPeerBusinessChecksum = incomingBizChecksum;
          saveNodeSyncConfig(DATA_DIR, cfg);
          return {
            conflict: false,
            alreadyInSync: true,
            revision: currentDb.revision,
            checksum: currentDb.checksum,
            businessChecksum: incomingBizChecksum,
            updatedAt: currentDb.updatedAt,
          };
        }

        if (div.diverged) {
          cfg.lastSyncAt = new Date().toISOString();
          cfg.lastSyncStatus = 'conflict_paused';
          cfg.splitBrainPaused = true;
          cfg.lastSyncMessage =
            div.reason ||
            `توقف خودکار برای جلوگیری از حذف اطلاعات: ${div.report.totals.onlyLocal} رکورد جدید و ${div.report.totals.conflicts} تغییر متفاوت روی این سرور شناسایی شد.`;
          saveNodeSyncConfig(DATA_DIR, cfg);
          return {
            conflict: true,
            status: 409,
            message: cfg.lastSyncMessage,
            reportTotals: div.report.totals,
          };
        }
      }

      createBackup('pre-restore', `بکاپ خودکار قبل از دریافت همگام‌سازی از ${senderLabel}`, currentDb);

      const finalState = applySyncMerge(
        currentDb,
        incomingData,
        {
          strategy: 'mirror_remote',
          conflictPolicy: 'remote_wins',
          modules: requestedModules,
          respectTombstones: true,
          preserveNodeNetworkSettings,
        },
        {
          defaultSettings: DEFAULT_INITIAL_DATA.settings,
          reconcileExitSlips: reconcileServerExitSlips,
          ensureUsersPasswordsHashed,
          mergeActivityLogs,
        }
      );

      appendLogToDbObject(finalState, req, {
        userId: 'system-peer-sync',
        userName: senderLabel,
        userRole: 'admin',
        category: 'system',
        actionType: 'peer_sync_receive',
        actionTitle: mode === 'auto_mirror' ? 'دریافت همگام‌سازی خودکار سرور پشتیبان' : 'دریافت همگام‌سازی تاییدشده از سرور مقابل',
        details: `بروزرسانی پایگاه‌داده از سرور «${senderLabel}» (نسخه جدید: ${finalState.revision})`,
        severity: 'warning',
        entityType: 'system',
      });

      const ok = await writeDatabaseAsync(finalState, false);
      if (!ok) {
        throw new Error('خطا در ذخیره داده‌های همگام‌سازی شده روی دیسک سرور.');
      }
      if (getPostgresStatus().connected) {
        await saveStateToPostgres(finalState).catch(() => {});
      }

      saveNodeSyncBaseline(DATA_DIR, finalState);
      cfg.lastSyncAt = new Date().toISOString();
      cfg.lastSyncStatus = 'success';
      cfg.splitBrainPaused = false;
      cfg.lastSyncMessage = `همگام‌سازی موفق از «${senderLabel}» (نسخه ${finalState.revision})`;
      cfg.lastKnownPeerChecksum = String(incomingData?.checksum || '');
      cfg.lastKnownPeerBusinessChecksum = incomingBizChecksum;
      saveNodeSyncConfig(DATA_DIR, cfg);
      cachedPeerSnapshot = null;

      return {
        conflict: false,
        revision: finalState.revision,
        checksum: finalState.checksum,
        businessChecksum: computeBusinessChecksum(finalState),
        updatedAt: finalState.updatedAt,
      };
    });

    if (pushResult.conflict) {
      return res.status(409).json({
        success: false,
        code: 'SPLIT_BRAIN_CONFLICT',
        message: pushResult.message,
        totals: pushResult.reportTotals,
      });
    }

    return res.json({
      success: true,
      alreadyInSync: Boolean((pushResult as any).alreadyInSync),
      message: 'اطلاعات با موفقیت روی سرور دریافت و ذخیره شد.',
      revision: pushResult.revision,
      checksum: pushResult.checksum,
      businessChecksum: pushResult.businessChecksum,
      updatedAt: pushResult.updatedAt,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// B. Admin-Protected Server Sync Management Endpoints
app.get('/api/server-sync/config', requireAdmin, async (_req, res) => {
  try {
    setNoCacheHeaders(res);
    const cfg = loadNodeSyncConfig(DATA_DIR);
    const { data } = await getLatestConvergedDatabase();
    res.json({
      success: true,
      config: sanitizeNodeConfigForClient(cfg),
      localMeta: {
        label: cfg.serverLabel,
        revision: typeof data?.revision === 'number' ? data.revision : 1,
        updatedAt: data?.updatedAt || '',
        checksum: data?.checksum || computeChecksum(data),
        businessChecksum: computeBusinessChecksum(data),
        counts: computeDbQuickCounts(data),
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/server-sync/config', requireAdmin, async (req, res) => {
  try {
    const current = loadNodeSyncConfig(DATA_DIR);
    const rawPeerUrl = typeof req.body?.peerUrl === 'string' ? req.body.peerUrl.trim() : current.peerUrl;
    let normalizedPeerUrl = '';
    if (rawPeerUrl) {
      const check = await validateSafePeerUrl(rawPeerUrl);
      if (!check.valid || !check.normalizedUrl) {
        return res.status(400).json({ success: false, message: check.error || 'آدرس سرور مقابل معتبر نیست.' });
      }
      normalizedPeerUrl = check.normalizedUrl;
    }

    const validRoles = ['primary', 'standby', 'standalone'];
    const nodeRole = validRoles.includes(req.body?.nodeRole) ? req.body.nodeRole : current.nodeRole;
    const autoSyncDirection =
      req.body?.autoSyncDirection === 'push_to_peer' ? 'push_to_peer' : 'pull_from_peer';

    const incomingSecret = typeof req.body?.syncSecret === 'string' ? req.body.syncSecret.trim() : '';
    if (incomingSecret && incomingSecret.length < 8) {
      return res.status(400).json({ success: false, message: 'کلید امنیتی مشترک باید حداقل ۸ کاراکتر باشد.' });
    }

    const updated: StoredNodeSyncConfig = {
      ...current,
      serverLabel:
        typeof req.body?.serverLabel === 'string' && req.body.serverLabel.trim()
          ? req.body.serverLabel.trim().slice(0, 80)
          : current.serverLabel,
      nodeRole,
      peerUrl: normalizedPeerUrl,
      syncSecret: incomingSecret ? incomingSecret : current.syncSecret,
      autoSyncEnabled: Boolean(req.body?.autoSyncEnabled),
      autoSyncIntervalMinutes: Math.max(1, Math.min(1440, Number(req.body?.autoSyncIntervalMinutes) || current.autoSyncIntervalMinutes || 10)),
      autoSyncDirection,
      ...(req.body?.clearSplitBrainPause
        ? {
            splitBrainPaused: false,
            lastSyncStatus: current.lastSyncStatus === 'conflict_paused' ? 'idle' : current.lastSyncStatus,
            lastSyncMessage:
              current.lastSyncStatus === 'conflict_paused'
                ? 'توقف خودکار توسط مدیر سیستم لغو و همگام‌سازی مجدداً آماده شد.'
                : current.lastSyncMessage,
          }
        : {}),
    };

    if (updated.autoSyncEnabled && (!updated.peerUrl || getEffectiveSyncSecret(updated).length < 8)) {
      return res.status(400).json({
        success: false,
        message: 'برای فعال‌سازی همگام‌سازی خودکار، آدرس سرور مقابل و کلید امنیتی (حداقل ۸ کاراکتر) الزامی است.',
      });
    }

    if (req.body?.clearSplitBrainPause) {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      saveNodeSyncBaseline(DATA_DIR, currentDb);
    }

    const saveResult = saveNodeSyncConfigWithError(DATA_DIR, updated);
    if (!saveResult.ok) {
      const isPermError = saveResult.code === 'EACCES' || saveResult.code === 'EPERM' || saveResult.code === 'EROFS';
      return res.status(500).json({
        success: false,
        code: saveResult.code || 'CONFIG_SAVE_FAILED',
        message: isPermError
          ? 'خطا در ذخیره تنظیمات همگام‌سازی روی سرور: پوشه data مجوز نوشتن ندارد. روی سرور دستور «chown -R 1000:1000 ./data» را اجرا کنید یا SYNC_SECRET را داخل فایل .env قرار دهید.'
          : `خطا در ذخیره فایل تنظیمات همگام‌سازی روی سرور (${saveResult.error || 'خطای دیسک'}).`,
      });
    }
    const authUser = (req as AuthenticatedRequest).authUser;
    await recordServerActivityLog(req, {
      userId: authUser?.userId || 'admin',
      userName: authUser?.username || 'مدیر سیستم',
      userRole: authUser?.role || 'admin',
      category: 'settings',
      actionType: 'update_server_sync_config',
      actionTitle: 'بروزرسانی تنظیمات همگام‌سازی دو سرور',
      details: `نقش: ${updated.nodeRole} | همگام‌سازی خودکار: ${updated.autoSyncEnabled ? 'فعال' : 'غیرفعال'}`,
      severity: 'warning',
    });

    res.json({
      success: true,
      message: req.body?.clearSplitBrainPause
        ? 'توقف اضطراری همگام‌سازی برطرف و تنظیمات ذخیره شد.'
        : 'تنظیمات همگام‌سازی سرور ذخیره شد.',
      config: sanitizeNodeConfigForClient(updated),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

function mapUpstreamPeerHttpStatus(upstreamStatus: number): number {
  if (upstreamStatus === 400) return 400;
  // Never forward upstream 401/403 to the browser: apiFetch treats HTTP 401 as expired user session and logs out.
  if (upstreamStatus === 401 || upstreamStatus === 403) return 422;
  if (upstreamStatus === 404) return 502;
  if (upstreamStatus >= 400 && upstreamStatus < 500) return upstreamStatus;
  return 502;
}

function formatUpstreamPeerError(result: { status: number; data?: any; error?: string }, fallback: string): string {
  if (result.status === 401 && result.data?.code === 'UNAUTHORIZED') {
    return 'سرور مقابل هنوز به نسخه جدید دارای قابلیت «همگام‌سازی دو سرور» آپدیت نشده است (پاسخ عدم احراز هویت از سرور مقابل). لطفاً روی سرور مقابل نیز ./deploy.sh را اجرا کنید.';
  }
  return result.error || fallback;
}

app.post('/api/server-sync/test-peer', requireAdmin, async (req, res) => {
  try {
    const cfg = loadNodeSyncConfig(DATA_DIR);
    const targetUrl = typeof req.body?.peerUrl === 'string' && req.body.peerUrl.trim() ? req.body.peerUrl.trim() : cfg.peerUrl;
    const targetSecret =
      typeof req.body?.syncSecret === 'string' && req.body.syncSecret.trim()
        ? req.body.syncSecret.trim()
        : getEffectiveSyncSecret(cfg);

    const startedAt = Date.now();
    const result = await fetchFromVerifiedPeer(targetUrl, '/api/peer-sync/ping', targetSecret, {
      method: 'GET',
      timeoutMs: 12000,
    });
    const latencyMs = Date.now() - startedAt;

    if (!result.ok) {
      return res.status(mapUpstreamPeerHttpStatus(result.status)).json({
        success: false,
        latencyMs,
        peerAuthFailed: result.status === 401 || result.status === 403,
        message: formatUpstreamPeerError(result, 'اتصال به سرور مقابل برقرار نشد.'),
      });
    }

    return res.json({
      success: true,
      latencyMs,
      peer: result.data,
      message: `اتصال به «${result.data?.serverLabel || 'سرور مقابل'}» با موفقیت برقرار شد (${latencyMs} میلی‌ثانیه).`,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/server-sync/compare', requireAdmin, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const cfg = loadNodeSyncConfig(DATA_DIR);
    const sourceType: 'peer' | 'file' = req.body?.sourceType === 'file' ? 'file' : 'peer';
    const { data: localDb } = await getLatestConvergedDatabase(true);

    let remoteDb: any = null;
    let remoteLabel = 'سرور مقابل';

    if (sourceType === 'file') {
      const rawContent = req.body?.backupContent;
      if (!rawContent || typeof rawContent !== 'string') {
        return res.status(400).json({ success: false, message: 'محتوای فایل بکاپ JSON برای مقایسه ارسال نشده است.' });
      }
      let parsed: any;
      try {
        parsed = JSON.parse(rawContent);
      } catch {
        return res.status(400).json({ success: false, message: 'فایل انتخاب‌شده JSON معتبر نیست.' });
      }
      remoteDb = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
      remoteLabel = String(req.body?.fileLabel || parsed?.label || 'فایل بکاپ سرور دوم');
      const validation = validateDatabaseSchema(remoteDb);
      if (!validation.valid) {
        return res.status(400).json({ success: false, message: `ساختار فایل معتبر نیست: ${validation.error}` });
      }
      if (!remoteDb.checksum) {
        remoteDb.checksum = computeChecksum(remoteDb);
      }
    } else {
      const targetUrl = typeof req.body?.peerUrl === 'string' && req.body.peerUrl.trim() ? req.body.peerUrl.trim() : cfg.peerUrl;
      const targetSecret =
        typeof req.body?.syncSecret === 'string' && req.body.syncSecret.trim()
          ? req.body.syncSecret.trim()
          : getEffectiveSyncSecret(cfg);

      const snapRes = await fetchFromVerifiedPeer(targetUrl, '/api/peer-sync/snapshot', targetSecret, {
        method: 'GET',
        timeoutMs: 25000,
      });
      if (!snapRes.ok || !snapRes.data?.data) {
        return res.status(mapUpstreamPeerHttpStatus(snapRes.status)).json({
          success: false,
          peerAuthFailed: snapRes.status === 401 || snapRes.status === 403,
          message: formatUpstreamPeerError(snapRes, 'خطا در دریافت اطلاعات از سرور مقابل برای مقایسه.'),
        });
      }
      remoteDb = snapRes.data.data;
      remoteLabel = String(snapRes.data.serverLabel || 'سرور مقابل');
      const snapChecksum = String(remoteDb?.checksum || snapRes.data.checksum || computeChecksum(remoteDb));
      if (!remoteDb.checksum) remoteDb.checksum = snapChecksum;
      setCachedPeerSnapshot(targetUrl, targetSecret, snapChecksum, remoteLabel, remoteDb);
    }

    const report = diffDatabases(localDb, remoteDb, {
      sourceType,
      localLabel: cfg.serverLabel,
      remoteLabel,
      maxPreviewPerCollection: 100,
    });

    return res.json({
      success: true,
      report,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/server-sync/apply', requireAdmin, async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const cfg = loadNodeSyncConfig(DATA_DIR);
    const sourceType: 'peer' | 'file' = req.body?.sourceType === 'file' ? 'file' : 'peer';
    const strategy: SyncStrategy = req.body?.strategy === 'mirror_remote' ? 'mirror_remote' : 'smart_merge';
    const conflictPolicy: ConflictResolutionPolicy =
      req.body?.conflictPolicy === 'local_wins' || req.body?.conflictPolicy === 'remote_wins'
        ? req.body.conflictPolicy
        : 'newer_wins';
    const resolutionOverrides: Record<string, 'local' | 'remote'> =
      req.body?.resolutionOverrides && typeof req.body.resolutionOverrides === 'object'
        ? req.body.resolutionOverrides
        : {};
    const modules: string[] | undefined = Array.isArray(req.body?.modules) ? req.body.modules : undefined;
    const respectTombstones: boolean = req.body?.respectTombstones !== false;
    const preserveNodeNetworkSettings: boolean = req.body?.preserveNodeNetworkSettings !== false;
    const pushMergedToPeer: boolean = Boolean(req.body?.pushMergedToPeer) && sourceType === 'peer';
    const expectedRemoteChecksum = String(req.body?.expectedRemoteChecksum || '').trim();

    let remoteDb: any = null;
    let remoteLabel = 'سرور مقابل';
    const targetUrl = typeof req.body?.peerUrl === 'string' && req.body.peerUrl.trim() ? req.body.peerUrl.trim() : cfg.peerUrl;
    const targetSecret =
      typeof req.body?.syncSecret === 'string' && req.body.syncSecret.trim()
        ? req.body.syncSecret.trim()
        : getEffectiveSyncSecret(cfg);

    if (sourceType === 'file') {
      const rawContent = req.body?.backupContent;
      if (!rawContent || typeof rawContent !== 'string') {
        return res.status(400).json({ success: false, message: 'محتوای فایل بکاپ یافت نشد.' });
      }
      let parsed: any;
      try {
        parsed = JSON.parse(rawContent);
      } catch {
        return res.status(400).json({ success: false, message: 'فایل انتخاب‌شده JSON معتبر نیست.' });
      }
      remoteDb = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
      const validation = validateDatabaseSchema(remoteDb);
      if (!validation.valid) {
        return res.status(400).json({ success: false, message: `ساختار فایل معتبر نیست: ${validation.error}` });
      }
      remoteLabel = String(req.body?.fileLabel || parsed?.label || 'فایل بکاپ سرور دوم');
    } else {
      // Lightweight ping verification first; reuse short-TTL cached snapshot if unchanged
      let usedCache = false;
      if (expectedRemoteChecksum) {
        const pingRes = await fetchFromVerifiedPeer(targetUrl, '/api/peer-sync/ping', targetSecret, {
          method: 'GET',
          timeoutMs: 12000,
        });
        if (!pingRes.ok) {
          return res.status(502).json({
            success: false,
            message: pingRes.error || 'اتصال به سرور مقابل جهت بررسی وضعیت پیش از اعمال ناموفق بود.',
          });
        }
        const liveChecksum = String(pingRes.data?.checksum || '');
        if (liveChecksum && liveChecksum !== expectedRemoteChecksum) {
          cachedPeerSnapshot = null;
          return res.status(409).json({
            success: false,
            code: 'REMOTE_CHANGED_SINCE_COMPARE',
            message: 'اطلاعات سرور مقابل پس از آخرین مقایسه تغییر کرده است. لطفاً مجدداً مقایسه را اجرا و تایید نمایید.',
          });
        }
        const cached = getCachedPeerSnapshot(targetUrl, targetSecret, expectedRemoteChecksum);
        if (cached) {
          remoteDb = cached.data;
          remoteLabel = cached.remoteLabel;
          usedCache = true;
        }
      }

      if (!usedCache) {
        const snapRes = await fetchFromVerifiedPeer(targetUrl, '/api/peer-sync/snapshot', targetSecret, {
          method: 'GET',
          timeoutMs: 25000,
        });
        if (!snapRes.ok || !snapRes.data?.data) {
          return res.status(502).json({
            success: false,
            message: snapRes.error || 'خطا در دریافت نسخه سرور مقابل جهت اعمال همگام‌سازی.',
          });
        }
        remoteDb = snapRes.data.data;
        remoteLabel = String(snapRes.data.serverLabel || 'سرور مقابل');
      }
    }

    const remoteChecksum = String(remoteDb?.checksum || computeChecksum(remoteDb));
    if (expectedRemoteChecksum && expectedRemoteChecksum !== remoteChecksum) {
      return res.status(409).json({
        success: false,
        code: 'REMOTE_CHANGED_SINCE_COMPARE',
        message: 'اطلاعات سرور مقابل پس از آخرین مقایسه تغییر کرده است. لطفاً مجدداً مقایسه را اجرا و تایید نمایید.',
      });
    }

    const remoteBizChecksum = computeBusinessChecksum(remoteDb);

    const mergedState = await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      createBackup('pre-restore', `بکاپ ایمنی خودکار قبل از همگام‌سازی با ${remoteLabel}`, currentDb);

      const nextState = applySyncMerge(
        currentDb,
        remoteDb,
        {
          strategy,
          conflictPolicy,
          resolutionOverrides,
          modules,
          respectTombstones,
          preserveNodeNetworkSettings,
        },
        {
          defaultSettings: DEFAULT_INITIAL_DATA.settings,
          reconcileExitSlips: reconcileServerExitSlips,
          ensureUsersPasswordsHashed,
          mergeActivityLogs,
        }
      );

      const authUser = (req as AuthenticatedRequest).authUser;
      const actor = (nextState?.users || currentDb?.users || []).find((u: any) => u.id === authUser?.userId);
      appendLogToDbObject(nextState, req, {
        userId: authUser?.userId || 'admin',
        userName: actor?.fullName || authUser?.username || 'مدیر سیستم',
        userRole: actor?.role || authUser?.role || 'admin',
        userRoleTitle: actor?.roleTitle,
        category: 'system',
        actionType: 'apply_server_sync',
        actionTitle: strategy === 'mirror_remote' ? 'جایگزینی کامل دیتابیس از سرور مقابل' : 'ادغام و همگام‌سازی تاییدشده دو سرور',
        details: `همگام‌سازی با «${remoteLabel}» | روش: ${strategy} | سیاست تضاد: ${conflictPolicy}`,
        severity: 'critical',
        entityType: 'system',
      });

      const ok = await writeDatabaseAsync(nextState, false);
      if (!ok) {
        throw new Error('خطا در ذخیره‌سازی نسخه نهایی روی دیسک سرور.');
      }
      if (getPostgresStatus().connected) {
        await saveStateToPostgres(nextState).catch(() => {});
      }

      saveNodeSyncBaseline(DATA_DIR, nextState);
      const freshCfg = loadNodeSyncConfig(DATA_DIR);
      freshCfg.lastSyncAt = new Date().toISOString();
      freshCfg.lastSyncStatus = 'success';
      freshCfg.splitBrainPaused = false;
      freshCfg.lastSyncMessage = `همگام‌سازی با «${remoteLabel}» با موفقیت اعمال شد (نسخه ${nextState.revision})`;
      freshCfg.lastKnownPeerChecksum = remoteChecksum;
      freshCfg.lastKnownPeerBusinessChecksum = remoteBizChecksum;
      saveNodeSyncConfig(DATA_DIR, freshCfg);

      return nextState;
    });

    let peerPushWarning: string | undefined;
    let pushedToPeer = false;
    if (pushMergedToPeer) {
      const pushRes = await fetchFromVerifiedPeer(targetUrl, '/api/peer-sync/push', targetSecret, {
        method: 'POST',
        timeoutMs: 30000,
        body: {
          mode: 'approved_overwrite',
          senderLabel: cfg.serverLabel,
          modules,
          preserveNodeNetworkSettings,
          data: mergedState,
        },
      });
      if (pushRes.ok) {
        pushedToPeer = true;
        cachedPeerSnapshot = null;
        const freshCfg = loadNodeSyncConfig(DATA_DIR);
        if (pushRes.data?.checksum) freshCfg.lastKnownPeerChecksum = String(pushRes.data.checksum);
        if (pushRes.data?.businessChecksum) freshCfg.lastKnownPeerBusinessChecksum = String(pushRes.data.businessChecksum);
        saveNodeSyncConfig(DATA_DIR, freshCfg);
      } else {
        peerPushWarning = pushRes.error || 'نسخه محلی ادغام شد ولی ارسال خودکار به سرور مقابل ناموفق بود.';
      }
    }

    return res.json({
      success: true,
      pushedToPeer,
      peerPushWarning,
      message: pushedToPeer
        ? 'همگام‌سازی و ادغام در هر دو سرور با موفقیت کامل انجام شد.'
        : peerPushWarning
          ? `همگام‌سازی روی این سرور انجام شد، اما ارسال به سرور مقابل خطا داد: ${peerPushWarning}`
          : 'همگام‌سازی و ادغام داده‌ها با موفقیت روی این سرور اعمال شد.',
      data: sanitizeDbForClient(mergedState, (req as AuthenticatedRequest).authUser),
      config: sanitizeNodeConfigForClient(loadNodeSyncConfig(DATA_DIR)),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

let isAutoSyncCycleRunning = false;

async function executeScheduledOrManualSyncCycle(forceAttempt = false): Promise<{
  success: boolean;
  status: string;
  message: string;
}> {
  if (isAutoSyncCycleRunning) {
    return { success: false, status: 'busy', message: 'یک عملیات همگام‌سازی در حال اجرا است.' };
  }
  const cfg = loadNodeSyncConfig(DATA_DIR);
  const secret = getEffectiveSyncSecret(cfg);
  if (!cfg.peerUrl || secret.length < 8) {
    return { success: false, status: 'error', message: 'آدرس سرور مقابل یا کلید امنیتی تنظیم نشده است.' };
  }
  if (!forceAttempt && cfg.splitBrainPaused) {
    return { success: false, status: 'conflict_paused', message: cfg.lastSyncMessage || 'توقف به دلیل وجود تغییرات متضاد.' };
  }

  isAutoSyncCycleRunning = true;
  try {
    if (cfg.autoSyncDirection === 'push_to_peer') {
      const { data: localDb } = await getLatestConvergedDatabase(true);
      const localBizChecksum = computeBusinessChecksum(localDb);

      // Lightweight ping check first: skip multi-MB upload if peer already has identical business data
      const pingRes = await fetchFromVerifiedPeer(cfg.peerUrl, '/api/peer-sync/ping', secret, {
        method: 'GET',
        timeoutMs: 12000,
      });
      if (pingRes.ok && pingRes.data?.businessChecksum && pingRes.data.businessChecksum === localBizChecksum) {
        saveNodeSyncBaseline(DATA_DIR, localDb);
        const updatedCfg = loadNodeSyncConfig(DATA_DIR);
        updatedCfg.lastSyncAt = new Date().toISOString();
        updatedCfg.lastSyncStatus = 'success';
        updatedCfg.splitBrainPaused = false;
        updatedCfg.lastSyncMessage = 'سرور پشتیبان کاملاً به‌روز است (تغییری برای ارسال وجود نداشت).';
        updatedCfg.lastKnownPeerChecksum = String(pingRes.data?.checksum || '');
        updatedCfg.lastKnownPeerBusinessChecksum = localBizChecksum;
        saveNodeSyncConfig(DATA_DIR, updatedCfg);
        return { success: true, status: 'up_to_date', message: updatedCfg.lastSyncMessage };
      }

      const pushRes = await fetchFromVerifiedPeer(cfg.peerUrl, '/api/peer-sync/push', secret, {
        method: 'POST',
        timeoutMs: 25000,
        body: {
          mode: 'auto_mirror',
          senderLabel: cfg.serverLabel,
          preserveNodeNetworkSettings: true,
          data: localDb,
        },
      });
      const updatedCfg = loadNodeSyncConfig(DATA_DIR);
      updatedCfg.lastSyncAt = new Date().toISOString();
      if (pushRes.ok) {
        saveNodeSyncBaseline(DATA_DIR, localDb);
        updatedCfg.lastSyncStatus = 'success';
        updatedCfg.splitBrainPaused = false;
        updatedCfg.lastSyncMessage = pushRes.data?.alreadyInSync
          ? 'سرور پشتیبان کاملاً به‌روز است.'
          : `ارسال خودکار به سرور پشتیبان با موفقیت انجام شد (نسخه ${localDb?.revision || 1}).`;
        if (pushRes.data?.checksum) updatedCfg.lastKnownPeerChecksum = String(pushRes.data.checksum);
        updatedCfg.lastKnownPeerBusinessChecksum = localBizChecksum;
        saveNodeSyncConfig(DATA_DIR, updatedCfg);
        return { success: true, status: 'success', message: updatedCfg.lastSyncMessage };
      }
      if (pushRes.status === 409) {
        updatedCfg.lastSyncStatus = 'conflict_paused';
        updatedCfg.splitBrainPaused = true;
        updatedCfg.lastSyncMessage =
          pushRes.error || 'سرور پشتیبان دارای اطلاعات جدید ثبت‌شده در زمان قطعی است. لطفاً مقایسه و ادغام دستی انجام دهید.';
        saveNodeSyncConfig(DATA_DIR, updatedCfg);
        return { success: false, status: 'conflict_paused', message: updatedCfg.lastSyncMessage };
      }
      updatedCfg.lastSyncStatus = 'error';
      updatedCfg.lastSyncMessage = pushRes.error || 'خطا در ارسال خودکار به سرور مقابل.';
      saveNodeSyncConfig(DATA_DIR, updatedCfg);
      return { success: false, status: 'error', message: updatedCfg.lastSyncMessage };
    } else {
      // pull_from_peer (Standby pulls from Primary)
      // Step 1: Lightweight ping pre-check to save bandwidth when nothing changed
      const pingRes = await fetchFromVerifiedPeer(cfg.peerUrl, '/api/peer-sync/ping', secret, {
        method: 'GET',
        timeoutMs: 12000,
      });
      if (!pingRes.ok) {
        const updatedCfg = loadNodeSyncConfig(DATA_DIR);
        updatedCfg.lastSyncAt = new Date().toISOString();
        updatedCfg.lastSyncStatus = 'error';
        updatedCfg.lastSyncMessage = pingRes.error || 'سرور اصلی در دسترس نیست.';
        saveNodeSyncConfig(DATA_DIR, updatedCfg);
        return { success: false, status: 'error', message: updatedCfg.lastSyncMessage };
      }

      const { data: preCheckDb } = await getLatestConvergedDatabase(true);
      const localBizChecksum = computeBusinessChecksum(preCheckDb);
      if (pingRes.data?.businessChecksum && pingRes.data.businessChecksum === localBizChecksum) {
        if (!loadNodeSyncBaseline(DATA_DIR)) {
          saveNodeSyncBaseline(DATA_DIR, preCheckDb);
        }
        const updatedCfg = loadNodeSyncConfig(DATA_DIR);
        updatedCfg.lastSyncAt = new Date().toISOString();
        updatedCfg.lastSyncStatus = 'success';
        updatedCfg.splitBrainPaused = false;
        updatedCfg.lastSyncMessage = 'پایگاه‌داده با سرور اصلی کاملاً همگام است و تغییری وجود ندارد.';
        updatedCfg.lastKnownPeerChecksum = String(pingRes.data?.checksum || '');
        updatedCfg.lastKnownPeerBusinessChecksum = localBizChecksum;
        saveNodeSyncConfig(DATA_DIR, updatedCfg);
        return { success: true, status: 'up_to_date', message: updatedCfg.lastSyncMessage };
      }

      // Step 2: Fetch full snapshot only when business data actually differs
      const snapRes = await fetchFromVerifiedPeer(cfg.peerUrl, '/api/peer-sync/snapshot', secret, {
        method: 'GET',
        timeoutMs: 25000,
      });
      if (!snapRes.ok || !snapRes.data?.data) {
        const updatedCfg = loadNodeSyncConfig(DATA_DIR);
        updatedCfg.lastSyncAt = new Date().toISOString();
        updatedCfg.lastSyncStatus = 'error';
        updatedCfg.lastSyncMessage = snapRes.error || 'خطا در دریافت اسنپ‌شات از سرور اصلی.';
        saveNodeSyncConfig(DATA_DIR, updatedCfg);
        return { success: false, status: 'error', message: updatedCfg.lastSyncMessage };
      }

      const remoteDb = snapRes.data.data;
      const remoteLabel = String(snapRes.data.serverLabel || 'سرور اصلی');
      const remoteChecksum = String(remoteDb?.checksum || computeChecksum(remoteDb));
      const remoteBizChecksum = computeBusinessChecksum(remoteDb);

      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const baseline = loadNodeSyncBaseline(DATA_DIR);
        const div = detectStandbyDivergence(currentDb, remoteDb, baseline);

        if (div.alreadyInSync) {
          saveNodeSyncBaseline(DATA_DIR, currentDb);
          return { status: 'up_to_date', message: 'پایگاه‌داده کاملاً همگام است و تغییری وجود ندارد.' };
        }
        if (div.diverged) {
          return {
            status: 'conflict_paused',
            message:
              div.reason ||
              `توقف خودکار برای محافظت از داده‌ها: ${div.report.totals.onlyLocal} رکورد جدید و ${div.report.totals.conflicts} تغییر متفاوت روی این سرور شناسایی شد. لطفاً از بخش مقایسه دو سرور ادغام نمایید.`,
          };
        }

        createBackup('pre-restore', `بکاپ خودکار قبل از همگام‌سازی دوره‌ای از ${remoteLabel}`, currentDb);
        const mirrored = applySyncMerge(
          currentDb,
          remoteDb,
          {
            strategy: 'mirror_remote',
            conflictPolicy: 'remote_wins',
            respectTombstones: true,
            preserveNodeNetworkSettings: true,
          },
          {
            defaultSettings: DEFAULT_INITIAL_DATA.settings,
            reconcileExitSlips: reconcileServerExitSlips,
            ensureUsersPasswordsHashed,
            mergeActivityLogs,
          }
        );
        await writeDatabaseAsync(mirrored, false);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(mirrored).catch(() => {});
        }
        saveNodeSyncBaseline(DATA_DIR, mirrored);
        return {
          status: 'success',
          message: `دریافت خودکار از «${remoteLabel}» انجام شد (نسخه ${mirrored.revision}).`,
        };
      });

      const updatedCfg = loadNodeSyncConfig(DATA_DIR);
      updatedCfg.lastSyncAt = new Date().toISOString();
      if (result.status === 'conflict_paused') {
        updatedCfg.lastSyncStatus = 'conflict_paused';
        updatedCfg.splitBrainPaused = true;
        updatedCfg.lastSyncMessage = result.message;
        saveNodeSyncConfig(DATA_DIR, updatedCfg);
        return { success: false, status: 'conflict_paused', message: result.message };
      }
      updatedCfg.lastSyncStatus = 'success';
      updatedCfg.splitBrainPaused = false;
      updatedCfg.lastSyncMessage = result.message;
      updatedCfg.lastKnownPeerChecksum = remoteChecksum;
      updatedCfg.lastKnownPeerBusinessChecksum = remoteBizChecksum;
      saveNodeSyncConfig(DATA_DIR, updatedCfg);
      return { success: true, status: result.status, message: result.message };
    }
  } finally {
    isAutoSyncCycleRunning = false;
  }
}

app.post('/api/server-sync/run-now', requireAdmin, async (_req, res) => {
  try {
    const result = await executeScheduledOrManualSyncCycle(true);
    const cfg = loadNodeSyncConfig(DATA_DIR);
    return res.status(result.status === 'conflict_paused' ? 409 : result.success ? 200 : 502).json({
      success: result.success,
      status: result.status,
      message: result.message,
      config: sanitizeNodeConfigForClient(cfg),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// -------------------------------------------------------------
// TELEGRAM BOT API PROXY ENDPOINTS (DIRECT PDF & MESSAGE DISPATCH)
// -------------------------------------------------------------

export function sanitizeTelegramBotToken(rawToken?: string): string {
  if (!rawToken) return '';
  let token = String(rawToken).trim();
  // Strip zero-width spaces, BOM, invisible control chars
  token = token.replace(/[\u200B-\u200D\uFEFF\u0000-\u001F]/g, '').trim();
  // Convert Persian and Arabic numbers to English digits
  const persianDigits = '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩';
  token = token.replace(/[۰-۹٠-٩]/g, (ch) => {
    const idx = persianDigits.indexOf(ch);
    return idx !== -1 ? String(idx % 10) : ch;
  });
  // Strip surrounding quotes
  token = token.replace(/^["'`]+|["'`]+$/g, '').trim();
  // Strip full URL if user pasted something like https://api.telegram.org/bot<TOKEN>
  token = token.replace(/^https?:\/\/[^/]+\/bot/i, '');
  // Strip trailing slashes or path parts like /getMe
  token = token.replace(/\/.*$/, '').trim();
  // If user pasted 'bot123456:ABC...', strip the leading 'bot'
  if (/^bot\d+:/i.test(token)) {
    token = token.replace(/^bot/i, '');
  }
  return token.trim();
}

function isPrivateOrMetadataIp(rawIp: string): boolean {
  const cleaned = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!cleaned) return true;

  let ipv4Candidate = cleaned;
  if (cleaned.startsWith('::ffff:')) {
    const mapped = cleaned.slice(7);
    if (mapped.includes('.')) {
      ipv4Candidate = mapped;
    } else {
      const hexParts = mapped.split(':');
      if (hexParts.length !== 2) return true;
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isFinite(hi) || !Number.isFinite(lo) || hi < 0 || hi > 0xffff || lo < 0 || lo > 0xffff) {
        return true;
      }
      ipv4Candidate = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
  }

  if (ipv4Candidate === '0.0.0.0' || ipv4Candidate === '::1' || ipv4Candidate === '::') {
    return true;
  }

  // IPv6 NAT64 / link-local (fe80::/10) / unique-local (fc00::/7) / multicast (ff00::/8)
  if (
    ipv4Candidate.startsWith('64:ff9b:') ||
    ipv4Candidate.startsWith('fe8') ||
    ipv4Candidate.startsWith('fe9') ||
    ipv4Candidate.startsWith('fea') ||
    ipv4Candidate.startsWith('feb') ||
    ipv4Candidate.startsWith('fc') ||
    ipv4Candidate.startsWith('fd') ||
    ipv4Candidate.startsWith('ff')
  ) {
    return true;
  }

  // Dotted-quad IPv4 checks
  const v4 = ipv4Candidate.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const octets = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])];
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return true;
    const [a, b] = octets;
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true; // Cloud metadata / link-local
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  // Valid global IPv6 stays permitted; non-IP strings fail closed
  return net.isIP(ipv4Candidate) !== 6;
}

function isPrivateOrMetadataHost(rawHostname: string): boolean {
  const host = String(rawHostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  const ipv4Mapped = host.startsWith('::ffff:') ? host.slice(7) : host;

  if (
    ipv4Mapped === 'localhost' ||
    ipv4Mapped === 'metadata.google.internal' ||
    ipv4Mapped === 'metadata' ||
    ipv4Mapped.endsWith('.internal') ||
    ipv4Mapped.endsWith('.local')
  ) {
    return true;
  }

  return isPrivateOrMetadataIp(ipv4Mapped);
}

function assertSafeOutboundUrl(rawUrl: string, opts?: { allowLocalProxy?: boolean }): string {
  const trimmed = String(rawUrl || '').trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('آدرس URL نامعتبر است.');
  }

  const allowedProtocols = opts?.allowLocalProxy
    ? ['http:', 'https:', 'socks:', 'socks4:', 'socks4a:', 'socks5:', 'socks5h:']
    : ['http:', 'https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error(`پروتکل ${parsed.protocol} برای ارتباط خروجی مجاز نیست.`);
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const mappedHost = host.startsWith('::ffff:') ? host.slice(7) : host;
  // Always block cloud metadata endpoints even in proxy mode
  if (mappedHost === 'metadata.google.internal' || mappedHost === 'metadata' || mappedHost.startsWith('169.254.')) {
    throw new Error('دسترسی به آدرس‌های متادیتای شبکه مسدود است.');
  }

  if (!opts?.allowLocalProxy && process.env.ALLOW_PRIVATE_API_URLS !== 'true' && isPrivateOrMetadataHost(host)) {
    throw new Error('آدرس‌های شبکه داخلی یا لوکال برای API خروجی مجاز نیستند.');
  }

  return trimmed;
}

async function assertSafeOutboundUrlResolved(rawUrl: string, opts?: { allowLocalProxy?: boolean }): Promise<string> {
  const safeUrl = assertSafeOutboundUrl(rawUrl, opts);
  if (opts?.allowLocalProxy || process.env.ALLOW_PRIVATE_API_URLS === 'true') {
    return safeUrl;
  }
  const parsed = new URL(safeUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLiteralIp =
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
  if (!isLiteralIp) {
    let records: { address: string; family: number }[];
    try {
      records = await dns.promises.lookup(host, { all: true });
    } catch {
      throw new Error('امکان اعتبارسنجی آدرس دامنه مقصد وجود ندارد.');
    }
    if (!records || records.length === 0) {
      throw new Error('امکان اعتبارسنجی آدرس دامنه مقصد وجود ندارد.');
    }
    for (const rec of records) {
      if (isPrivateOrMetadataIp(rec.address)) {
        throw new Error('دامنه مقصد به آدرس شبکه داخلی یا مسدودشده اشاره دارد.');
      }
    }
  }
  return safeUrl;
}

async function getTelegramDispatcher(proxyUrl?: string) {
  const proxy = (
    proxyUrl ||
    process.env.HTTPS_PROXY ||
    process.env.HTTP_PROXY ||
    process.env.ALL_PROXY ||
    process.env.TELEGRAM_PROXY_URL ||
    ''
  ).trim();
  if (!proxy) return undefined;
  try {
    const safeProxy = assertSafeOutboundUrl(proxy, { allowLocalProxy: true });
    const undiciMod = await import('undici');
    const ProxyAgentClass = undiciMod.ProxyAgent || (undiciMod as any).default?.ProxyAgent;
    if (ProxyAgentClass) {
      return new ProxyAgentClass(safeProxy);
    }
    return undefined;
  } catch (err) {
    console.warn('[Telegram API] Failed to initialize ProxyAgent for proxy:', proxy, err);
    return undefined;
  }
}

interface TelegramCallOptions {
  token?: string;
  apiUrl?: string;
  proxyUrl?: string;
  method?: 'GET' | 'POST';
  body?: any;
  formData?: any;
  timeoutMs?: number;
}

async function serializeFormDataForHttps(
  formData: FormData
): Promise<{ contentType: string; body: Buffer }> {
  const boundary = `----ManaBotForm${crypto.randomBytes(12).toString('hex')}`;
  const chunks: Buffer[] = [];
  const escapeDisposition = (v: string) => v.replace(/["\r\n]/g, '_');

  for (const [key, value] of formData.entries()) {
    chunks.push(Buffer.from(`--${boundary}\r\n`, 'utf-8'));
    if (typeof value === 'string') {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${escapeDisposition(key)}"\r\n\r\n`, 'utf-8'));
      chunks.push(Buffer.from(value, 'utf-8'));
      chunks.push(Buffer.from('\r\n', 'utf-8'));
    } else {
      const fileObj = value as Blob & { name?: string };
      const fname = escapeDisposition(fileObj.name || 'file.bin');
      const mime = fileObj.type || 'application/octet-stream';
      const arrBuf = await fileObj.arrayBuffer();
      chunks.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${escapeDisposition(key)}"; filename="${fname}"\r\nContent-Type: ${mime}\r\n\r\n`,
          'utf-8'
        )
      );
      chunks.push(Buffer.from(arrBuf));
      chunks.push(Buffer.from('\r\n', 'utf-8'));
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf-8'));

  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(chunks),
  };
}

function formatTelegramErrorMessage(status: number, rawDesc?: string): string {
  const desc = String(rawDesc || '').trim();
  const lower = desc.toLowerCase();
  if (status === 401 || lower.includes('unauthorized')) {
    return 'توکن ربات تلگرام نامعتبر است (کد ۴۰۱). لطفاً توکن را در تنظیمات تلگرام بررسی فرمایید.';
  }
  if (lower.includes('chat not found')) {
    return 'شناسه چت یا کانال تلگرام (Chat ID) پیدا نشد. لطفاً مطمئن شوید ربات به گروه/کانال اضافه شده و Chat ID صحیح است.';
  }
  if (lower.includes('bot was kicked') || lower.includes('bot is not a member')) {
    return 'ربات از گروه یا کانال تلگرام حذف شده است یا عضو آن نیست.';
  }
  if (lower.includes('not enough rights') || lower.includes('have no rights')) {
    return 'ربات دسترسی ارسال فایل/پیام در این کانال یا گروه را ندارد (لطفاً ربات را ادمین کنید).';
  }
  if (status === 413 || lower.includes('file is too big') || lower.includes('request entity too large')) {
    return 'حجم فایل پشتیبان بیشتر از حد مجاز تلگرام (۵۰ مگابایت) است.';
  }
  if (lower.includes('too many requests')) {
    return 'تعداد درخواست‌ها به تلگرام بیش از حد مجاز است؛ لطفاً چند ثانیه دیگر دوباره تلاش فرمایید.';
  }
  return desc || 'ارسال به تلگرام با خطا مواجه شد. لطفاً تنظیمات ربات و دسترسی به چت را بررسی فرمایید.';
}

/**
 * Fallback HTTPS request using Node's native `https` module with strict IPv4 (`family: 4`)
 * and optional direct Telegram IPv4 (`149.154.167.220`) to bypass Docker Alpine `undici` IPv6 bugs and DNS poisoning.
 * Supports both JSON and multipart/form-data (`FormData`) uploads.
 */
function httpsTelegramFallback(
  urlStr: string,
  options: {
    method: string;
    body?: any;
    rawBody?: Buffer;
    contentType?: string;
    timeoutMs: number;
    directIp?: string;
  }
): Promise<{ ok: boolean; status: number; data: any }> {
  return new Promise((resolve, reject) => {
    try {
      const parsed = new URL(urlStr);
      const payloadBuf = options.rawBody
        ? options.rawBody
        : options.body
          ? Buffer.from(JSON.stringify(options.body), 'utf-8')
          : undefined;
      const headers: Record<string, string> = {
        Host: parsed.host,
        Accept: 'application/json',
        Connection: 'close',
      };
      if (payloadBuf) {
        headers['Content-Type'] = options.contentType || 'application/json';
        headers['Content-Length'] = String(payloadBuf.length);
      }

      const reqOptions: https.RequestOptions = {
        protocol: parsed.protocol,
        hostname: options.directIp || parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method: options.method,
        headers,
        family: 4, // Force IPv4 socket (avoids Docker IPv6 blackhole)
        servername: parsed.hostname, // Preserve TLS SNI even when connecting via direct IP
        timeout: options.timeoutMs,
      };

      const req = https.request(reqOptions, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          try {
            const rawText = Buffer.concat(chunks).toString('utf-8');
            const data = JSON.parse(rawText);
            const status = res.statusCode || 500;
            resolve({ ok: status >= 200 && status < 300, status, data });
          } catch (parseErr) {
            reject(parseErr);
          }
        });
      });

      req.on('timeout', () => {
        req.destroy(new Error('Telegram HTTPS fallback timeout'));
      });
      req.on('error', (err) => {
        reject(err);
      });

      if (payloadBuf) {
        req.write(payloadBuf);
      }
      req.end();
    } catch (err) {
      reject(err);
    }
  });
}

async function callTelegramApi(endpoint: string, options: TelegramCallOptions = {}) {
  const { data: dbData } = await getLatestConvergedDatabase();
  const serverSettings = dbData?.settings || {};

  const cleanToken = sanitizeTelegramBotToken(
    options.token || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN
  );
  if (!cleanToken) {
    throw new Error('توکن ربات تلگرام وارد نشده است.');
  }

  // Base API URL (supports custom reverse proxies like Cloudflare Worker)
  const rawBaseUrl = (
    options.apiUrl ||
    serverSettings?.telegramApiUrl ||
    process.env.TELEGRAM_API_URL ||
    'https://api.telegram.org'
  ).trim().replace(/\/+$/, '');
  const baseUrl = (await assertSafeOutboundUrlResolved(rawBaseUrl, { allowLocalProxy: false })).replace(/\/+$/, '');

  const proxyUrl = (options.proxyUrl || serverSettings?.telegramProxyUrl || '').trim();
  const dispatcher = await getTelegramDispatcher(proxyUrl);
  const timeoutMs = options.timeoutMs || (options.formData ? 60000 : 15000);
  const httpMethod = options.method || (options.body || options.formData ? 'POST' : 'GET');

  const url = `${baseUrl}/bot${cleanToken}/${endpoint.replace(/^\/+/, '')}`;
  const buildFetchOptions = (customDispatcher?: any) => {
    const opts: any = {
      method: httpMethod,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (customDispatcher) {
      opts.dispatcher = customDispatcher;
    }
    if (options.formData) {
      opts.body = options.formData;
    } else if (options.body) {
      opts.headers = { 'Content-Type': 'application/json' };
      opts.body = JSON.stringify(options.body);
    }
    return opts;
  };

  try {
    const response = await fetch(url, buildFetchOptions(dispatcher));
    const data = await response.json().catch(() => ({ ok: false, description: `HTTP ${response.status}` }));
    return { ok: response.ok, status: response.status, data };
  } catch (err: any) {
    // 1. If running inside Docker and proxy points to 127.0.0.1 / localhost, automatically retry via host.docker.internal
    if (proxyUrl && /(127\.0\.0\.1|localhost)/i.test(proxyUrl)) {
      try {
        const dockerHostProxy = proxyUrl.replace(/(127\.0\.0\.1|localhost)/i, 'host.docker.internal');
        const dockerDispatcher = await getTelegramDispatcher(dockerHostProxy);
        if (dockerDispatcher) {
          const retryRes = await fetch(url, buildFetchOptions(dockerDispatcher));
          const retryData = await retryRes.json().catch(() => ({ ok: false, description: `HTTP ${retryRes.status}` }));
          return { ok: retryRes.ok, status: retryRes.status, data: retryData };
        }
      } catch {
        // Continue to next fallback
      }
    }

    // 2. Fallback to Node native `https` with strict IPv4 (`family: 4`) for BOTH JSON and multipart uploads
    // This resolves the Alpine Linux Docker `undici` IPv6 Happy-Eyeballs `fetch failed` error
    if (!proxyUrl && baseUrl.startsWith('https://')) {
      let serializedMultipart: { contentType: string; body: Buffer } | null = null;
      if (options.formData instanceof FormData) {
        try {
          serializedMultipart = await serializeFormDataForHttps(options.formData);
        } catch {
          serializedMultipart = null;
        }
      }
      const canFallback = !options.formData || Boolean(serializedMultipart);
      if (canFallback) {
        try {
          return await httpsTelegramFallback(url, {
            method: httpMethod,
            body: serializedMultipart ? undefined : options.body,
            rawBody: serializedMultipart?.body,
            contentType: serializedMultipart?.contentType,
            timeoutMs,
          });
        } catch {
          // 3. Try direct official Telegram Bot API IPv4 (149.154.167.220) to bypass poisoned DNS on VPS
          if (baseUrl.includes('api.telegram.org')) {
            try {
              return await httpsTelegramFallback(url, {
                method: httpMethod,
                body: serializedMultipart ? undefined : options.body,
                rawBody: serializedMultipart?.body,
                contentType: serializedMultipart?.contentType,
                timeoutMs,
                directIp: '149.154.167.220',
              });
            } catch {
              // Continue
            }
          }
        }
      }
    }

    const causeCode = err?.cause?.code || err?.cause?.message || '';
    const isNetworkError =
      err?.name === 'TimeoutError' ||
      err?.message?.includes('timeout') ||
      err?.message?.includes('fetch failed') ||
      causeCode === 'ETIMEDOUT' ||
      causeCode === 'ECONNREFUSED' ||
      causeCode === 'ENOTFOUND' ||
      causeCode === 'UND_ERR_CONNECT_TIMEOUT';

    if (isNetworkError) {
      const detailedMsg = [
        'عدم برقراری ارتباط با سرور تلگرام (fetch failed).',
        'دسترسی مستقیم سرور به دامنه api.telegram.org به دلیل فیلترینگ دیتاسنتر یا تایم‌اوت مسدود است.',
        'راهکار پیشنهادی: در بخش «تنظیمات > تلگرام»، از «ریورس پروکسی» (مانند Cloudflare Worker) یا «پروکسی محلی سیستم» استفاده فرمایید.',
      ].join(' ');
      throw new Error(detailedMsg);
    }
    throw err;
  }
}

// 12.1 Test Bot Connection (getMe)
app.post('/api/telegram/test-connection', requireAdmin, async (req, res) => {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = (dbData?.settings || {}) as Record<string, any>;
    const rawBotToken = req.body?.botToken || serverSettings.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '';
    const botToken = sanitizeTelegramBotToken(rawBotToken);
    if (!botToken) {
      return res.status(400).json({ success: false, error: 'توکن ربات تلگرام وارد نشده است.' });
    }

    const apiUrl = req.body?.apiUrl ?? serverSettings.telegramApiUrl;
    const proxyUrl = req.body?.proxyUrl ?? serverSettings.telegramProxyUrl;

    const { ok, status, data } = await callTelegramApi('getMe', {
      token: botToken,
      apiUrl,
      proxyUrl,
    });

    if (!ok || !data.ok) {
      let desc = data.description || '';
      if (status === 401 || desc.toLowerCase().includes('unauthorized')) {
        desc = 'توکن ربات نامعتبر است (کد ۴۰۱). لطفاً توکن دریافتی از @BotFather را مجدداً بررسی فرمایید.';
      } else if (status === 404 || desc.toLowerCase().includes('not found')) {
        desc = 'آدرس یا ربات در تلگرام یافت نشد (کد ۴۰۴). لطفاً توکن را به شکل صحیح بدون کلمات اضافه وارد فرمایید.';
      }
      return res.status(400).json({
        success: false,
        error: desc || 'توکن ربات نامعتبر است. لطفاً توکن دریافتی از BotFather را بررسی نمایید.',
      });
    }

    return res.json({
      success: true,
      bot: data.result,
      message: `اتصال به ربات «${data.result.first_name}» (@${data.result.username}) با موفقیت برقرار شد.`,
    });
  } catch (err: any) {
    console.error('[Telegram API] test-connection error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'خطا در ارتباط با سرور تلگرام',
    });
  }
});

// 12.2 Test Message to Chat/Channel/Group (sendMessage)
app.post('/api/telegram/test-message', requireAdmin, async (req, res) => {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = (dbData?.settings || {}) as Record<string, any>;
    const rawBotToken = req.body?.botToken || serverSettings.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '';
    const botToken = sanitizeTelegramBotToken(rawBotToken);
    const chatId = (req.body?.chatId || serverSettings.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();
    const customText = req.body?.text;
    const apiUrl = req.body?.apiUrl ?? serverSettings.telegramApiUrl;
    const proxyUrl = req.body?.proxyUrl ?? serverSettings.telegramProxyUrl;

    if (!botToken) {
      return res.status(400).json({ success: false, error: 'توکن ربات وارد نشده است.' });
    }
    if (!chatId) {
      return res.status(400).json({ success: false, error: 'شناسه چت / گروه / کانال مقصد وارد نشده است.' });
    }

    const text = customText || [
      '🔔 <b>پیام تستی اتصال سامانه حسابداری به تلگرام</b>',
      '',
      '✅ اتصال به این چت با موفقیت تایید شد.',
      '📄 قابلیت ارسال مستقیم فایل‌های PDF فاکتور و حواله خروج انبار فعال است.',
      '',
      `🕒 زمان تست: ${new Date().toLocaleTimeString('fa-IR')}`,
    ].join('\n');

    const { ok, data } = await callTelegramApi('sendMessage', {
      token: botToken,
      apiUrl,
      proxyUrl,
      body: {
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
      },
    });

    if (!ok || !data.ok) {
      return res.status(400).json({
        success: false,
        error: data.description || 'ارسال پیام با خطا مواجه شد. اطمینان حاصل فرمایید ربات در چت/کانال عضو و ادمین باشد یا دکمه Start را زده باشید.',
      });
    }

    return res.json({
      success: true,
      message: 'پیام آزمایشی با موفقیت به تلگرام ارسال گردید.',
      result: data.result,
    });
  } catch (err: any) {
    console.error('[Telegram API] test-message error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'خطا در ارسال پیام به تلگرام',
    });
  }
});

// Helper: resolve allowed target chatId cleanly for both admin and non-admin callers
function resolveAuthorizedTelegramChatIdServer(
  dbData: any,
  serverSettings: any,
  callerIsAdmin: boolean,
  requestedChatId?: string
): string {
  const cleanRequested = String(requestedChatId || '').trim();
  const defaultChatId = String(serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();
  if (callerIsAdmin) {
    return cleanRequested || defaultChatId;
  }
  if (!cleanRequested || cleanRequested === defaultChatId) {
    return defaultChatId;
  }
  const knownChats = new Set<string>();
  if (defaultChatId) knownChats.add(defaultChatId);
  (Array.isArray(dbData?.customers) ? dbData.customers : []).forEach((c: any) => {
    const id = String(c?.telegramChatId || '').trim();
    if (id) knownChats.add(id);
  });
  (Array.isArray(dbData?.invoices) ? dbData.invoices : []).forEach((inv: any) => {
    const id = String(inv?.telegramChatId || '').trim();
    if (id) knownChats.add(id);
  });
  (Array.isArray(dbData?.purchaseInvoices) ? dbData.purchaseInvoices : []).forEach((p: any) => {
    const id = String(p?.telegramChatId || '').trim();
    if (id) knownChats.add(id);
  });
  return knownChats.has(cleanRequested) ? cleanRequested : defaultChatId;
}

function canUserSendTelegram(authUser?: AuthSessionPayload): boolean {
  if (!authUser) return false;
  if (isAdminUser(authUser)) return true;
  if (isReadOnlyRoleUser(authUser)) return false;
  const p = authUser.permissions;
  if (!p) return false;
  return Boolean(
    p.canCreateInvoice ||
      p.canSettleInvoices ||
      p.canManageCustomers ||
      p.canManageInventory ||
      p.canCreatePurchaseInvoice
  );
}

// 12.2.1 Send Text Report / Message to Chat/Channel/Group (Direct & Unfiltered)
app.post('/api/telegram/send-message', async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!canUserSendTelegram(authUser)) {
      return res.status(403).json({ success: false, error: 'شما مجوز ارسال پیام یا گزارش به تلگرام را ندارید.' });
    }
    const callerIsAdmin = isAdminUser(authUser);
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};

    const botToken = sanitizeTelegramBotToken(
      (callerIsAdmin ? req.body?.botToken : '') ||
      serverSettings?.telegramBotToken ||
      process.env.TELEGRAM_BOT_TOKEN
    );

    const chatId = resolveAuthorizedTelegramChatIdServer(
      dbData,
      serverSettings,
      callerIsAdmin,
      req.body?.chatId
    );

    const text = String(req.body?.text || '').trim();
    const parseMode = req.body?.parse_mode === 'Markdown' ? 'Markdown' : 'HTML';
    const apiUrl = callerIsAdmin ? req.body?.apiUrl : serverSettings?.telegramApiUrl;
    const proxyUrl = callerIsAdmin ? req.body?.proxyUrl : serverSettings?.telegramProxyUrl;

    if (!botToken) {
      return res.status(400).json({ success: false, error: 'توکن ربات تلگرام مشخص نشده است.' });
    }
    if (!chatId) {
      return res.status(400).json({ success: false, error: 'شناسه چت یا کانال مقصد مشخص نشده است.' });
    }
    if (!text) {
      return res.status(400).json({ success: false, error: 'متن پیام خالی است.' });
    }
    if (text.length > 4096) {
      return res.status(400).json({ success: false, error: 'طول متن پیام بیش از حد مجاز تلگرام (۴۰۹۶ کاراکتر) است.' });
    }

    let { ok, data } = await callTelegramApi('sendMessage', {
      token: botToken,
      apiUrl,
      proxyUrl,
      body: {
        chat_id: chatId,
        text,
        parse_mode: parseMode,
      },
    });

    // Fallback: If Telegram rejected due to HTML entity syntax, retry without parse_mode
    if (!ok && data?.description && data.description.includes("can't parse entities")) {
      console.warn('[Telegram API] send-message HTML entity parse error, retrying without parse_mode...');
      const fallbackRes = await callTelegramApi('sendMessage', {
        token: botToken,
        apiUrl,
        proxyUrl,
        body: {
          chat_id: chatId,
          text: text.replace(/<[^>]+>/g, ''),
        },
      });
      ok = fallbackRes.ok;
      data = fallbackRes.data;
    }

    if (!ok || !data.ok) {
      return res.status(400).json({
        success: false,
        error: data.description || 'ارسال پیام متنی به تلگرام ناموفق بود.',
      });
    }

    return res.json({
      success: true,
      message: 'گزارش متنی با موفقیت به تلگرام ارسال گردید.',
      result: data.result,
    });
  } catch (err: any) {
    console.error('[Telegram API] send-message error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'خطا در ارسال پیام متنی به تلگرام',
    });
  }
});

// 12.2.2 Helper functions and endpoints for Proforma 7-day Follow-up Reminders
function toPersianDigitsServer(n: any): string {
  if (n === null || n === undefined) return '';
  const fa = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(n).replace(/\d/g, (w) => fa[Number(w)]);
}

function formatPriceServer(price: number | string): string {
  const num = Number(price) || 0;
  return num.toLocaleString('en-US');
}

function toEnglishDigitsServer(str: string): string {
  if (!str) return '';
  const fa = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  const ar = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  let res = String(str);
  for (let i = 0; i < 10; i++) {
    res = res.replace(new RegExp(fa[i], 'g'), String(i)).replace(new RegExp(ar[i], 'g'), String(i));
  }
  return res;
}

function jalaliToGregorianServer(jy: number, jm: number, jd: number): [number, number, number] {
  let gy: number, gm: number, gd: number, days: number;
  jy += 1595;
  days = -355668 + (365 * jy) + (Math.floor(jy / 33) * 8) + Math.floor(((jy % 33) + 3) / 4) + jd + ((jm < 7) ? (jm - 1) * 31 : ((jm - 7) * 30) + 186);
  gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  gd = days + 1;
  const sal_a = [0, 31, ((gy % 4 === 0 && gy % 100 !== 0) || (gy % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  for (gm = 0; gm < 13 && gd > sal_a[gm]; gm++) gd -= sal_a[gm];
  return [gy, gm, gd];
}

function calculateInvoiceDaysAgeServer(inv: any): number {
  const now = new Date();
  if (inv.date) {
    try {
      const clean = toEnglishDigitsServer(inv.date).replace(/[^\d/]/g, '').trim();
      const parts = clean.split('/').map(Number);
      if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
        let jy = parts[0];
        if (jy < 100) jy += 1400; // پشتیبانی از سال‌های دورقمی شمسی مانند ۰۳ یا ۰۴
        const [gy, gm, gd] = jalaliToGregorianServer(jy, parts[1], parts[2]);
        const d = new Date(gy, gm - 1, gd);
        const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const invMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const diffDays = Math.round((todayMidnight - invMidnight) / (1000 * 60 * 60 * 24));
        if (diffDays >= 0) return diffDays;
      }
    } catch {}
  }
  if (inv.createdAt) {
    const c = new Date(inv.createdAt);
    if (!isNaN(c.getTime())) {
      const diffMs = now.getTime() - c.getTime();
      return Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
    }
  }
  return 0;
}

async function checkAndSendServerProformaReminders(overrides?: {
  botToken?: string;
  chatId?: string;
}): Promise<{
  checkedCount: number;
  dueCount: number;
  sentCount: number;
  sentInvoiceNumbers: string[];
  errors: string[];
}> {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};
    const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];

    const isManualTest = Boolean(overrides?.botToken && overrides?.chatId);
    const isEnabled = isManualTest || (Boolean(serverSettings?.telegramBotEnabled) && serverSettings?.telegramAutoSendProformaReminder !== false);
    const botToken = sanitizeTelegramBotToken(overrides?.botToken || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '');
    const defaultChatId = (overrides?.chatId || serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();

    if (!isEnabled || !botToken || !defaultChatId) {
      return {
        checkedCount: 0,
        dueCount: 0,
        sentCount: 0,
        sentInvoiceNumbers: [],
        errors: [!isEnabled ? 'قابلیت ارسال خودکار هشدار تلگرام غیرفعال است' : 'تنظیمات ربات تلگرام ناقص است (توکن یا شناسه چت وارد نشده است)'],
      };
    }

    const activeProformas = invoices.filter(
      (inv: any) =>
        (inv.isProforma === true || inv.isProforma === 'true') &&
        !inv.convertedAt &&
        !inv.isDeleted &&
        inv.deleted !== true
    );
    const sentInvoiceNumbers: string[] = [];
    const sentUpdates: Array<{ invoiceId?: string; invoiceNumber?: string; sentAt: string }> = [];
    const errors: string[] = [];
    let dueCount = 0;

    for (const inv of activeProformas) {
      const days = calculateInvoiceDaysAgeServer(inv);
      if (days >= 7) {
        dueCount++;
        // اگر هنوز هشداری برای این پیش‌فاکتور ارسال نشده باشد (یا در حالت تست دستی توسط کاربر باشد)
        if (!inv.proformaReminderSentAt || isManualTest) {
          // پیام هشدار پیگیری مستقیماً به کانال یا حساب تلگرام مدیریت/فروشگاه ارسال می‌شود
          const targetChatId = defaultChatId;

          const store = serverSettings.storeName || 'سامانه حسابداری و بازرگانی';
          const currency = serverSettings.currency || 'تومان';
          const usersList = Array.isArray(dbData?.users) ? dbData.users : [];
          const matchedCreator = usersList.find((u: any) =>
            (inv.createdById && u?.id === inv.createdById) ||
            (inv.createdByUsername && String(u?.username || '').toLowerCase() === String(inv.createdByUsername).toLowerCase())
          );
          const creatorName = String(
            inv.createdByName || matchedCreator?.fullName || matchedCreator?.name || matchedCreator?.username || ''
          ).trim();

          const itemsSummary: string[] = [];
          if (Array.isArray(inv.items) && inv.items.length > 0) {
            itemsSummary.push(`📦 <b>اقلام پیش‌فاکتور (${toPersianDigitsServer(inv.items.length)} قلم):</b>`);
            inv.items.slice(0, 10).forEach((item: any, idx: number) => {
              const num = toPersianDigitsServer(idx + 1);
              const name = escapeTelegramHtml(item.productName || item.name || 'کالای بدون عنوان');
              const qty = toPersianDigitsServer(item.quantity);
              const unit = item.unit ? ` ${escapeTelegramHtml(item.unit)}` : '';
              itemsSummary.push(`  ▫️ ${num}. ${name}: ${qty}${unit}`);
            });
            if (inv.items.length > 10) {
              itemsSummary.push(`  ▫️ <i>... و ${toPersianDigitsServer(inv.items.length - 10)} قلم دیگر</i>`);
            }
          }

          const messageLines = [
            `⚠️ <b>هشدار پیگیری پیش‌فاکتور (گذشت ${toPersianDigitsServer(days)} روز)</b>`,
            `━━━━━━━━━━━━━━━━━━━━`,
            `📋 <b>پیش‌فاکتور شماره:</b> <code>#${escapeTelegramHtml(toPersianDigitsServer(inv.invoiceNumber))}</code>`,
            `👤 <b>مشتری / طرف حساب:</b> <b>${escapeTelegramHtml(inv.customerName)}</b>`,
            inv.customerPhone ? `📞 <b>شماره تماس:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(inv.customerPhone))}</code>` : '',
            creatorName ? `👨‍💼 <b>ثبت‌کننده پیش‌فاکتور:</b> <b>${escapeTelegramHtml(creatorName)}</b>` : '',
            `📅 <b>تاریخ صدور:</b> ${escapeTelegramHtml(toPersianDigitsServer(inv.date))} (<b>${toPersianDigitsServer(days)} روز گذشته</b>)`,
            `💰 <b>مبلغ کل:</b> <b>${toPersianDigitsServer(formatPriceServer(inv.finalTotal))} ${escapeTelegramHtml(currency)}</b>`,
            ...(itemsSummary.length > 0 ? itemsSummary : [`📦 تعداد اقلام: ${toPersianDigitsServer(inv.items?.length || 0)} قلم`]),
            `━━━━━━━━━━━━━━━━━━━━`,
            `🔔 <b>اقدام لازم:</b>`,
            `بیش از ۷ روز از صدور این پیش‌فاکتور سپری شده است. لطفاً جهت پیگیری سفارش با خریدار تماس حاصل نموده تا در صورت تایید نهایی، به <b>فاکتور فروش</b> تبدیل شود.`,
            store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
          ].filter(Boolean);

          const messageText = messageLines.join('\n');

          try {
            const { ok, data } = await callTelegramApi('sendMessage', {
              token: botToken,
              body: {
                chat_id: targetChatId,
                text: messageText,
                parse_mode: 'HTML',
              },
            });
            if (ok && data.ok) {
              sentUpdates.push({
                invoiceId: inv.id,
                invoiceNumber: inv.invoiceNumber,
                sentAt: new Date().toISOString(),
              });
              sentInvoiceNumbers.push(inv.invoiceNumber);
              console.log(`[Proforma Reminder] Sent 7-day follow-up alert for proforma #${inv.invoiceNumber} (${days} days) to Telegram (${targetChatId}).`);
            } else {
              errors.push(`پیش‌فاکتور #${inv.invoiceNumber}: ${data.description || 'خطا در ارسال'}`);
            }
          } catch (err: any) {
            errors.push(`پیش‌فاکتور #${inv.invoiceNumber}: ${err?.message || 'خطا در ارتباط با تلگرام'}`);
          }
        }
      }
    }

    if (sentUpdates.length > 0) {
      await enqueueDbWrite(async () => {
        const { data: latestDb } = await getLatestConvergedDatabase(true);
        const currentInvoices = Array.isArray(latestDb?.invoices) ? [...latestDb.invoices] : [];
        let anyUpdated = false;

        for (const upd of sentUpdates) {
          const idx = currentInvoices.findIndex(
            (inv: any) =>
              inv &&
              !inv.isDeleted &&
              inv.deleted !== true &&
              ((upd.invoiceId && inv.id === upd.invoiceId) ||
                (!upd.invoiceId && upd.invoiceNumber && inv.invoiceNumber === upd.invoiceNumber))
          );
          if (idx >= 0) {
            currentInvoices[idx] = {
              ...currentInvoices[idx],
              proformaReminderSentAt: upd.sentAt,
            };
            anyUpdated = true;
          }
        }

        if (!anyUpdated) return;
        const nextDb = {
          ...latestDb,
          invoices: currentInvoices,
          updatedAt: new Date().toISOString(),
        };
        await writeDatabaseAsync(nextDb, true, true);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(nextDb);
          } catch (pgErr: any) {
            console.warn('[Postgres Proforma Reminder Sync Notice]:', pgErr?.message);
          }
        }
      });
    }

    return {
      checkedCount: activeProformas.length,
      dueCount,
      sentCount: sentInvoiceNumbers.length,
      sentInvoiceNumbers,
      errors,
    };
  } catch (err: any) {
    console.error('[Proforma Reminder] Error running check:', err);
    return {
      checkedCount: 0,
      dueCount: 0,
      sentCount: 0,
      sentInvoiceNumbers: [],
      errors: [err?.message || 'خطای سرور'],
    };
  }
}

// Check proforma reminders endpoint
app.post('/api/telegram/check-proforma-reminders', requireAdmin, async (req, res) => {
  try {
    const customBotToken = req.body?.botToken;
    const customChatId = req.body?.chatId;
    const result = await checkAndSendServerProformaReminders({
      botToken: customBotToken,
      chatId: customChatId,
    });
    if (result.errors.length > 0 && result.sentCount === 0) {
      return res.json({
        success: false,
        result,
        error: result.errors.join(' | '),
      });
    }
    return res.json({
      success: true,
      result,
      message: result.sentCount > 0
        ? `پیام هشدار برای ${toPersianDigitsServer(result.sentCount)} پیش‌فاکتور نیازمند پیگیری با موفقیت به تلگرام ارسال شد.`
        : result.dueCount > 0
        ? `تمام پیش‌فاکتورهای نیازمند پیگیری قبلاً هشدار تلگرام دریافت کرده‌اند.`
        : `بررسی انجام شد (${toPersianDigitsServer(result.checkedCount)} پیش‌فاکتور فعال): هیچ پیش‌فاکتوری با بیش از ۷ روز تاخیر یافت نشد.`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطای سرور' });
  }
});

// Proforma reminders status endpoint
app.get('/api/telegram/proforma-reminders-status', requireAdmin, async (req, res) => {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
    const activeProformas = invoices.filter(
      (inv: any) =>
        (inv.isProforma === true || inv.isProforma === 'true') &&
        !inv.convertedAt &&
        !inv.isDeleted &&
        inv.deleted !== true
    );

    const dueList = activeProformas
      .map((inv: any) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customerName,
        customerPhone: inv.customerPhone,
        date: inv.date,
        finalTotal: inv.finalTotal,
        daysPassed: calculateInvoiceDaysAgeServer(inv),
        reminderSentAt: inv.proformaReminderSentAt,
      }))
      .filter((item: any) => item.daysPassed >= 7);

    return res.json({
      success: true,
      totalActiveProformas: activeProformas.length,
      dueCount: dueList.length,
      dueList,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطای سرور' });
  }
});

// Run background proforma reminder check periodically (every 30 mins) & 10 seconds after startup
const proformaStartupTimer = setTimeout(() => {
  checkAndSendServerProformaReminders().catch((e) => console.warn('[Proforma Reminder] Initial check error:', e));
}, 10000);
proformaStartupTimer.unref();
const proformaInterval = setInterval(() => {
  checkAndSendServerProformaReminders().catch((e) => console.warn('[Proforma Reminder] Interval check error:', e));
}, 30 * 60 * 1000);
proformaInterval.unref();

// 12.2.3 Customer Negotiation Notes & Next Call Reminder (یادآوری تماس با مشتری در تلگرام در زمان فرا رسیدن موعد)
function normalizeJalaliDateServer(raw?: string | null): string {
  if (!raw) return '';
  const clean = toEnglishDigitsServer(String(raw)).replace(/[^\d/]/g, '').trim();
  const parts = clean.split('/').map(Number);
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    let jy = parts[0];
    if (jy < 100) jy += 1400;
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    return `${jy}/${pad(parts[1])}/${pad(parts[2])}`;
  }
  return clean;
}

async function checkAndSendCustomerFollowUpReminders(overrides?: {
  botToken?: string;
  chatId?: string;
  customerId?: string;
  noteId?: string;
  forceSend?: boolean;
}): Promise<{
  checkedCount: number;
  dueCount: number;
  sentCount: number;
  sentCustomerNames: string[];
  errors: string[];
}> {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};
    const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];

    const isManualForce = Boolean(overrides?.forceSend);
    const isEnabled = isManualForce || Boolean(serverSettings?.telegramBotEnabled);
    const botToken = sanitizeTelegramBotToken(overrides?.botToken || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '');
    const targetChatId = (overrides?.chatId || serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();

    if (!isEnabled || !botToken || !targetChatId) {
      return {
        checkedCount: 0,
        dueCount: 0,
        sentCount: 0,
        sentCustomerNames: [],
        errors: [
          !isEnabled
            ? 'ربات تلگرام در تنظیمات سیستم غیرفعال است.'
            : 'تنظیمات ربات تلگرام ناقص است (توکن ربات یا شناسه چت در تنظیمات وارد نشده است).',
        ],
      };
    }

    const todayJalali = getTehranJalaliDateTime().dateOnly;
    const sentCustomerNames: string[] = [];
    const sentUpdates: Array<{
      customerId?: string;
      customerName?: string;
      noteId?: string;
      noteIndex: number;
      custDueDate?: string;
      sentAt: string;
    }> = [];
    const errors: string[] = [];
    let dueCount = 0;

    const targetCustomers = overrides?.customerId
      ? customers.filter((c: any) => c.id === overrides.customerId)
      : customers;

    for (const cust of targetCustomers) {
      const followUps = Array.isArray(cust.followUps) ? cust.followUps : [];

      // Find the relevant follow-up note
      let targetNote = overrides?.noteId
        ? followUps.find((fn: any) => fn.id === overrides.noteId)
        : followUps.find(
            (fn: any) =>
              !fn.isCompleted &&
              fn.nextFollowUpDate &&
              normalizeJalaliDateServer(fn.nextFollowUpDate) <= todayJalali
          );

      const custDueDate = normalizeJalaliDateServer(
        targetNote?.nextFollowUpDate || cust.nextFollowUpDate
      );

      if (!custDueDate && !isManualForce) {
        continue;
      }

      const isDue = isManualForce || (Boolean(custDueDate) && custDueDate <= todayJalali);
      if (!isDue) {
        continue;
      }

      dueCount++;

      // Check if already notified for this due date unless forceSend is requested
      const alreadySentForNote = Boolean(targetNote?.telegramReminderSentAt);
      const alreadySentForCustomerDate =
        Boolean(custDueDate) &&
        normalizeJalaliDateServer(cust.lastTelegramReminderForDate) === custDueDate;

      if (!isManualForce && (alreadySentForNote || alreadySentForCustomerDate)) {
        continue;
      }

      if (!targetNote && followUps.length > 0) {
        targetNote = followUps[0];
      }

      const store = serverSettings.storeName || 'سامانه حسابداری و بازرگانی';
      const noteText = targetNote?.note || cust.notes || 'یادآوری تماس و پیگیری وضعیت سفارش مشتری';
      const noteDate = targetNote?.date || cust.createdAt || todayJalali;
      const createdBy = targetNote?.createdBy || 'مدیریت';
      const dueLabel = custDueDate || todayJalali;
      const isTodayDue = dueLabel === todayJalali;

      const messageLines = [
        `🔔 <b>یادآوری تماس با مشتری (موعد پیگیری مذاکره)</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `👤 <b>نام مشتری / طرف‌حساب:</b> <b>${escapeTelegramHtml(cust.name)}</b>${cust.customerType === 'colleague' ? ' (همکار / عمده)' : ''}`,
        cust.phone ? `📞 <b>شماره تماس:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(cust.phone))}</code>` : '',
        `📅 <b>تاریخ یادآور تماس:</b> <b>${escapeTelegramHtml(toPersianDigitsServer(dueLabel))}</b>${isTodayDue ? ' (موعد امروز)' : ''}`,
        `📝 <b>متن یادداشت مذاکره:</b>`,
        `<i>«${escapeTelegramHtml(noteText)}»</i>`,
        `🗓️ <b>تاریخ ثبت مذاکره:</b> ${escapeTelegramHtml(toPersianDigitsServer(noteDate))}`,
        createdBy ? `👨‍💼 <b>ثبت‌کننده:</b> ${escapeTelegramHtml(createdBy)}` : '',
        `━━━━━━━━━━━━━━━━━━━━`,
        `📌 <b>اقدام لازم:</b> زمان یادآوری تماس با <b>${escapeTelegramHtml(cust.name)}</b> فرا رسیده است. لطفاً جهت پیگیری مذاکرات و هماهنگی سفارش با مشتری تماس حاصل فرمایید.`,
        store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
      ].filter(Boolean);

      const messageText = messageLines.join('\n');

      try {
        const { ok, data } = await callTelegramApi('sendMessage', {
          token: botToken,
          body: {
            chat_id: targetChatId,
            text: messageText,
            parse_mode: 'HTML',
          },
        });
        if (ok && data.ok) {
          sentUpdates.push({
            customerId: cust.id,
            customerName: cust.name,
            noteId: targetNote?.id,
            noteIndex: targetNote ? followUps.indexOf(targetNote) : -1,
            custDueDate: custDueDate || undefined,
            sentAt: new Date().toISOString(),
          });
          sentCustomerNames.push(cust.name);
          console.log(`[Follow-Up Reminder] Sent Telegram call reminder for customer "${cust.name}" (due: ${dueLabel}).`);
        } else {
          errors.push(`مشتری «${cust.name}»: ${data.description || 'خطا در ارسال به تلگرام'}`);
        }
      } catch (err: any) {
        errors.push(`مشتری «${cust.name}»: ${err?.message || 'خطا در ارتباط با تلگرام'}`);
      }
    }

    if (sentUpdates.length > 0) {
      await enqueueDbWrite(async () => {
        const { data: latestDb } = await getLatestConvergedDatabase(true);
        const currentCustomers = Array.isArray(latestDb?.customers) ? [...latestDb.customers] : [];
        let anyUpdated = false;

        for (const upd of sentUpdates) {
          const custIdx = currentCustomers.findIndex(
            (c: any) =>
              c &&
              ((upd.customerId && c.id === upd.customerId) ||
                (!upd.customerId && upd.customerName && c.name === upd.customerName))
          );
          if (custIdx < 0) continue;

          const existingCust = currentCustomers[custIdx];
          const updatedCust: any = { ...existingCust };
          if (upd.custDueDate) {
            updatedCust.lastTelegramReminderForDate = upd.custDueDate;
          }
          if (Array.isArray(existingCust.followUps) && (upd.noteId || upd.noteIndex >= 0)) {
            updatedCust.followUps = existingCust.followUps.map((fn: any, idx: number) => {
              const matches = upd.noteId ? fn?.id === upd.noteId : idx === upd.noteIndex;
              return matches && fn ? { ...fn, telegramReminderSentAt: upd.sentAt } : fn;
            });
          }
          currentCustomers[custIdx] = updatedCust;
          anyUpdated = true;
        }

        if (!anyUpdated) return;
        const nextDb = {
          ...latestDb,
          customers: currentCustomers,
          updatedAt: new Date().toISOString(),
        };
        await writeDatabaseAsync(nextDb, true, true);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(nextDb);
          } catch (pgErr: any) {
            console.warn('[Postgres Follow-Up Reminder Sync Notice]:', pgErr?.message);
          }
        }
      });
    }

    return {
      checkedCount: targetCustomers.length,
      dueCount,
      sentCount: sentCustomerNames.length,
      sentCustomerNames,
      errors,
    };
  } catch (err: any) {
    console.error('[Follow-Up Reminder] Error running check:', err);
    return {
      checkedCount: 0,
      dueCount: 0,
      sentCount: 0,
      sentCustomerNames: [],
      errors: [err?.message || 'خطای سرور در بررسی یادآورهای تماس'],
    };
  }
}

app.post('/api/telegram/check-followup-reminders', async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    const callerIsAdmin = isAdminUser(authUser);
    if (isReadOnlyRoleUser(authUser) || authUser?.role === 'warehouse' || (!callerIsAdmin && !authUser?.permissions?.canManageCustomers)) {
      return res.status(403).json({
        success: false,
        error: 'فقط مدیر سیستم یا مسئول بخش مشتریان مجاز به ارسال یادآور پیگیری مشتری است.',
      });
    }
    const result = await checkAndSendCustomerFollowUpReminders({
      botToken: callerIsAdmin ? req.body?.botToken : undefined,
      chatId: callerIsAdmin ? req.body?.chatId : undefined,
      customerId: req.body?.customerId,
      noteId: req.body?.noteId,
      forceSend: Boolean(req.body?.forceSend),
    });

    if (result.errors.length > 0 && result.sentCount === 0) {
      return res.json({
        success: false,
        result,
        error: result.errors.join(' | '),
      });
    }

    return res.json({
      success: true,
      result,
      message:
        result.sentCount > 0
          ? `پیام یادآوری تماس برای ${toPersianDigitsServer(result.sentCount)} مشتری (${result.sentCustomerNames.join('، ')}) با موفقیت به تلگرام ارسال شد.`
          : result.dueCount > 0
          ? 'پیام یادآوری تماس برای موعدهای امروز قبلاً به تلگرام ارسال شده است.'
          : 'هیچ یادآور تماسی که موعد آن فرا رسیده باشد یافت نشد.',
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطای سرور' });
  }
});

// Run background customer follow-up reminder check periodically (every 15 mins) & 12 seconds after startup
const followUpStartupTimer = setTimeout(() => {
  checkAndSendCustomerFollowUpReminders().catch((e) => console.warn('[Follow-Up Reminder] Initial check error:', e));
}, 12000);
followUpStartupTimer.unref();
const followUpInterval = setInterval(() => {
  checkAndSendCustomerFollowUpReminders().catch((e) => console.warn('[Follow-Up Reminder] Interval check error:', e));
}, 15 * 60 * 1000);
followUpInterval.unref();

// 12.2.4 Receivable & Payable Cheque 7-Day Advance Telegram Reminders (یادآوری یک هفته قبل از سررسید چک‌ها)
let chequeReminderDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let isChequeReminderCheckRunning = false;

function scheduleServerChequeReminderCheck() {
  if (chequeReminderDebounceTimer) {
    clearTimeout(chequeReminderDebounceTimer);
  }
  chequeReminderDebounceTimer = setTimeout(() => {
    chequeReminderDebounceTimer = null;
    checkAndSendServerChequeReminders().catch((e) =>
      console.warn('[Cheque Reminder] Debounced check error:', e)
    );
  }, 2500);
}

function calculateDaysUntilJalaliDueServer(dueDateRaw?: string | null, todayJalaliOverride?: string): number | null {
  const normDue = normalizeJalaliDateServer(dueDateRaw);
  if (!normDue) return null;
  const dueParts = normDue.split('/').map(Number);
  if (dueParts.length !== 3 || !dueParts[0] || !dueParts[1] || !dueParts[2]) return null;

  const todayStr = todayJalaliOverride || getTehranJalaliDateTime().dateOnly;
  const todayParts = normalizeJalaliDateServer(todayStr).split('/').map(Number);
  if (todayParts.length !== 3 || !todayParts[0] || !todayParts[1] || !todayParts[2]) return null;

  try {
    const [dgy, dgm, dgd] = jalaliToGregorianServer(dueParts[0], dueParts[1], dueParts[2]);
    const [tgy, tgm, tgd] = jalaliToGregorianServer(todayParts[0], todayParts[1], todayParts[2]);
    const dueUtc = Date.UTC(dgy, dgm - 1, dgd);
    const todayUtc = Date.UTC(tgy, tgm - 1, tgd);
    if (!Number.isFinite(dueUtc) || !Number.isFinite(todayUtc)) return null;
    return Math.round((dueUtc - todayUtc) / (1000 * 60 * 60 * 24));
  } catch {
    return null;
  }
}

interface ChequeReminderCandidate {
  kind: 'invoice' | 'purchase' | 'transaction';
  direction: 'receivable' | 'payable';
  record: any;
  chequeNumber: string;
  dueDate: string;
  daysRemaining: number;
  amount: number;
  counterpartyName: string;
  counterpartyPhone?: string;
  accountHolder?: string;
  sourceLabel: string;
  registrarName?: string;
  notes?: string;
}

function collectActiveChequesForReminder(
  dbData: any,
  todayJalali: string
): ChequeReminderCandidate[] {
  const candidates: ChequeReminderCandidate[] = [];
  const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
  const purchases = Array.isArray(dbData?.purchaseInvoices) ? dbData.purchaseInvoices : [];
  const transactions = Array.isArray(dbData?.customerTransactions) ? dbData.customerTransactions : [];
  const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
  const usersList = Array.isArray(dbData?.users) ? dbData.users : [];

  const userMap = new Map<string, any>();
  usersList.forEach((u: any) => {
    if (u?.id) userMap.set(u.id, u);
  });

  const resolveRecordRegistrar = (rec: any): string => {
    const direct = String(rec?.createdByName || rec?.recordedBy || '').trim();
    if (direct) return direct;
    const matched = rec?.createdById ? userMap.get(rec.createdById) : null;
    return String(matched?.fullName || matched?.name || matched?.username || '').trim();
  };

  const customerMap = new Map<string, any>();
  customers.forEach((c: any) => {
    if (c?.id) customerMap.set(c.id, c);
  });

  const invoiceChequeKeys = new Set<string>();

  // 1. Sales Invoices -> Receivable Cheques (چک‌های دریافتی بابت فاکتور فروش)
  for (const inv of invoices) {
    if (!inv || inv.isProforma === true || inv.isProforma === 'true') continue;
    if (inv.isDeleted || inv.deleted === true) continue;
    if (inv.paymentStatus === 'unpaid') continue;
    if (inv.paymentMethod !== 'cheque' && !inv.chequeNumber) continue;

    const dueDate = normalizeJalaliDateServer(inv.chequeDueDate);
    const daysRemaining = calculateDaysUntilJalaliDueServer(dueDate, todayJalali);
    if (!dueDate || daysRemaining === null) continue;

    const chequeNumber = String(inv.chequeNumber || '').trim();
    const cust = inv.customerId ? customerMap.get(inv.customerId) : null;
    if (inv.id) {
      invoiceChequeKeys.add(`${inv.id}::${dueDate}::${toEnglishDigitsServer(chequeNumber)}`);
    }

    candidates.push({
      kind: 'invoice',
      direction: 'receivable',
      record: inv,
      chequeNumber,
      dueDate,
      daysRemaining,
      amount: Number(inv.paidAmount) > 0 ? Number(inv.paidAmount) : Number(inv.finalTotal) || 0,
      counterpartyName: inv.customerName || cust?.name || 'مشتری',
      counterpartyPhone: inv.customerPhone || cust?.phone || '',
      accountHolder: inv.chequeName || '',
      sourceLabel: `فاکتور فروش #${inv.invoiceNumber || inv.id}`,
      registrarName: resolveRecordRegistrar(inv),
      notes: inv.notes || '',
    });
  }

  // 2. Purchase Invoices -> Payable Cheques (چک‌های پرداختی بابت فاکتور خرید)
  for (const pur of purchases) {
    if (!pur || pur.isDeleted || pur.deleted === true) continue;
    if (pur.paymentStatus === 'unpaid') continue;
    if (pur.paymentMethod !== 'cheque' && !pur.chequeNumber) continue;

    const dueDate = normalizeJalaliDateServer(pur.chequeDueDate);
    const daysRemaining = calculateDaysUntilJalaliDueServer(dueDate, todayJalali);
    if (!dueDate || daysRemaining === null) continue;

    candidates.push({
      kind: 'purchase',
      direction: 'payable',
      record: pur,
      chequeNumber: String(pur.chequeNumber || '').trim(),
      dueDate,
      daysRemaining,
      amount: Number(pur.paidAmount) > 0 ? Number(pur.paidAmount) : Number(pur.finalTotal) || 0,
      counterpartyName: pur.supplierName || 'تامین‌کننده',
      counterpartyPhone: pur.supplierPhone || '',
      accountHolder: pur.chequeName || '',
      sourceLabel: `فاکتور خرید #${pur.invoiceNumber || pur.id}`,
      registrarName: resolveRecordRegistrar(pur),
      notes: pur.notes || '',
    });
  }

  // 3. Customer Ledger Transactions -> Deposit (Receivable) or Debt/Payable (چک دریافتی یا پرداختی دفتر طرف‌حساب)
  for (const tx of transactions) {
    if (!tx || tx.isDeleted || tx.deleted === true) continue;
    if (tx.paymentMethod !== 'cheque' && !tx.chequeDueDate) continue;

    const dueDate = normalizeJalaliDateServer(tx.chequeDueDate);
    const daysRemaining = calculateDaysUntilJalaliDueServer(dueDate, todayJalali);
    if (!dueDate || daysRemaining === null) continue;

    const chequeNumber = String(tx.trackingNumber || tx.chequeNumber || '').trim();
    if (
      tx.invoiceId &&
      invoiceChequeKeys.has(`${tx.invoiceId}::${dueDate}::${toEnglishDigitsServer(chequeNumber)}`)
    ) {
      continue;
    }

    const cust = tx.customerId ? customerMap.get(tx.customerId) : null;
    const isPayable = tx.type === 'debt';

    candidates.push({
      kind: 'transaction',
      direction: isPayable ? 'payable' : 'receivable',
      record: tx,
      chequeNumber,
      dueDate,
      daysRemaining,
      amount: Number(tx.amount) || 0,
      counterpartyName: tx.customerName || cust?.name || 'طرف حساب',
      counterpartyPhone: cust?.phone || '',
      accountHolder: tx.bankName || '',
      sourceLabel: tx.title || (isPayable ? 'چک پرداختی دفتر حساب' : 'چک دریافتی دفتر حساب'),
      registrarName: resolveRecordRegistrar(tx),
      notes: tx.notes || '',
    });
  }

  return candidates;
}

async function checkAndSendServerChequeReminders(overrides?: {
  botToken?: string;
  chatId?: string;
  forceSend?: boolean;
}): Promise<{
  checkedCount: number;
  upcomingCount: number;
  receivableDueCount: number;
  payableDueCount: number;
  sentCount: number;
  sentCheques: Array<{ direction: 'receivable' | 'payable'; chequeNumber: string; dueDate: string; counterparty: string }>;
  errors: string[];
}> {
  if (isChequeReminderCheckRunning) {
    return {
      checkedCount: 0,
      upcomingCount: 0,
      receivableDueCount: 0,
      payableDueCount: 0,
      sentCount: 0,
      sentCheques: [],
      errors: [],
    };
  }

  isChequeReminderCheckRunning = true;
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};

    const isManualForce = Boolean(overrides?.forceSend);
    const isManualCheck = Boolean(overrides?.botToken && overrides?.chatId) || isManualForce;
    const isEnabled =
      isManualCheck ||
      (Boolean(serverSettings?.telegramBotEnabled) && serverSettings?.telegramAutoSendChequeReminder !== false);
    const botToken = sanitizeTelegramBotToken(
      overrides?.botToken || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || ''
    );
    const targetChatId = String(
      overrides?.chatId || serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || ''
    ).trim();

    if (!isEnabled || !botToken || !targetChatId) {
      return {
        checkedCount: 0,
        upcomingCount: 0,
        receivableDueCount: 0,
        payableDueCount: 0,
        sentCount: 0,
        sentCheques: [],
        errors: [
          !isEnabled
            ? 'یادآوری خودکار چک در تنظیمات تلگرام غیرفعال است.'
            : 'تنظیمات ربات تلگرام ناقص است (توکن ربات یا شناسه چت وارد نشده است).',
        ],
      };
    }

    const todayJalali = getTehranJalaliDateTime().dateOnly;
    const allCheques = collectActiveChequesForReminder(dbData, todayJalali);
    const upcomingCheques = allCheques.filter((c) => c.daysRemaining >= 0 && c.daysRemaining <= 7);

    const receivableDueCount = upcomingCheques.filter((c) => c.direction === 'receivable').length;
    const payableDueCount = upcomingCheques.filter((c) => c.direction === 'payable').length;

    const sentCheques: Array<{
      direction: 'receivable' | 'payable';
      chequeNumber: string;
      dueDate: string;
      counterparty: string;
    }> = [];
    const sentUpdates: Array<{
      kind: 'invoice' | 'purchase' | 'transaction';
      recordId?: string;
      invoiceNumber?: string;
      chequeNumber: string;
      dueDate: string;
      sentAt: string;
    }> = [];
    const errors: string[] = [];

    const store = serverSettings.storeName || 'سامانه حسابداری و انبارداری';
    const currency = serverSettings.currency || 'تومان';

    for (const item of upcomingCheques) {
      const alreadySentForDate = normalizeJalaliDateServer(item.record?.chequeReminderSentForDate);
      if (!isManualForce && alreadySentForDate === item.dueDate) {
        continue;
      }

      const isPayable = item.direction === 'payable';
      const directionBadge = isPayable ? '📤 چک پرداختی (تعهد مالی)' : '📥 چک دریافتی (وصولی)';
      const headerLine = isPayable
        ? `🔴 <b>یادآوری سررسید چک پرداختی</b>`
        : `🟢 <b>یادآوری سررسید چک دریافتی</b>`;

      const countdownLabel =
        item.daysRemaining === 0
          ? 'موعد سررسید امروز است!'
          : item.daysRemaining === 7
          ? 'دقیقاً ۷ روز (یک هفته) تا سررسید'
          : `${toPersianDigitsServer(item.daysRemaining)} روز مانده تا سررسید`;

      const actionHint = isPayable
        ? 'لطفاً جهت تامین موجودی حساب بانکی و جلوگیری از برگشت چک اقدام فرمایید.'
        : 'لطفاً جهت یادآوری به صادرکننده و پیگیری وصول چک در موعد مقرر اقدام فرمایید.';

      const messageLines = [
        headerLine,
        `━━━━━━━━━━━━━━━━━━━━`,
        `🏷️ <b>نوع چک:</b> ${directionBadge}`,
        `⏳ <b>وضعیت موعد:</b> <b>${countdownLabel}</b>`,
        `📅 <b>تاریخ سررسید:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(item.dueDate))}</code>`,
        item.chequeNumber
          ? `🧾 <b>شماره چک / صیاد:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(item.chequeNumber))}</code>`
          : '',
        `💰 <b>مبلغ چک:</b> <b>${toPersianDigitsServer(formatPriceServer(item.amount))} ${escapeTelegramHtml(currency)}</b>`,
        `👤 <b>${isPayable ? 'در وجه / تامین‌کننده' : 'صادرکننده / مشتری'}:</b> <b>${escapeTelegramHtml(item.counterpartyName)}</b>`,
        item.counterpartyPhone
          ? `📞 <b>تلفن:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(item.counterpartyPhone))}</code>`
          : '',
        item.accountHolder
          ? `🏦 <b>بانک / صاحب حساب:</b> ${escapeTelegramHtml(item.accountHolder)}`
          : '',
        `📄 <b>مستند ثبت:</b> ${escapeTelegramHtml(item.sourceLabel)}`,
        item.registrarName ? `👨‍💼 <b>ثبت‌کننده:</b> <b>${escapeTelegramHtml(item.registrarName)}</b>` : '',
        item.notes ? `📝 <b>توضیحات:</b> <i>${escapeTelegramHtml(item.notes)}</i>` : '',
        `━━━━━━━━━━━━━━━━━━━━`,
        `🔔 <b>توصیه:</b> ${actionHint}`,
        store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
      ].filter(Boolean);

      try {
        const { ok, data } = await callTelegramApi('sendMessage', {
          token: botToken,
          body: {
            chat_id: targetChatId,
            text: messageLines.join('\n'),
            parse_mode: 'HTML',
          },
        });

        if (ok && data.ok) {
          sentUpdates.push({
            kind: item.kind,
            recordId: item.record?.id,
            invoiceNumber: item.record?.invoiceNumber,
            chequeNumber: item.chequeNumber,
            dueDate: item.dueDate,
            sentAt: new Date().toISOString(),
          });

          sentCheques.push({
            direction: item.direction,
            chequeNumber: item.chequeNumber || 'بدون شماره',
            dueDate: item.dueDate,
            counterparty: item.counterpartyName,
          });
          console.log(
            `[Cheque Reminder] Sent 7-day alert for ${item.direction} cheque (${item.chequeNumber || item.sourceLabel}, due ${item.dueDate}) to Telegram.`
          );
        } else {
          errors.push(
            `چک ${item.chequeNumber || item.counterpartyName}: ${data.description || 'خطا در ارسال به تلگرام'}`
          );
        }
      } catch (err: any) {
        errors.push(
          `چک ${item.chequeNumber || item.counterpartyName}: ${err?.message || 'خطا در ارتباط با تلگرام'}`
        );
      }
    }

    if (sentUpdates.length > 0) {
      await enqueueDbWrite(async () => {
        const { data: latestDb } = await getLatestConvergedDatabase(true);
        const nextDb = {
          ...latestDb,
          invoices: Array.isArray(latestDb?.invoices) ? [...latestDb.invoices] : [],
          purchaseInvoices: Array.isArray(latestDb?.purchaseInvoices) ? [...latestDb.purchaseInvoices] : [],
          customerTransactions: Array.isArray(latestDb?.customerTransactions) ? [...latestDb.customerTransactions] : [],
        };

        for (const upd of sentUpdates) {
          const collectionKey =
            upd.kind === 'invoice'
              ? 'invoices'
              : upd.kind === 'purchase'
              ? 'purchaseInvoices'
              : 'customerTransactions';
          const list = nextDb[collectionKey] as any[];
          const idx = list.findIndex((rec: any) => {
            if (!rec || rec.isDeleted || rec.deleted === true) return false;
            if (upd.recordId) return rec.id === upd.recordId;
            if (upd.kind === 'transaction') {
              return (
                normalizeJalaliDateServer(rec.chequeDueDate) === upd.dueDate &&
                String(rec.trackingNumber || rec.chequeNumber || '').trim() === upd.chequeNumber
              );
            }
            return (
              rec.invoiceNumber === upd.invoiceNumber &&
              normalizeJalaliDateServer(rec.chequeDueDate) === upd.dueDate
            );
          });

          if (idx >= 0) {
            list[idx] = {
              ...list[idx],
              chequeReminderSentAt: upd.sentAt,
              chequeReminderSentForDate: upd.dueDate,
            };
          }
        }

        appendLogToDbObject(nextDb, undefined, {
          actionType: 'cheque_telegram_reminder_sent',
          actionTitle: 'ارسال خودکار یادآوری سررسید چک به تلگرام',
          details: `یادآوری یک هفته قبل برای ${toPersianDigitsServer(sentCheques.length)} فقره چک (${sentCheques
            .map((c) => `${c.direction === 'payable' ? 'پرداختی' : 'دریافتی'} ${c.counterparty} - سررسید ${c.dueDate}`)
            .join('، ')}) به تلگرام ارسال شد.`,
          category: 'system',
          severity: 'info',
          entityType: 'cheque',
          entityLabel: `${toPersianDigitsServer(sentCheques.length)} چک`,
          metadata: {
            sentCount: sentCheques.length,
            receivableDueCount,
            payableDueCount,
          },
        });

        nextDb.updatedAt = new Date().toISOString();
        await writeDatabaseAsync(nextDb, true, true);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(nextDb);
          } catch (pgErr: any) {
            console.warn('[Postgres Cheque Reminder Sync Notice]:', pgErr?.message);
          }
        }
      });
    }

    return {
      checkedCount: allCheques.length,
      upcomingCount: upcomingCheques.length,
      receivableDueCount,
      payableDueCount,
      sentCount: sentCheques.length,
      sentCheques,
      errors,
    };
  } catch (err: any) {
    console.error('[Cheque Reminder] Error running check:', err);
    return {
      checkedCount: 0,
      upcomingCount: 0,
      receivableDueCount: 0,
      payableDueCount: 0,
      sentCount: 0,
      sentCheques: [],
      errors: [err?.message || 'خطای سرور در بررسی سررسید چک‌ها'],
    };
  } finally {
    isChequeReminderCheckRunning = false;
  }
}

app.post('/api/telegram/check-cheque-reminders', requireAdmin, async (req, res) => {
  try {
    const result = await checkAndSendServerChequeReminders({
      botToken: req.body?.botToken,
      chatId: req.body?.chatId,
      forceSend: Boolean(req.body?.forceSend),
    });

    if (result.errors.length > 0 && result.sentCount === 0) {
      return res.json({
        success: false,
        result,
        error: result.errors.join(' | '),
      });
    }

    return res.json({
      success: true,
      result,
      message:
        result.sentCount > 0
          ? `یادآوری یک هفته قبل برای ${toPersianDigitsServer(result.sentCount)} فقره چک (دریافتی و پرداختی) با موفقیت به تلگرام ارسال شد.`
          : result.upcomingCount > 0
          ? `تمام ${toPersianDigitsServer(result.upcomingCount)} چک در بازه ۷ روز آینده قبلاً یادآوری تلگرام دریافت کرده‌اند.`
          : `بررسی انجام شد (${toPersianDigitsServer(result.checkedCount)} چک ثبت‌شده): هیچ چکی با سررسید در ۷ روز آینده یافت نشد.`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطای سرور' });
  }
});

app.get('/api/telegram/cheque-reminders-status', requireAdmin, (_req, res) => {
  try {
    const dbData = readDatabase();
    const todayJalali = getTehranJalaliDateTime().dateOnly;
    const allCheques = collectActiveChequesForReminder(dbData, todayJalali);
    const upcomingList = allCheques
      .filter((c) => c.daysRemaining >= 0 && c.daysRemaining <= 7)
      .map((c) => ({
        kind: c.kind,
        direction: c.direction,
        chequeNumber: c.chequeNumber,
        dueDate: c.dueDate,
        daysRemaining: c.daysRemaining,
        amount: c.amount,
        counterpartyName: c.counterpartyName,
        sourceLabel: c.sourceLabel,
        reminderSentAt: c.record?.chequeReminderSentAt || null,
        reminderSentForDate: c.record?.chequeReminderSentForDate || null,
      }));

    return res.json({
      success: true,
      todayJalali,
      totalActiveCheques: allCheques.length,
      upcomingCount: upcomingList.length,
      upcomingList,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطای سرور' });
  }
});

// Run background 7-day cheque reminder check periodically (every 30 mins) & 15 seconds after startup
const chequeStartupTimer = setTimeout(() => {
  checkAndSendServerChequeReminders().catch((e) => console.warn('[Cheque Reminder] Initial check error:', e));
}, 15000);
chequeStartupTimer.unref();
const chequeInterval = setInterval(() => {
  checkAndSendServerChequeReminders().catch((e) => console.warn('[Cheque Reminder] Interval check error:', e));
}, 30 * 60 * 1000);
chequeInterval.unref();

// 12.3 Send PDF Document to Chat/Channel/Group (sendDocument)
app.post('/api/telegram/send-pdf', async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!canUserSendTelegram(authUser)) {
      return res.status(403).json({ success: false, error: 'شما مجوز ارسال فایل PDF به تلگرام را ندارید.' });
    }
    const callerIsAdmin = isAdminUser(authUser);
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};

    const botToken = sanitizeTelegramBotToken(
      (callerIsAdmin ? req.body?.botToken : '') ||
      serverSettings?.telegramBotToken ||
      process.env.TELEGRAM_BOT_TOKEN
    );

    const chatId = resolveAuthorizedTelegramChatIdServer(
      dbData,
      serverSettings,
      callerIsAdmin,
      req.body?.chatId
    );

    const { pdfBase64, filename, caption } = req.body;
    const apiUrl = callerIsAdmin ? req.body?.apiUrl : serverSettings?.telegramApiUrl;
    const proxyUrl = callerIsAdmin ? req.body?.proxyUrl : serverSettings?.telegramProxyUrl;

    if (!botToken) {
      return res.status(400).json({ success: false, error: 'توکن ربات تلگرام در تنظیمات ثبت نشده است.' });
    }
    if (!chatId) {
      return res.status(400).json({ success: false, error: 'شناسه چت یا کانال مقصد مشخص نشده است.' });
    }
    if (!pdfBase64) {
      return res.status(400).json({ success: false, error: 'محتوای فایل PDF یافت نشد.' });
    }
    const rawCaption = typeof caption === 'string' ? caption.trim() : '';
    if (rawCaption.length > 2048) {
      return res.status(400).json({ success: false, error: 'طول توضیحات همراه فایل PDF بیش از حد مجاز است.' });
    }
    const safeCaption = rawCaption.slice(0, 1024);

    const rawBaseName = path.basename(String(filename || 'invoice.pdf')).replace(/["\\/\r\n\x00-\x1f]/g, '_').trim();
    const cleanedName = (rawBaseName || 'invoice.pdf').slice(0, 120);
    const safeFilename = cleanedName.toLowerCase().endsWith('.pdf') ? cleanedName : `${cleanedName}.pdf`;
    const cleanBase64 = String(pdfBase64).replace(/^data:[^,]*;base64,/i, '').trim();
    const pdfBuffer = Buffer.from(cleanBase64, 'base64');
    if (pdfBuffer.length === 0) {
      return res.status(400).json({ success: false, error: 'محتوای فایل PDF معتبر نیست.' });
    }
    if (pdfBuffer.length > 25 * 1024 * 1024) {
      return res.status(413).json({ success: false, error: 'حجم فایل PDF بیش از حد مجاز (۲۵ مگابایت) است.' });
    }
    const fileBlob = new Blob([pdfBuffer], { type: 'application/pdf' });

    const formData = new FormData();
    formData.append('chat_id', chatId);
    formData.append('document', fileBlob, safeFilename);
    if (safeCaption) {
      formData.append('caption', safeCaption);
      formData.append('parse_mode', 'HTML');
    }

    let { ok, data } = await callTelegramApi('sendDocument', {
      token: botToken,
      apiUrl,
      proxyUrl,
      formData,
    });

    // Fallback: If Telegram rejected due to HTML parse entity syntax, retry without parse_mode
    if (!ok && data?.description && data.description.includes('can\'t parse entities')) {
      console.warn('[Telegram API] HTML entity parse error, retrying without parse_mode...');
      const fallbackFd = new FormData();
      fallbackFd.append('chat_id', chatId);
      fallbackFd.append('document', fileBlob, safeFilename);
      if (safeCaption) {
        fallbackFd.append('caption', safeCaption.replace(/<[^>]+>/g, '').slice(0, 1024));
      }
      const retryRes = await callTelegramApi('sendDocument', {
        token: botToken,
        apiUrl,
        proxyUrl,
        formData: fallbackFd,
      });
      ok = retryRes.ok;
      data = retryRes.data;
    }

    if (!ok || !data.ok) {
      console.error('[Telegram API] sendDocument failed:', data);
      return res.status(400).json({
        success: false,
        error: data.description || 'ارسال فایل PDF به تلگرام با خطا مواجه شد. لطفاً دسترسی ربات به این چت را بررسی فرمایید.',
      });
    }

    return res.json({
      success: true,
      message: `فایل PDF «${safeFilename}» با موفقیت به تلگرام ارسال شد.`,
      result: data.result,
    });
  } catch (err: any) {
    console.error('[Telegram API] send-pdf exception:', err);
    return res.status(500).json({
      success: false,
      error: 'خطای سرور در ارسال فایل به تلگرام: ' + (err?.message || ''),
    });
  }
});

// 12.3.5 Send Database Backup (SQL + restorable JSON envelope) to Chat/Channel/Group via Telegram
app.post('/api/telegram/send-backup', requireAdmin, async (req, res) => {
  const MAX_TELEGRAM_DOC_BYTES = 49 * 1024 * 1024;
  try {
    const { data: dbData } = await getLatestConvergedDatabase(true);
    const serverSettings = dbData?.settings || {};

    const botToken = sanitizeTelegramBotToken(
      req.body?.botToken ||
      serverSettings?.telegramBotToken ||
      process.env.TELEGRAM_BOT_TOKEN ||
      ''
    );

    const chatId = String(
      req.body?.chatId ||
      serverSettings?.telegramChatId ||
      process.env.TELEGRAM_CHAT_ID ||
      ''
    ).trim();

    const apiUrl = serverSettings?.telegramApiUrl;
    const proxyUrl = serverSettings?.telegramProxyUrl;

    const rawRequestedFilename = req.body?.filename;
    const hasSpecificFilename = rawRequestedFilename !== undefined && rawRequestedFilename !== null && rawRequestedFilename !== '';
    let specificTarget: { safeFilename: string; filePath: string } | null = null;

    if (hasSpecificFilename) {
      specificTarget = resolveSafeBackupPath(rawRequestedFilename);
      if (!specificTarget) {
        return res.status(400).json({
          success: false,
          error: 'نام فایل پشتیبان نامعتبر است.',
        });
      }
    }

    if (!botToken) {
      return res.status(400).json({
        success: false,
        error: 'توکن ربات تلگرام در تنظیمات سیستم ثبت نشده است. لطفاً ابتدا در بخش «تنظیمات > تلگرام»، توکن ربات را وارد و ذخیره فرمایید.',
      });
    }
    if (!chatId) {
      return res.status(400).json({
        success: false,
        error: 'شناسه چت یا کانال تلگرام (Chat ID) در سیستم ثبت نشده است. لطفاً ابتدا در «تنظیمات > تلگرام»، چت‌آیدی را ثبت فرمایید.',
      });
    }

    // 1. Get authoritative raw database payload (unwrap envelope when reading from archive file)
    let rawDbPayload: any = null;
    let sourceLabel = 'نسخه پشتیبان زنده پایگاه‌داده';
    let sourceCreatedAt = new Date().toISOString();

    if (specificTarget) {
      if (!fs.existsSync(specificTarget.filePath)) {
        return res.status(404).json({
          success: false,
          error: 'فایل پشتیبان مورد نظر یافت نشد.',
        });
      }
      try {
        const raw = fs.readFileSync(specificTarget.filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const isEnvelope = Boolean(parsed.backupVersion && parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data));
          rawDbPayload = isEnvelope ? parsed.data : parsed;
          if (isEnvelope && parsed.label) sourceLabel = String(parsed.label);
          if (isEnvelope && parsed.createdAt) sourceCreatedAt = String(parsed.createdAt);
        }
      } catch (e) {
        console.warn('[Telegram Backup] Failed reading archive file:', e);
        return res.status(500).json({
          success: false,
          error: 'خطا در خواندن فایل پشتیبان انتخاب‌شده.',
        });
      }
    }

    if (!rawDbPayload) {
      rawDbPayload = dbData || (await loadStateFromPostgres()) || readDatabase();
    }

    const exportData = { ...(rawDbPayload || {}) };
    if (Array.isArray(exportData.users)) {
      exportData.users = ensureUsersPasswordsHashed(exportData.users).users;
    }

    let sqlScript = '';
    if (!specificTarget) {
      try {
        const liveDump = await exportLiveDatabaseDump();
        if (liveDump?.sql) {
          sqlScript = liveDump.sql;
        }
      } catch (dumpErr: any) {
        console.warn('[Telegram Backup] Live database dump failed; falling back to SQL generator:', dumpErr?.message || dumpErr);
      }
    }
    if (!sqlScript) {
      try {
        sqlScript = generatePostgresSqlDump(exportData);
      } catch (sqlGenErr: any) {
        console.warn('[Telegram Backup] SQL dump generator failed:', sqlGenErr?.message || sqlGenErr);
      }
    }

    const tehranNow = getTehranJalaliDateTime();
    const jalaliDate = tehranNow.dateOnly;
    const jalaliStr = jalaliDate.replace(/\//g, '-');
    const jalaliTime = tehranNow.time.slice(0, 5);
    const timeStr = jalaliTime.replace(':', '-');

    const stats = computeBackupStats(exportData);
    const safeLabel = escapeTelegramHtml(sourceLabel);

    const sendDocumentWithRetry = async (blob: Blob, filename: string, captionHtml: string) => {
      const fd = new FormData();
      fd.append('chat_id', chatId);
      fd.append('document', blob, filename);
      fd.append('caption', captionHtml);
      fd.append('parse_mode', 'HTML');
      let resp = await callTelegramApi('sendDocument', {
        token: botToken,
        apiUrl,
        proxyUrl,
        formData: fd,
        timeoutMs: 60000,
      });
      if (!resp.ok && resp.data?.description && String(resp.data.description).includes("can't parse entities")) {
        const plainFd = new FormData();
        plainFd.append('chat_id', chatId);
        plainFd.append('document', blob, filename);
        plainFd.append('caption', captionHtml.replace(/<[^>]+>/g, ''));
        resp = await callTelegramApi('sendDocument', {
          token: botToken,
          apiUrl,
          proxyUrl,
          formData: plainFd,
          timeoutMs: 60000,
        });
      }
      return resp;
    };

    let sqlSent = false;
    let sqlError = '';
    let sqlResult: any = null;
    if (sqlScript) {
      const sqlFilename = `mana_db_backup_${jalaliStr}_${timeStr}.sql`;
      const sqlBuffer = Buffer.from(sqlScript, 'utf-8');
      if (sqlBuffer.length > MAX_TELEGRAM_DOC_BYTES) {
        sqlError = 'حجم فایل SQL بیشتر از سقف مجاز تلگرام (۵۰ مگابایت) است.';
      } else {
        const sqlBlob = new Blob([sqlBuffer], { type: 'application/sql' });
        const sqlSizeKb = Math.max(1, Math.round(sqlBuffer.length / 1024));
        const sqlCaption = [
          '🗄 <b>نسخه اسکریپت SQL پایگاه‌داده (PostgreSQL - mana_db)</b>',
          `🏷 <b>منبع:</b> ${safeLabel}`,
          `📅 <b>تاریخ:</b> ${escapeTelegramHtml(jalaliDate)} ساعت ${escapeTelegramHtml(jalaliTime)}`,
          `📊 <b>آمار:</b> ${stats.productsCount} کالا | ${stats.invoicesCount} فاکتور | ${stats.customersCount} طرف‌حساب | ${stats.usersCount} کاربر`,
          `💾 <b>حجم فایل:</b> ${sqlSizeKb} کیلوبایت (فرمت .sql)`,
        ].join('\n');

        try {
          const sqlResp = await sendDocumentWithRetry(sqlBlob, sqlFilename, sqlCaption);
          if (sqlResp.ok && sqlResp.data?.ok) {
            sqlSent = true;
            sqlResult = sqlResp.data.result;
          } else {
            sqlError = formatTelegramErrorMessage(sqlResp.status, sqlResp.data?.description);
            console.error('[Telegram API] send-backup SQL failed:', sqlResp.data);
          }
        } catch (err: any) {
          sqlError = err?.message || 'خطا در ارسال فایل SQL به تلگرام.';
          console.error('[Telegram API] send-backup SQL exception:', err);
        }
      }
    } else {
      sqlError = 'امکان تولید اسکریپت SQL وجود نداشت.';
    }

    // 2. Always attempt to send standard restorable JSON envelope (with hashed user passwords intact)
    let jsonSent = false;
    let jsonError = '';
    let jsonResult: any = null;
    const backupEnvelope = {
      backupVersion: 1,
      createdAt: sourceCreatedAt,
      trigger: specificTarget ? 'manual' : 'manual',
      label: sourceLabel,
      checksum: computeChecksum(exportData),
      stats,
      data: exportData,
    };
    const jsonBuffer = Buffer.from(JSON.stringify(backupEnvelope, null, 2), 'utf-8');
    if (jsonBuffer.length > MAX_TELEGRAM_DOC_BYTES) {
      jsonError = 'حجم فایل JSON بیشتر از سقف مجاز تلگرام (۵۰ مگابایت) است.';
    } else {
      const jsonFilename = `mana_db_backup_${jalaliStr}_${timeStr}.json`;
      const jsonBlob = new Blob([jsonBuffer], { type: 'application/json' });
      const jsonSizeKb = Math.max(1, Math.round(jsonBuffer.length / 1024));
      const jsonCaption = [
        '📦 <b>نسخه کامل و قابل بازیابی سامانه (فرمت JSON)</b>',
        `🏷 <b>منبع:</b> ${safeLabel}`,
        `📅 <b>تاریخ:</b> ${escapeTelegramHtml(jalaliDate)} ساعت ${escapeTelegramHtml(jalaliTime)}`,
        `📊 <b>آمار:</b> ${stats.productsCount} کالا | ${stats.invoicesCount} فاکتور | ${stats.customersCount} طرف‌حساب | ${stats.usersCount} کاربر`,
        `💾 <b>حجم فایل:</b> ${jsonSizeKb} کیلوبایت (شامل اطلاعات کامل کاربران)`,
        '🔄 <i>مستقیماً از بخش «پشتیبان‌گیری > بارگذاری و بازیابی از فایل» قابل بازیابی روی سرور پشتیبان است.</i>',
      ].join('\n');

      try {
        const jsonResp = await sendDocumentWithRetry(jsonBlob, jsonFilename, jsonCaption);
        if (jsonResp.ok && jsonResp.data?.ok) {
          jsonSent = true;
          jsonResult = jsonResp.data.result;
        } else {
          jsonError = formatTelegramErrorMessage(jsonResp.status, jsonResp.data?.description);
          console.error('[Telegram API] send-backup JSON failed:', jsonResp.data);
        }
      } catch (err: any) {
        jsonError = err?.message || 'خطا در ارسال فایل JSON به تلگرام.';
        console.error('[Telegram API] send-backup JSON exception:', err);
      }
    }

    if (!sqlSent && !jsonSent) {
      return res.status(400).json({
        success: false,
        error: jsonError || sqlError || 'ارسال فایل پشتیبان به تلگرام با خطا مواجه شد.',
        sqlError,
        jsonError,
      });
    }

    const message =
      sqlSent && jsonSent
        ? 'نسخه‌های پشتیبان پایگاه‌داده (هر دو فایل SQL و JSON قابل بازیابی) با موفقیت به تلگرام ارسال شدند.'
        : jsonSent
          ? `فایل پشتیبان JSON با موفقیت به تلگرام ارسال شد (ارسال SQL انجام نشد: ${sqlError}).`
          : `فایل پشتیبان SQL با موفقیت به تلگرام ارسال شد (ارسال JSON انجام نشد: ${jsonError}).`;

    return res.json({
      success: true,
      message,
      sqlSent,
      jsonSent,
      sqlError: sqlSent ? undefined : sqlError,
      jsonError: jsonSent ? undefined : jsonError,
      result: sqlResult || jsonResult,
      jsonResult,
    });
  } catch (err: any) {
    console.error('[Telegram API] send-backup exception:', err);
    return res.status(500).json({
      success: false,
      error: 'خطای سرور در ارسال نسخه پشتیبان به تلگرام: ' + (err?.message || ''),
    });
  }
});

// -------------------------------------------------------------
// 12.4 AI ENGINE & TELEGRAM VOICE INBOUND ASSISTANT ENDPOINTS
// -------------------------------------------------------------

// Helper to convert Gregorian date to Jalali YYYY/MM/DD string
function getJalaliDateStr(date: Date = new Date()): string {
  const gy = date.getFullYear();
  const gm = date.getMonth() + 1;
  const gd = date.getDate();
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = (gy <= 1600) ? 0 : 979;
  let rgy = gy - ((gy <= 1600) ? 621 : 1600);
  const gy2 = (gm > 2) ? (rgy + 1) : rgy;
  let days = (365 * rgy) + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) - 80 + gd + g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  jy += Math.floor((days - 1) / 365);
  if (days > 0) {
    days = (days - 1) % 365;
  }
  let jm: number;
  let jd: number;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${jy}/${pad(jm)}/${pad(jd)}`;
}

// -------------------------------------------------------------
// AI & TELEGRAM VOICE INBOUND ENGINE (OPTIMIZED)
// -------------------------------------------------------------

const GEMINI_DEFAULT_EXTRACTION_MODEL = 'gemini-4-hydrogen';
const GEMINI_TRANSCRIPTION_MODEL = 'gemini-3.5-transcribe';
const MAX_VOICE_AUDIO_BYTES = 15 * 1024 * 1024; // 15MB safety cap
const MAX_INVOICE_MEDIA_BYTES = 10 * 1024 * 1024; // 10MB safety cap for invoice photo/PDF
const VOICE_DEDUP_TTL_MS = 10 * 60 * 1000; // 10 minutes deduplication window

interface AiVoiceRunLog {
  id: string;
  timestamp: string;
  source: 'telegram_voice' | 'telegram_photo' | 'telegram_text' | 'studio_test';
  provider: string;
  model: string;
  transcriptionModel?: string;
  durationMs: number;
  status: 'success' | 'error';
  itemCount: number;
  matchedCount: number;
  sender?: string;
  transcriptPreview?: string;
  error?: string;
}

const recentAiVoiceLogs: AiVoiceRunLog[] = [];
const processedTelegramUpdates = new Map<string, number>();

function recordAiVoiceLog(entry: Omit<AiVoiceRunLog, 'id' | 'timestamp'>) {
  recentAiVoiceLogs.unshift({
    id: `vlog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (recentAiVoiceLogs.length > 25) {
    recentAiVoiceLogs.length = 25;
  }
}

function isDuplicateTelegramVoiceUpdate(key: string): boolean {
  const now = Date.now();
  // Prune stale entries
  if (processedTelegramUpdates.size > 500) {
    for (const [k, ts] of processedTelegramUpdates.entries()) {
      if (now - ts > VOICE_DEDUP_TTL_MS) {
        processedTelegramUpdates.delete(k);
      }
    }
  }
  const existing = processedTelegramUpdates.get(key);
  if (existing && now - existing < VOICE_DEDUP_TTL_MS) {
    return true;
  }
  processedTelegramUpdates.set(key, now);
  return false;
}

function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// Audio transcription (gemini-3.5-transcribe) requires v1beta when using @google/genai >= 3.x
function createGeminiAudioClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function resolveGeminiExtractionModel(rawModel?: string): string {
  const cleaned = String(rawModel || '').trim();
  if (!cleaned) return GEMINI_DEFAULT_EXTRACTION_MODEL;
  const lower = cleaned.toLowerCase();
  // Transparently migrate deprecated / legacy default models to active Gemini 4 Hydrogen
  if (
    lower.startsWith('gemini-1.') ||
    lower.startsWith('gemini-2.0') ||
    lower === 'gemini-2.5-flash' ||
    lower === 'gemini-pro' ||
    lower === 'gemini-flash'
  ) {
    return GEMINI_DEFAULT_EXTRACTION_MODEL;
  }
  return cleaned;
}

function supportsThinkingConfig(modelName: string): boolean {
  const lower = modelName.toLowerCase();
  return lower.startsWith('gemini-4') || lower.startsWith('gemini-3');
}

function formatAiErrorPersian(err: any): string {
  const status = err?.status || err?.statusCode || err?.code;
  const rawMsg = String(err?.message || err || '');
  const lower = rawMsg.toLowerCase();

  if (status === 401 || lower.includes('api key not valid') || lower.includes('invalid api key') || lower.includes('unauthorized')) {
    return 'کلید API هوش مصنوعی نامعتبر است. لطفاً کلید را بررسی و مجدداً ذخیره کنید.';
  }
  if (status === 403 || lower.includes('permission') || lower.includes('forbidden')) {
    return 'دسترسی کلید API به این مدل یا سرویس مجاز نیست (خطای ۴۰۳).';
  }
  if (status === 404 || lower.includes('not found')) {
    return 'مدل هوش مصنوعی انتخاب‌شده در دسترس نیست. لطفاً مدل پیشنهادی gemini-4-hydrogen را انتخاب کنید.';
  }
  if (status === 429 || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return 'سقف درخواست لحظه‌ای یا سهمیه API هوش مصنوعی تکمیل شده است. لطفاً چند لحظه بعد دوباره تلاش کنید.';
  }
  if (lower.includes('timeout') || lower.includes('aborted') || lower.includes('etimedout')) {
    return 'زمان انتظار پاسخ از سرور هوش مصنوعی به پایان رسید. لطفاً اتصال اینترنت سرور را بررسی کنید.';
  }
  if (lower.includes('fetch failed') || lower.includes('econnrefused') || lower.includes('enotfound')) {
    return 'امکان برقراری ارتباط شبکه با سرور هوش مصنوعی وجود ندارد (بررسی DNS یا پروکسی سرور).';
  }
  return rawMsg || 'خطای غیرمنتظره در ارتباط با سرویس هوش مصنوعی.';
}

async function withAiRetry<T>(operation: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (err: any) {
      lastError = err;
      const status = err?.status || err?.statusCode;
      const msg = String(err?.message || '').toLowerCase();
      const isTransient =
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        msg.includes('rate') ||
        msg.includes('overloaded') ||
        msg.includes('unavailable') ||
        msg.includes('timeout') ||
        msg.includes('econnreset');
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      const backoffMs = 600 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
  throw lastError;
}

function toAsciiDigits(input: string): string {
  return String(input || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

function normalizePersianForMatch(text: string): string {
  return toAsciiDigits(String(text || ''))
    .replace(/[يیى]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/[ةۀ]/g, 'ه')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[\u064B-\u065F\u0670\u200C]/g, ' ')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUnitPersian(unit?: string): string {
  const norm = normalizePersianForMatch(unit || '');
  if (!norm) return 'عدد';
  if (['عدد', 'دونه', 'دانه', 'تعداد', 'تا'].includes(norm)) return 'عدد';
  if (['پاکت', 'کیسه', 'گونی'].includes(norm)) return norm === 'گونی' ? 'گونی' : norm;
  if (['کیلو', 'کیلوگرم', 'کگ', 'kg'].includes(norm)) return 'کیلوگرم';
  if (['گرم', 'gr', 'g'].includes(norm)) return 'گرم';
  if (['تن', 'ton'].includes(norm)) return 'تن';
  if (['متر', 'مترمربع', 'متر مربع', 'm'].includes(norm)) return norm.includes('مربع') ? 'متر مربع' : 'متر';
  if (['شاخه', 'بندیل', 'رول', 'حلقه', 'کارتن', 'بسته', 'جعبه', 'لیتر', 'گالن', 'سطل', 'ورق', 'تخته', 'جفت', 'دست', 'ست'].includes(norm)) {
    return norm;
  }
  return String(unit || 'عدد').trim();
}

function scoreProductSimilarity(queryRaw: string, product: any): number {
  const query = normalizePersianForMatch(queryRaw);
  if (!query) return 0;
  const prodName = normalizePersianForMatch(product?.name || '');
  const prodCode = normalizePersianForMatch(product?.code || '');
  const prodCat = normalizePersianForMatch(product?.category || '');

  if (prodCode && (query === prodCode || query.includes(prodCode))) return 1.0;
  if (prodName && query === prodName) return 1.0;
  if (prodName && (prodName.includes(query) || query.includes(prodName))) {
    const ratio = Math.min(query.length, prodName.length) / Math.max(query.length, prodName.length);
    return 0.72 + ratio * 0.25;
  }

  const queryTokens = query.split(' ').filter((t) => t.length >= 2);
  const nameTokens = prodName.split(' ').filter((t) => t.length >= 2);
  if (queryTokens.length === 0 || nameTokens.length === 0) return 0;

  let matchedTokens = 0;
  for (const qt of queryTokens) {
    if (nameTokens.some((nt) => nt === qt || nt.includes(qt) || qt.includes(nt))) {
      matchedTokens += 1;
    } else if (prodCat && prodCat.includes(qt)) {
      matchedTokens += 0.35;
    }
  }
  const precision = matchedTokens / queryTokens.length;
  const recall = matchedTokens / nameTokens.length;
  if (precision + recall === 0) return 0;
  return (2 * precision * recall) / (precision + recall);
}

function rankProductsForTranscript(transcript: string, existingProducts: any[], limit = 120): any[] {
  const all = Array.isArray(existingProducts) ? existingProducts.filter((p) => p && p.id && p.name) : [];
  if (all.length <= limit) return all;

  const normTranscript = normalizePersianForMatch(transcript);
  if (!normTranscript) return all.slice(0, limit);

  const transcriptTokens = new Set(normTranscript.split(' ').filter((t) => t.length >= 2));

  const scored = all.map((p, idx) => {
    const pName = normalizePersianForMatch(p.name);
    const pCode = normalizePersianForMatch(p.code || '');
    let score = 0;
    if (pCode && normTranscript.includes(pCode)) score += 10;
    if (pName && normTranscript.includes(pName)) score += 8;
    const pTokens = pName.split(' ').filter((t) => t.length >= 2);
    for (const pt of pTokens) {
      if (transcriptTokens.has(pt)) {
        score += 2.5;
      } else {
        for (const tt of transcriptTokens) {
          if (tt.length >= 3 && (pt.includes(tt) || tt.includes(pt))) {
            score += 1;
            break;
          }
        }
      }
    }
    return { p, score, idx };
  });

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
  return scored.slice(0, limit).map((s) => s.p);
}

function matchItemToCatalogProduct(
  item: { productName: string; matchedProductId?: string },
  existingProducts: any[],
  autoMatchEnabled: boolean
): { product: any | null; confidence: 'exact' | 'fuzzy' | 'unmatched' } {
  if (!autoMatchEnabled || !Array.isArray(existingProducts) || existingProducts.length === 0) {
    return { product: null, confidence: 'unmatched' };
  }

  if (item.matchedProductId) {
    const byId = existingProducts.find((p) => p && p.id === item.matchedProductId);
    if (byId) return { product: byId, confidence: 'exact' };
  }

  const rawName = String(item.productName || '').trim();
  if (!rawName) return { product: null, confidence: 'unmatched' };

  const normName = normalizePersianForMatch(rawName);
  const exact = existingProducts.find(
    (p) =>
      p &&
      (normalizePersianForMatch(p.name) === normName ||
        (p.code && normalizePersianForMatch(p.code) === normName))
  );
  if (exact) return { product: exact, confidence: 'exact' };

  let bestProduct: any = null;
  let bestScore = 0;
  for (const p of existingProducts) {
    const score = scoreProductSimilarity(rawName, p);
    if (score > bestScore) {
      bestScore = score;
      bestProduct = p;
    }
  }

  if (bestProduct && bestScore >= 0.62) {
    return { product: bestProduct, confidence: bestScore >= 0.9 ? 'exact' : 'fuzzy' };
  }

  return { product: null, confidence: 'unmatched' };
}

function getAudioFilenameForMime(mimeType: string): string {
  const lower = String(mimeType || 'audio/ogg').toLowerCase();
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'voice.mp3';
  if (lower.includes('wav')) return 'voice.wav';
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'voice.m4a';
  if (lower.includes('webm')) return 'voice.webm';
  if (lower.includes('flac')) return 'voice.flac';
  return 'voice.ogg';
}

async function convertAudioBufferToMp3(
  audioBuffer: Buffer,
  mimeType: string
): Promise<{ buffer: Buffer; mimeType: string; format: 'mp3' | 'wav' | 'ogg' | 'm4a' | 'webm' | 'flac' }> {
  const lower = String(mimeType || 'audio/ogg').toLowerCase();
  if (lower.includes('mpeg') || lower.includes('mp3')) {
    return { buffer: audioBuffer, mimeType: 'audio/mp3', format: 'mp3' };
  }
  if (lower.includes('wav')) {
    return { buffer: audioBuffer, mimeType: 'audio/wav', format: 'wav' };
  }

  const inputExt = getAudioFilenameForMime(lower).split('.').pop() || 'ogg';
  const tempToken = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const tmpIn = path.join(os.tmpdir(), `${tempToken}.${inputExt}`);
  const tmpOut = path.join(os.tmpdir(), `${tempToken}.mp3`);

  try {
    await fs.promises.writeFile(tmpIn, audioBuffer);
    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      tmpIn,
      '-vn',
      '-ar',
      '16000',
      '-ac',
      '1',
      '-b:a',
      '64k',
      '-f',
      'mp3',
      tmpOut,
    ], { timeout: 15000 });
    const mp3Buffer = await fs.promises.readFile(tmpOut);
    if (mp3Buffer.length > 0) {
      return { buffer: mp3Buffer, mimeType: 'audio/mp3', format: 'mp3' };
    }
  } catch (ffmpegErr: any) {
    console.warn('[AI Voice] ffmpeg mp3 transcode fallback to original buffer:', ffmpegErr?.message);
  } finally {
    fs.promises.unlink(tmpIn).catch(() => {});
    fs.promises.unlink(tmpOut).catch(() => {});
  }

  const fallbackFormat = lower.includes('m4a') || lower.includes('mp4')
    ? 'm4a'
    : lower.includes('webm')
    ? 'webm'
    : lower.includes('flac')
    ? 'flac'
    : 'ogg';
  const cleanFallbackMime = String(mimeType || 'audio/ogg').split(';')[0].trim() || 'audio/ogg';
  return { buffer: audioBuffer, mimeType: cleanFallbackMime, format: fallbackFormat };
}

function extractInteractionOutputText(interaction: any): string {
  const direct = String(interaction?.output_text || '').trim();
  if (direct) return direct;
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const collected: string[] = [];
  for (const step of steps) {
    if (!step) continue;
    if (typeof step.text === 'string' && step.text.trim()) {
      collected.push(step.text.trim());
    }
    const contentList = Array.isArray(step.content) ? step.content : [];
    for (const part of contentList) {
      if (part && part.type === 'text' && typeof part.text === 'string' && part.text.trim()) {
        collected.push(part.text.trim());
      }
    }
  }
  return collected.join('\n').trim();
}

async function transcribeAudioWithGemini(
  audioBase64: string,
  audioMimeType: string,
  apiKey: string,
  customPrompt?: string
): Promise<{ transcript: string; modelUsed: string; lastError?: string; noSpeechDetected?: boolean }> {
  const transcribePrompt = [
    'متن این پیام صوتی فارسی کارگاهی/انبارداری را با دقت بالا و دقیقاً مطابق گفتار پیاده‌سازی کن.',
    'نام کالاها، اعداد، سایزها، قیمت‌ها و واحدها (پاکت، کیسه، شاخه، متر، کیلو، عدد و...) را با دقت کامل بنویس. فقط متن رونویسی‌شده را برگردان.',
    customPrompt ? `راهنمای اصطلاحات کارگاه: ${customPrompt}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  let lastError = '';
  let hadCompletedResponse = false;
  const audioAi = createGeminiAudioClient(apiKey);
  try {
    const interaction = await withAiRetry(
      () =>
        audioAi.interactions.create({
          model: GEMINI_TRANSCRIPTION_MODEL,
          input: [
            { type: 'audio', data: audioBase64, mime_type: audioMimeType },
            { type: 'text', text: transcribePrompt },
          ],
          store: false,
        }),
      1
    );
    hadCompletedResponse = true;
    const text = extractInteractionOutputText(interaction);
    if (text) {
      return { transcript: text, modelUsed: GEMINI_TRANSCRIPTION_MODEL };
    }
  } catch (err: any) {
    lastError = String(err?.message || err || '');
    console.warn(`[AI Voice] ${GEMINI_TRANSCRIPTION_MODEL} failed:`, lastError);
  }

  const ai = createGeminiClient(apiKey);
  // Prefer fast healthy gemini-helium first, then gemini-4-hydrogen
  for (const fallbackModel of ['gemini-helium', 'gemini-4-hydrogen']) {
    try {
      const interaction = await withAiRetry(
        () =>
          ai.interactions.create({
            model: fallbackModel,
            input: [
              { type: 'audio', data: audioBase64, mime_type: audioMimeType },
              { type: 'text', text: transcribePrompt },
            ],
            ...(supportsThinkingConfig(fallbackModel)
              ? { generation_config: { thinking_level: 'low' as any } }
              : {}),
            store: false,
          }),
        1
      );
      hadCompletedResponse = true;
      const text = extractInteractionOutputText(interaction);
      if (text && !/^(no[_\s-]*speech|empty|none|صدا(یی)?\s*(نیست|تشخیص داده نشد))$/i.test(text)) {
        return { transcript: text, modelUsed: fallbackModel };
      }
    } catch (err: any) {
      lastError = String(err?.message || err || '');
      console.warn(`[AI Voice] ${fallbackModel} transcription fallback failed:`, lastError);
    }
  }

  return {
    transcript: '',
    modelUsed: '',
    lastError,
    noSpeechDetected: hadCompletedResponse && !lastError,
  };
}

function parseJsonSafely(rawText: string): any {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error('پاسخ ساختاریافته معتبر از هوش مصنوعی دریافت نشد.');
  }
}

function parseAllowedChatIds(raw?: string): Set<string> {
  const set = new Set<string>();
  if (!raw) return set;
  String(raw)
    .replace(/\u2212/g, '-')
    .split(/[\s,،;\n]+/)
    .map((s) => toAsciiDigits(s).trim().toLowerCase())
    .filter(Boolean)
    .forEach((id) => set.add(id));
  return set;
}

const VOICE_EXTRACTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    transcript: {
      type: Type.STRING,
      description: 'متن دقیق و کامل فارسی شنیده‌شده یا دریافت‌شده',
    },
    supplierName: {
      type: Type.STRING,
      description: 'نام تامین‌کننده، فروشنده، راننده یا کارگاه مبدأ در صورت ذکر شدن؛ در غیر این صورت رشته خالی',
    },
    items: {
      type: Type.ARRAY,
      description: 'لیست اقلام کالای ورودی به انبار یا کارگاه',
      items: {
        type: Type.OBJECT,
        properties: {
          productName: {
            type: Type.STRING,
            description: 'نام کامل و دقیق کالا به فارسی',
          },
          quantity: {
            type: Type.NUMBER,
            description: 'تعداد یا مقدار عددی کالا (بزرگتر از صفر)',
          },
          unit: {
            type: Type.STRING,
            description: 'واحد شمارش کالا مانند عدد، پاکت، کیسه، شاخه، متر، کیلوگرم، کارتن، تن',
          },
          unitPrice: {
            type: Type.NUMBER,
            description: 'قیمت خرید واحد به عدد در صورت ذکر شدن در پیام یا ویس؛ وگرنه ۰',
          },
          category: {
            type: Type.STRING,
            description: 'دسته‌بندی پیشنهادی کالا در صورت ذکر شدن یا قابل تشخیص بودن؛ وگرنه رشته خالی',
          },
          matchedProductId: {
            type: Type.STRING,
            description: 'شناسه دقیق id کالا از لیست مرجع انبار در صورت تطبیق قطعی یا بسیار نزدیک؛ در غیر این صورت رشته خالی',
          },
          notes: {
            type: Type.STRING,
            description: 'توضیحات تکمیلی، برند، سایز یا وضعیت بسته‌بندی در صورت ذکر شدن',
          },
        },
        required: ['productName', 'quantity', 'unit'],
      },
    },
  },
  required: ['transcript', 'items'],
};

const VOICE_EXTRACTION_INTERACTION_SCHEMA = {
  type: 'object',
  properties: {
    transcript: {
      type: 'string',
      description: 'متن دقیق و کامل فارسی شنیده‌شده یا دریافت‌شده',
    },
    supplierName: {
      type: 'string',
      description: 'نام تامین‌کننده، فروشنده، راننده یا کارگاه مبدأ در صورت ذکر شدن؛ در غیر این صورت رشته خالی',
    },
    items: {
      type: 'array',
      description: 'لیست اقلام کالای ورودی به انبار یا کارگاه',
      items: {
        type: 'object',
        properties: {
          productName: {
            type: 'string',
            description: 'نام کامل و دقیق کالا به فارسی',
          },
          quantity: {
            type: 'number',
            description: 'تعداد یا مقدار عددی کالا (بزرگتر از صفر)',
          },
          unit: {
            type: 'string',
            description: 'واحد شمارش کالا مانند عدد، پاکت، کیسه، شاخه، متر، کیلوگرم، کارتن، تن',
          },
          unitPrice: {
            type: 'number',
            description: 'قیمت خرید واحد به عدد در صورت ذکر شدن در پیام یا ویس؛ وگرنه ۰',
          },
          category: {
            type: 'string',
            description: 'دسته‌بندی پیشنهادی کالا در صورت ذکر شدن یا قابل تشخیص بودن؛ وگرنه رشته خالی',
          },
          matchedProductId: {
            type: 'string',
            description: 'شناسه دقیق id کالا از لیست مرجع انبار در صورت تطبیق قطعی یا بسیار نزدیک؛ در غیر این صورت رشته خالی',
          },
          notes: {
            type: 'string',
            description: 'توضیحات تکمیلی، برند، سایز یا وضعیت بسته‌بندی در صورت ذکر شدن',
          },
        },
        required: ['productName', 'quantity', 'unit'],
      },
    },
  },
  required: ['transcript', 'items'],
} as const;

// 12.4.0 AI & Voice System Status (never exposes API keys or secrets)
app.get('/api/ai/status', requireAdmin, async (_req, res) => {
  try {
    setNoCacheHeaders(res);
    const { data: dbData } = await getLatestConvergedDatabase();
    const settings = dbData?.settings || {};
    const provider = settings?.aiProvider || 'gemini';
    const hasServerGeminiKey = Boolean((process.env.GEMINI_API_KEY || '').trim());
    const hasSettingsKey = Boolean((settings?.aiApiKey || '').trim());
    const effectiveModel =
      provider === 'gemini'
        ? resolveGeminiExtractionModel(settings?.aiModel)
        : (settings?.aiModel || (provider === 'openai' ? 'gpt-4o-mini' : 'custom-model'));

    return res.json({
      success: true,
      provider,
      effectiveModel,
      transcriptionModel:
        provider === 'gemini'
          ? GEMINI_TRANSCRIPTION_MODEL
          : hasServerGeminiKey
          ? `whisper-1 / ${GEMINI_TRANSCRIPTION_MODEL}`
          : 'whisper-1',
      hasServerGeminiKey,
      hasSettingsKey,
      isAiReady: provider === 'gemini' ? (hasServerGeminiKey || hasSettingsKey) : (provider === 'custom' || hasSettingsKey),
      webhookSecretActive: Boolean((settings?.telegramWebhookSecret || '').trim()),
      voiceInboundEnabled: settings?.aiVoiceInboundEnabled !== false,
      plateOcrEnabled: settings?.aiPlateOcrEnabled !== false,
      catalogProductsCount: Array.isArray(dbData?.products) ? dbData.products.length : 0,
      recentLogs: recentAiVoiceLogs.slice(0, 10),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت وضعیت هوش مصنوعی' });
  }
});

// 12.4.0b Iranian License Plate OCR from temporary photo (never stored on exit slip or DB)
const PLATE_ALLOWED_LETTERS = new Set([
  'ع', 'ب', 'ج', 'د', 'س', 'ص', 'ط', 'ق', 'ل', 'م', 'ن', 'و', 'هـ', 'ه', 'ی', 'ت', 'الف', 'پ', 'ث', 'ز', 'ش', 'ف', 'ک', 'گ', 'D', 'S'
]);

const PLATE_ALLOWED_VEHICLE_TYPES = [
  'وانت نیسان',
  'خاور / ایسوزو',
  'وانت پراید',
  'وانت آریسان',
  'وانت مزدا / پیکان',
  'کامیون ۶ چرخ (تک)',
  'کامیون ۱۰ چرخ (جفت)',
  'تریلی / کفی',
  'سواری شخصی مشتری',
  'پیک موتوری',
  'سایر / دستی',
];

const PLATE_OCR_JSON_SCHEMA = {
  type: 'object',
  properties: {
    detected: {
      type: 'boolean',
      description: 'Whether an Iranian vehicle license plate was clearly found in the image',
    },
    part1: {
      type: 'string',
      description: 'First 2 digits on the left side of the Iranian plate (ASCII digits only, e.g. "24")',
    },
    letter: {
      type: 'string',
      description: 'Middle Persian letter on the plate (e.g. "ع", "ب", "ج", "د", "س", "ص", "ط", "ق", "ل", "م", "ن", "و", "هـ", "ی", "ت", "الف")',
    },
    part2: {
      type: 'string',
      description: 'Three middle digits on the plate (ASCII digits only, e.g. "567")',
    },
    iranCode: {
      type: 'string',
      description: 'Right-side 2-digit city code under IRAN (ASCII digits only, e.g. "68")',
    },
    vehicleType: {
      type: 'string',
      description: 'Approximate vehicle type in Persian if visible (prefer one of: وانت نیسان, خاور / ایسوزو, وانت پراید, وانت آریسان, وانت مزدا / پیکان, کامیون ۶ چرخ (تک), کامیون ۱۰ چرخ (جفت), تریلی / کفی, سواری شخصی مشتری, پیک موتوری, سایر / دستی), otherwise empty string',
    },
    colorDesc: {
      type: 'string',
      description: 'Approximate vehicle color in Persian if clearly visible (e.g. آبی, سفید, مشکی, نقره‌ای, کرم, زرد, قرمز), otherwise empty string',
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'Confidence in the extracted plate digits and letter',
    },
  },
  required: ['detected', 'part1', 'letter', 'part2', 'iranCode', 'vehicleType', 'colorDesc', 'confidence'],
};

function toPersianPlateDigits(input: string): string {
  const persianMap = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input || '').replace(/[0-9]/g, (d) => persianMap[Number(d)]);
}

function normalizeIranPlateLetter(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed === 'ه' || trimmed === 'هـ' || trimmed === 'ھ') return 'هـ';
  if (trimmed === 'ا' || trimmed === 'آ' || trimmed === 'الف') return 'الف';
  if (trimmed === 'ي') return 'ی';
  if (trimmed === 'ك') return 'ک';
  if (PLATE_ALLOWED_LETTERS.has(trimmed)) return trimmed;
  return trimmed.slice(0, 3);
}

app.post('/api/ai/scan-plate', async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }
    if (isReadOnlyRoleUser(authUser)) {
      return res.status(403).json({
        success: false,
        message: 'کاربر با دسترسی فقط‌خواندنی مجاز به استفاده از اسکن پلاک نیست.',
      });
    }
    const canOperatePlateScan =
      isAdminUser(authUser) ||
      authUser.role === 'warehouse' ||
      Boolean(authUser.permissions?.canManageInventory || authUser.permissions?.canCreateInvoice);
    if (!canOperatePlateScan) {
      return res.status(403).json({
        success: false,
        message: 'شما مجوز استفاده از اسکن پلاک خودرو را ندارید.',
      });
    }

    const { data: dbData } = await getLatestConvergedDatabase();
    const settings = dbData?.settings || {};
    if (settings?.aiPlateOcrEnabled === false) {
      return res.status(403).json({
        success: false,
        message: 'قابلیت خواندن خودکار پلاک در تنظیمات پنل مدیریت غیرفعال است.',
      });
    }

    const rawImageBase64 = String(req.body?.imageBase64 || '').trim();
    let mimeType = String(req.body?.mimeType || 'image/jpeg').trim().toLowerCase();
    if (!rawImageBase64) {
      return res.status(400).json({ success: false, message: 'تصویر پلاک ارسال نشده است.' });
    }

    // Strip optional data URI prefix if passed
    let base64Data = rawImageBase64;
    const dataUriMatch = rawImageBase64.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
    if (dataUriMatch) {
      mimeType = dataUriMatch[1].toLowerCase();
      base64Data = dataUriMatch[2].trim();
    }
    if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
      return res.status(400).json({
        success: false,
        message: 'فرمت تصویر پشتیبانی نمی‌شود. فقط JPG، PNG یا WebP مجاز است.',
      });
    }

    // Reject oversized payloads (> ~5MB decoded)
    const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
    if (estimatedBytes < 500 || estimatedBytes > 5 * 1024 * 1024) {
      return res.status(400).json({
        success: false,
        message: 'حجم تصویر نامعتبر است. لطفاً دوباره عکس بگیرید.',
      });
    }

    const provider = String(settings?.aiProvider || 'gemini').toLowerCase();
    const baseUrl = String(settings?.aiBaseUrl || '').trim();
    const apiKey =
      String(settings?.aiApiKey || '').trim() ||
      (provider === 'gemini' ? String(process.env.GEMINI_API_KEY || '').trim() : '');

    if (provider === 'gemini' && !apiKey) {
      return res.status(503).json({
        success: false,
        message: 'کلید هوش مصنوعی در پنل مدیریت تنظیم نشده است.',
      });
    }
    if (provider === 'openai' && !apiKey && !baseUrl) {
      return res.status(503).json({
        success: false,
        message: 'کلید API هوش مصنوعی در پنل مدیریت تنظیم نشده است.',
      });
    }

    const systemInstruction =
      'شما متخصص دقیق خواندن پلاک خودروهای ایران هستید. از روی تصویر ارسالی فقط اطلاعات قابل مشاهده را استخراج کنید و هیچ عددی را حدس نزنید.\n' +
      'ساختار پلاک ملی ایران از چپ به راست: [2 رقم: part1] [حرف فارسی: letter] [3 رقم: part2] [کد 2 رقمی ایران: iranCode].\n' +
      'اگر پلاک خوانا نیست یا در تصویر پلاکی وجود ندارد، detected را false بگذارید.\n' +
      'همه اعداد را فقط با ارقام انگلیسی (0-9) برگردانید.\n' +
      'نوع خودرو را در صورت دیده شدن از این گزینه‌ها انتخاب کنید: ' +
      PLATE_ALLOWED_VEHICLE_TYPES.join('، ') +
      '.';

    let parsed: any = null;

    if (provider === 'gemini') {
      const aiClient = createGeminiClient(apiKey);
      const visionModel = resolveGeminiExtractionModel(settings?.aiModel);
      const interaction = await withAiRetry(() =>
        aiClient.interactions.create({
          model: visionModel,
          store: false,
          system_instruction: systemInstruction,
          input: [
            {
              type: 'image',
              data: base64Data,
              mime_type: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
            },
            {
              type: 'text',
              text: 'شماره پلاک ایران، نوع احتمالی خودرو و رنگ آن را از تصویر استخراج کن.',
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: PLATE_OCR_JSON_SCHEMA,
          },
          ...(supportsThinkingConfig(visionModel)
            ? { generation_config: { thinking_level: 'low' as any } }
            : {}),
        })
      );
      parsed = parseJsonSafely((interaction as any)?.output_text || '{}');
    } else if (provider === 'openai' || provider === 'custom') {
      const chatModel = String(settings?.aiModel || 'gpt-4o-mini').trim();
      const chatUrl = await assertSafeOutboundUrlResolved(
        baseUrl ? `${baseUrl.replace(/\/$/, '')}/chat/completions` : 'https://api.openai.com/v1/chat/completions',
        { allowLocalProxy: false }
      );
      const chatRes = await withAiRetry(() =>
        fetch(chatUrl, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({
            model: chatModel,
            messages: [
              {
                role: 'system',
                content:
                  systemInstruction +
                  '\n\nفقط و فقط یک آبجکت JSON خالص با کلیدهای detected (boolean), part1, letter, part2, iranCode, vehicleType, colorDesc, confidence ("high"|"medium"|"low") برگردان.',
              },
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: 'پلاک خودرو، نوع احتمالی و رنگ آن را از این عکس بخوان.',
                  },
                  {
                    type: 'image_url',
                    image_url: {
                      url: `data:${mimeType};base64,${base64Data}`,
                    },
                  },
                ],
              },
            ],
            response_format: { type: 'json_object' },
          }),
          signal: AbortSignal.timeout(30000),
        })
      );
      const chatData = await chatRes.json().catch(() => ({}));
      if (!chatRes.ok) {
        throw new Error(chatData?.error?.message || `خطای سرویس هوش مصنوعی (${chatRes.status})`);
      }
      parsed = parseJsonSafely(chatData?.choices?.[0]?.message?.content || '{}');
    } else {
      return res.status(400).json({
        success: false,
        message: `ارائه‌دهنده هوش مصنوعی «${provider}» پشتیبانی نمی‌شود.`,
      });
    }

    const part1 = toAsciiDigits(String(parsed?.part1 || '')).replace(/\D/g, '').slice(0, 2);
    const letter = normalizeIranPlateLetter(String(parsed?.letter || ''));
    const part2 = toAsciiDigits(String(parsed?.part2 || '')).replace(/\D/g, '').slice(0, 3);
    const iranCode = toAsciiDigits(String(parsed?.iranCode || '')).replace(/\D/g, '').slice(0, 2);
    const rawVehicleType = String(parsed?.vehicleType || '').trim();
    const vehicleType = PLATE_ALLOWED_VEHICLE_TYPES.includes(rawVehicleType) ? rawVehicleType : '';
    const colorDesc = String(parsed?.colorDesc || '').trim().slice(0, 24);
    const confidence = ['high', 'medium', 'low'].includes(String(parsed?.confidence || ''))
      ? String(parsed.confidence)
      : 'medium';

    const hasValidPlate = Boolean(parsed?.detected !== false && part1.length === 2 && part2.length === 3 && letter);
    if (!hasValidPlate) {
      return res.status(200).json({
        success: false,
        message: 'پلاک واضحی در عکس پیدا نشد. نزدیک‌تر و با نور بهتر دوباره عکس بگیرید یا دستی وارد کنید.',
      });
    }

    const plateParts = `پلاک: ${toPersianPlateDigits(part1)} ${letter} ${toPersianPlateDigits(part2)} ایران ${iranCode ? toPersianPlateDigits(iranCode) : '••'}`;
    const formattedVehicleInfo = [
      vehicleType && vehicleType !== 'سایر / دستی' ? vehicleType : '',
      colorDesc ? `(${colorDesc})` : '',
      plateParts,
    ]
      .filter(Boolean)
      .join(' - ');

    return res.json({
      success: true,
      plate: {
        part1,
        letter,
        part2,
        iranCode,
        vehicleType,
        colorDesc,
        confidence,
        formattedPlate: `${part1} ${letter} ${part2}${iranCode ? ` ایران ${iranCode}` : ''}`,
        formattedVehicleInfo,
      },
    });
  } catch (err: any) {
    console.error('[AI Plate OCR] Error:', err?.message || err);
    return res.status(502).json({
      success: false,
      message: 'خطا در خواندن پلاک با هوش مصنوعی. لطفاً دوباره امتحان کنید یا دستی وارد نمایید.',
    });
  }
});

// 12.4.1 Test AI Connection & API Key
app.post('/api/ai/test-connection', requireAdmin, async (req, res) => {
  const startedAt = Date.now();
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const settings = dbData?.settings || {};

    const provider = req.body?.provider || settings?.aiProvider || 'gemini';
    const submittedKey = String(req.body?.apiKey || '').trim();
    const storedKey = String(settings?.aiApiKey || '').trim();
    const serverGeminiKey = String(process.env.GEMINI_API_KEY || '').trim();
    const apiKey = submittedKey || storedKey || (provider === 'gemini' ? serverGeminiKey : '');
    const usedServerKey = provider === 'gemini' && !submittedKey && !storedKey && Boolean(serverGeminiKey);
    const rawModel = String(req.body?.model || settings?.aiModel || '').trim();
    const baseUrl = String(req.body?.baseUrl || settings?.aiBaseUrl || '').trim();

    if (!apiKey && provider !== 'custom') {
      return res.status(400).json({
        success: false,
        error: 'کلید API هوش مصنوعی یافت نشد. برای Gemini می‌توانید متغیر GEMINI_API_KEY روی سرور تنظیم کنید یا کلید را ثبت نمایید.',
      });
    }

    if (provider === 'gemini') {
      const aiClient = createGeminiClient(apiKey);
      const testModel = resolveGeminiExtractionModel(rawModel);
      const response = await withAiRetry(() =>
        aiClient.models.generateContent({
          model: testModel,
          contents: 'Return JSON: {"status": "ok", "provider": "gemini"}',
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                status: { type: Type.STRING },
                provider: { type: Type.STRING },
              },
              required: ['status', 'provider'],
            },
            ...(supportsThinkingConfig(testModel)
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : {}),
          },
        })
      );

      const latencyMs = Date.now() - startedAt;
      const responseText = (response.text || '').trim();
      return res.json({
        success: true,
        provider: 'gemini',
        model: testModel,
        transcriptionModel: GEMINI_TRANSCRIPTION_MODEL,
        usedServerKey,
        latencyMs,
        message: `اتصال به Gemini (${testModel} + ${GEMINI_TRANSCRIPTION_MODEL}) با موفقیت برقرار شد (${latencyMs}ms).`,
        rawResponse: responseText,
      });
    } else if (provider === 'openai' || provider === 'custom') {
      const targetUrl = await assertSafeOutboundUrlResolved(
        baseUrl ? `${baseUrl.replace(/\/$/, '')}/chat/completions` : 'https://api.openai.com/v1/chat/completions',
        { allowLocalProxy: false }
      );
      const targetModel = rawModel || (provider === 'openai' ? 'gpt-4o-mini' : 'custom-model');

      const response = await fetch(targetUrl, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: targetModel,
          messages: [{ role: 'user', content: 'Respond strictly with JSON: {"status":"ok"}' }],
          max_tokens: 30,
        }),
        signal: AbortSignal.timeout(15000),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return res.status(400).json({
          success: false,
          error: data?.error?.message || `خطا در برقراری ارتباط با ${provider} (کد ${response.status})`,
        });
      }

      const latencyMs = Date.now() - startedAt;
      return res.json({
        success: true,
        provider,
        model: targetModel,
        latencyMs,
        message: `اتصال به سرویس ${provider} (${targetModel}) با موفقیت برقرار شد (${latencyMs}ms).`,
        data: data.choices?.[0]?.message?.content,
      });
    }

    return res.status(400).json({ success: false, error: 'ارائه‌دهنده هوش مصنوعی نامعتبر است.' });
  } catch (err: any) {
    console.error('[AI Test Connection] Error:', err);
    return res.status(500).json({
      success: false,
      error: formatAiErrorPersian(err),
    });
  }
});

// Helper function to extract structured inbound items from audio or text using configured AI
async function processVoiceWithAI(
  options: {
    audioBuffer?: Buffer;
    mimeType?: string;
    textInput?: string;
    captionHint?: string;
  },
  settings: any,
  existingProducts: any[]
): Promise<{
  transcript: string;
  items: Array<{
    productName: string;
    quantity: number;
    unit: string;
    unitPrice?: number;
    category?: string;
    notes?: string;
    matchedProductId?: string;
    matchedProductName?: string;
    matchedProductCode?: string;
    matchConfidence: 'exact' | 'fuzzy' | 'unmatched';
  }>;
  supplierName: string;
  engineUsed: string;
  transcriptionModel?: string;
  durationMs: number;
  rawJson?: any;
}> {
  const startedAt = Date.now();
  const provider = settings?.aiProvider || 'gemini';
  const apiKey = String(settings?.aiApiKey || (provider === 'gemini' ? process.env.GEMINI_API_KEY : '') || '').trim();
  const baseUrl = String(settings?.aiBaseUrl || '').trim();
  const autoMatchEnabled = settings?.aiVoiceAutoMatchProducts !== false;
  const customPrompt = String(settings?.aiCustomPrompt || '').trim();
  const captionHint = String(options.captionHint || '').trim();

  const buildExtractionInstruction = (rankedProducts: any[]) => {
    const compactCatalog = autoMatchEnabled
      ? rankedProducts.map((p: any) => ({
          id: p.id,
          name: p.name,
          code: p.code || '',
          unit: p.unit || 'عدد',
          category: p.category || '',
        }))
      : [];

    return [
      'تو دستیار دقیق انبارداری و ثبت حواله ورود کالا در کارگاه و فروشگاه به زبان فارسی هستی.',
      'از متن پیاده‌سازی‌شده (ویس یا پیام متنی انباردار)، تمامی اقلام ورودی کالا، مقدار عددی دقیق، واحد شمارش استاندارد فارسی، قیمت خرید واحد و دسته‌بندی (در صورت ذکر شدن)، توضیحات تکمیلی و نام تامین‌کننده/راننده را استخراج کن.',
      'قوانین مهم:',
      '۱. اعداد فارسی و گفتاری (مثل «ده تا»، «دو و نیم»، «پانزده») را به عدد لاتین معتبر تبدیل کن. مقدار حتماً باید عدد مثبت باشد.',
      '۲. واحد شمارش را دقیق و کوتاه بنویس (مثل: عدد، پاکت، کیسه، شاخه، متر، کیلوگرم، تن، کارتن، بسته، ورق، رول). اگر واحدی ذکر نشد از واحد کالای مرجع یا «عدد» استفاده کن.',
      '۳. اگر در متن کلماتی مثل «از شرکت ...»، «بارِ ...»، «از آقای ...»، «راننده آقای ...» آمده، آن را در supplierName قرار بده وگرنه خالی بگذار.',
      '۴. اگر برای قلمی قیمت خرید واحد یا فی خرید ذکر شده بود، عدد آن را در unitPrice قرار بده (وگرنه ۰ بگذار). اگر دسته‌بندی مشخص بود در category بنویس (وگرنه خالی بگذار).',
      autoMatchEnabled
        ? '۵. در صورت تطبیق قطعی یا بسیار نزدیک نام کالا با لیست مرجع انبار، شناسه دقیق id آن را در matchedProductId قرار بده. اگر مطمئن نیستی، matchedProductId را رشته خالی بگذار.'
        : '۵. تطبیق خودکار کالا غیرفعال است؛ matchedProductId را همیشه رشته خالی بگذار.',
      customPrompt ? `۶. واژگان و دستورالعمل اختصاصی کارگاه:\n${customPrompt}` : '',
      autoMatchEnabled && compactCatalog.length > 0
        ? `لیست کالاهای مرجع انبار (${compactCatalog.length} قلم مرتبط):\n${JSON.stringify(compactCatalog)}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  };

  let transcript = String(options.textInput || '').trim();
  let parsed: any = null;
  let engineUsed = '';
  let transcriptionModel: string | undefined;

  if (provider === 'gemini') {
    if (!apiKey) {
      throw new Error('کلید Gemini API در تنظیمات یا متغیر محیطی GEMINI_API_KEY یافت نشد.');
    }
    const aiClient = createGeminiClient(apiKey);
    const extractionModel = resolveGeminiExtractionModel(settings?.aiModel);
    engineUsed = `gemini:${extractionModel}`;

    // Stage 1: Dedicated speech-to-text transcription when audio is provided
    if (options.audioBuffer && options.audioBuffer.length > 0 && !transcript) {
      const preparedAudio = await convertAudioBufferToMp3(options.audioBuffer, options.mimeType || 'audio/ogg');
      const base64Audio = preparedAudio.buffer.toString('base64');

      const sttResult = await transcribeAudioWithGemini(
        base64Audio,
        preparedAudio.mimeType,
        apiKey,
        customPrompt
      );
      if (sttResult.transcript) {
        transcript = sttResult.transcript;
        transcriptionModel = sttResult.modelUsed || GEMINI_TRANSCRIPTION_MODEL;
      }

      // If Stage 1 failed to produce transcript, run direct multimodal structured extraction via Interactions API
      if (!transcript) {
        const rankedFallback = rankProductsForTranscript(captionHint, existingProducts, 120);
        const sysInst = buildExtractionInstruction(rankedFallback);
        const directPrompt = captionHint
          ? `فایل صوتی ورودی انبار همراه با کپشن: «${captionHint}». ابتدا دقیق به فارسی رونویسی کن و سپس اقلام را استخراج نما.`
          : 'این فایل صوتی ورودی انبار را دقیق به فارسی رونویسی کن و اقلام را در قالب JSON استخراج نما.';

        for (const modelCandidate of Array.from(new Set([extractionModel, 'gemini-helium']))) {
          try {
            transcriptionModel = modelCandidate;
            const directInteraction = await withAiRetry(() =>
              aiClient.interactions.create({
                model: modelCandidate,
                input: [
                  { type: 'audio', data: base64Audio, mime_type: preparedAudio.mimeType },
                  { type: 'text', text: directPrompt },
                ],
                system_instruction: sysInst,
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema: VOICE_EXTRACTION_INTERACTION_SCHEMA,
                },
                ...(supportsThinkingConfig(modelCandidate)
                  ? { generation_config: { thinking_level: 'low' as any } }
                  : {}),
                store: false,
              })
            );
            parsed = parseJsonSafely((directInteraction as any)?.output_text || '{}');
            transcript = String(parsed?.transcript || '').trim();
            if (parsed) break;
          } catch (directErr: any) {
            console.warn(`[AI Voice] Gemini direct extraction (${modelCandidate}) failed:`, directErr?.message);
          }
        }
      }
    }

    // Stage 2: High-precision structured JSON extraction using catalog pre-ranking on transcript
    if (!parsed) {
      const combinedQuery = [transcript, captionHint].filter(Boolean).join(' ');
      const rankedProducts = rankProductsForTranscript(combinedQuery, existingProducts, 120);
      const sysInst = buildExtractionInstruction(rankedProducts);
      const extractionPrompt = captionHint
        ? `متن گزارش ورودی کالا:\n«${transcript}»\n\nتوضیح/کپشن همراه پیام:\n«${captionHint}»`
        : `متن گزارش ورودی کالا:\n«${transcript}»`;

      let stage2Err: any = null;
      for (const modelCandidate of Array.from(new Set([extractionModel, 'gemini-helium']))) {
        try {
          const interactionRes = await withAiRetry(() =>
            aiClient.interactions.create({
              model: modelCandidate,
              input: extractionPrompt,
              system_instruction: sysInst,
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: VOICE_EXTRACTION_INTERACTION_SCHEMA,
              },
              ...(supportsThinkingConfig(modelCandidate)
                ? { generation_config: { thinking_level: 'low' as any } }
                : {}),
              store: false,
            })
          );
          parsed = parseJsonSafely((interactionRes as any)?.output_text || '{}');
          engineUsed = `gemini:${modelCandidate}`;
          break;
        } catch (err: any) {
          stage2Err = err;
          console.warn(`[AI Voice] Gemini Stage 2 (${modelCandidate}) failed:`, err?.message);
        }
      }

      if (!parsed && stage2Err) {
        throw stage2Err;
      }
      if (!transcript && parsed?.transcript) {
        transcript = String(parsed.transcript).trim();
      }
    }
  } else if (provider === 'openai' || provider === 'custom') {
    const rawModel = String(settings?.aiModel || '').trim();
    const chatModel = rawModel && !rawModel.toLowerCase().includes('whisper')
      ? rawModel
      : (provider === 'openai' ? 'gpt-4o-mini' : 'custom-model');
    engineUsed = `${provider}:${chatModel}`;

    const cleanBaseUrl = baseUrl
      ? baseUrl.replace(/\/+$/, '').replace(/\/chat\/completions$/i, '').replace(/\/audio\/transcriptions$/i, '')
      : '';
    const chatUrl = await assertSafeOutboundUrlResolved(
      cleanBaseUrl ? `${cleanBaseUrl}/chat/completions` : 'https://api.openai.com/v1/chat/completions',
      { allowLocalProxy: false }
    );

    // Stage 1: Transcribe audio via Whisper when supported, otherwise use built-in Gemini v1beta STT or multimodal input_audio
    if (options.audioBuffer && options.audioBuffer.length > 0 && !transcript) {
      transcriptionModel = 'whisper-1';
      const normalizedMime = String(options.mimeType || 'audio/ogg').split(';')[0].trim() || 'audio/ogg';
      const preparedAudio = await convertAudioBufferToMp3(options.audioBuffer, normalizedMime);
      const mp3OrOrigBase64 = preparedAudio.buffer.toString('base64');
      const isOpenRouterGateway = Boolean(cleanBaseUrl && /openrouter\.ai/i.test(cleanBaseUrl));
      const fallbackGeminiKey = String(process.env.GEMINI_API_KEY || '').trim();
      let whisperErrMsg = '';
      let fallbackDiag = '';
      let noSpeechDetected = false;

      if (!isOpenRouterGateway) {
        const whisperUrl = await assertSafeOutboundUrlResolved(
          cleanBaseUrl ? `${cleanBaseUrl}/audio/transcriptions` : 'https://api.openai.com/v1/audio/transcriptions',
          { allowLocalProxy: false }
        );
        const form = new FormData();
        const audioBlob = new Blob([new Uint8Array(preparedAudio.buffer)], { type: preparedAudio.mimeType });
        form.append('file', audioBlob, getAudioFilenameForMime(preparedAudio.mimeType));
        form.append('model', 'whisper-1');
        form.append('language', 'fa');
        if (customPrompt) {
          form.append('prompt', customPrompt.slice(0, 400));
        }

        try {
          const whisperRes = await fetch(whisperUrl, {
            method: 'POST',
            redirect: 'error',
            headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
            body: form,
            signal: AbortSignal.timeout(18000),
          });

          const whisperData = await whisperRes.json().catch(() => ({}));
          if (whisperRes.ok) {
            transcript = String(whisperData?.text || '').trim();
          } else {
            whisperErrMsg = String(whisperData?.error?.message || whisperRes.statusText || `HTTP ${whisperRes.status}`);
            if (whisperRes.status === 401 && !fallbackGeminiKey) {
              throw new Error(`خطا در رونویسی Whisper: ${whisperErrMsg}`);
            }
          }
        } catch (wErr: any) {
          whisperErrMsg = String(wErr?.message || wErr || 'خطای شبکه Whisper');
          if (!fallbackGeminiKey && !/unknown endpoint|not found|unsupported|404|405|501/i.test(whisperErrMsg)) {
            throw wErr;
          }
        }
      } else {
        whisperErrMsg = 'OpenRouter does not provide /v1/audio/transcriptions';
      }

      // Primary Fallback: Use built-in server Gemini v1beta audioAi (gemini-3.5-transcribe -> gemini-helium -> gemini-4-hydrogen)
      if (!transcript && fallbackGeminiKey) {
        const sttResult = await transcribeAudioWithGemini(
          mp3OrOrigBase64,
          preparedAudio.mimeType,
          fallbackGeminiKey,
          customPrompt
        );
        if (sttResult.transcript) {
          transcript = sttResult.transcript;
          transcriptionModel = sttResult.modelUsed;
        } else if (sttResult.noSpeechDetected) {
          noSpeechDetected = true;
        } else if (sttResult.lastError) {
          fallbackDiag = sttResult.lastError;
        }
      }

      // Secondary Fallback: Chat completions multimodal input_audio (supports mp3/wav only; skip unsupported raw ogg/webm when ffmpeg is missing)
      if (!transcript && !noSpeechDetected) {
        const isInputAudioSupportedFormat = preparedAudio.format === 'mp3' || preparedAudio.format === 'wav';
        if (!isInputAudioSupportedFormat) {
          fallbackDiag = `تبدیل فرمت صوتی (${preparedAudio.format}) به mp3 نیازمند نصب ffmpeg روی سرور است`;
          console.warn('[AI Voice] Skipping input_audio fallback because ffmpeg is unavailable for format:', preparedAudio.format);
        } else {
          const audioPromptText = [
            'متن این پیام صوتی فارسی کارگاهی/انبارداری را با دقت بالا و دقیقاً مطابق گفتار پیاده‌سازی کن.',
            'نام کالاها، اعداد، قیمت‌ها و واحدها را با دقت کامل بنویس. فقط متن رونویسی‌شده را برگردان.',
            customPrompt ? `راهنمای اصطلاحات کارگاه: ${customPrompt}` : '',
          ]
            .filter(Boolean)
            .join('\n');

          const candidateModels = isOpenRouterGateway
            ? Array.from(new Set([chatModel, 'google/gemini-2.5-flash', 'google/gemini-2.0-flash-001']))
            : [chatModel];

          const nonAudioRefusalRegex =
            /please upload|upload the audio|cannot (hear|listen|process|access) audio|do not have access to (audio|the audio)|don't have access to (audio|the audio)|unable to (hear|listen|process|transcribe) audio|no audio (was )?(provided|attached|uploaded)|send the audio|فایل صوتی ارسال نشده|امکان (شنیدن|پردازش) (فایل )?صوت/i;

          for (const candidateModel of candidateModels) {
            if (transcript) break;
            try {
              const audioChatRes = await fetch(chatUrl, {
                method: 'POST',
                redirect: 'error',
                headers: {
                  'Content-Type': 'application/json',
                  ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
                },
                body: JSON.stringify({
                  model: candidateModel,
                  messages: [
                    {
                      role: 'user',
                      content: [
                        { type: 'text', text: audioPromptText },
                        {
                          type: 'input_audio',
                          input_audio: {
                            data: mp3OrOrigBase64,
                            format: preparedAudio.format,
                          },
                        },
                      ],
                    },
                  ],
                }),
                signal: AbortSignal.timeout(15000),
              });
              const audioChatData = await audioChatRes.json().catch(() => ({}));
              if (audioChatRes.ok) {
                const candidateText = String(audioChatData?.choices?.[0]?.message?.content || '').trim();
                if (candidateText && !nonAudioRefusalRegex.test(candidateText)) {
                  transcript = candidateText;
                  transcriptionModel = `${candidateModel}:input_audio`;
                } else if (candidateText) {
                  fallbackDiag = 'مدل متنی انتخاب‌شده از ورودی صوتی پشتیبانی نمی‌کند';
                }
              } else {
                fallbackDiag = String(audioChatData?.error?.message || `HTTP ${audioChatRes.status}`);
                console.warn('[AI Voice] input_audio fallback failed:', candidateModel, fallbackDiag);
              }
            } catch (audioChatErr: any) {
              fallbackDiag = String(audioChatErr?.message || audioChatErr || '');
              console.warn('[AI Voice] input_audio fallback error:', candidateModel, fallbackDiag);
            }
          }
        }
      }

      if (!transcript) {
        if (noSpeechDetected) {
          throw new Error(
            'صدای گفتار واضحی در فایل صوتی تشخیص داده نشد. لطفاً نزدیک‌تر به میکروفون و کمی بلندتر صحبت کنید یا پیام را به‌صورت متنی با کلمه «ورود» ارسال نمایید.'
          );
        }
        throw new Error(
          `سرویس هوش مصنوعی انتخاب‌شده از رونویسی صوتی Whisper (/audio/transcriptions) پشتیبانی نمی‌کند${fallbackDiag ? ` (${fallbackDiag})` : whisperErrMsg ? ` (${whisperErrMsg})` : ''}. لطفاً در «پنل مدیریت › هوش مصنوعی»، ارائه‌دهنده را روی Gemini تنظیم کنید یا پیام را به‌صورت متنی با کلمه «ورود» ارسال نمایید.`
        );
      }
    }

    // Stage 2: Structured extraction
    const combinedQuery = [transcript, captionHint].filter(Boolean).join(' ');
    const rankedProducts = rankProductsForTranscript(combinedQuery, existingProducts, 120);
    const sysInst =
      buildExtractionInstruction(rankedProducts) +
      '\n\nفقط و فقط یک آبجکت JSON خالص با کلیدهای transcript, supplierName, items (شامل productName, quantity, unit, unitPrice, category, matchedProductId, notes) بازگردان.';

    const buildChatBody = (includeResponseFormat: boolean) =>
      JSON.stringify({
        model: chatModel,
        messages: [
          { role: 'system', content: sysInst },
          {
            role: 'user',
            content: captionHint
              ? `متن پیاده‌سازی‌شده: «${transcript}»\nکپشن همراه: «${captionHint}»`
              : `متن پیاده‌سازی‌شده: «${transcript}»`,
          },
        ],
        ...(includeResponseFormat ? { response_format: { type: 'json_object' } } : {}),
      });

    let chatRes = await withAiRetry(() =>
      fetch(chatUrl, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: buildChatBody(true),
        signal: AbortSignal.timeout(35000),
      })
    );

    let chatData = await chatRes.json().catch(() => ({}));
    if (!chatRes.ok && (chatRes.status === 400 || chatRes.status === 422)) {
      chatRes = await withAiRetry(() =>
        fetch(chatUrl, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: buildChatBody(false),
          signal: AbortSignal.timeout(35000),
        })
      );
      chatData = await chatRes.json().catch(() => ({}));
    }

    if (!chatRes.ok) {
      throw new Error(`خطا در استخراج اقلام: ${chatData?.error?.message || chatRes.statusText}`);
    }
    parsed = parseJsonSafely(chatData?.choices?.[0]?.message?.content || '{}');
  } else {
    throw new Error(`ارائه‌دهنده هوش مصنوعی «${provider}» پشتیبانی نمی‌شود.`);
  }

  // Post-AI normalization & deterministic catalog verification
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
  const normalizedItems = rawItems
    .map((raw: any) => {
      const productName = String(raw?.productName || '').trim();
      const qtyNum = Number(toAsciiDigits(String(raw?.quantity ?? '0')).replace(/[^\d.]/g, ''));
      if (!productName || !Number.isFinite(qtyNum) || qtyNum <= 0) return null;

      const { product: matched, confidence } = matchItemToCatalogProduct(
        { productName, matchedProductId: raw?.matchedProductId },
        existingProducts,
        autoMatchEnabled
      );

      const rawPrice = Number(toAsciiDigits(String(raw?.unitPrice ?? '0')).replace(/[^\d.]/g, ''));
      const cleanCategory = String(raw?.category || matched?.category || '').trim() || undefined;

      return {
        productName: matched ? matched.name : productName,
        quantity: Math.round(qtyNum * 1000) / 1000,
        unit: normalizeUnitPersian(raw?.unit || matched?.unit || 'عدد'),
        unitPrice: Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0,
        category: cleanCategory,
        notes: String(raw?.notes || '').trim() || undefined,
        matchedProductId: matched ? matched.id : undefined,
        matchedProductName: matched ? matched.name : undefined,
        matchedProductCode: matched ? matched.code : undefined,
        matchConfidence: confidence,
      };
    })
    .filter(Boolean) as Array<{
      productName: string;
      quantity: number;
      unit: string;
      unitPrice?: number;
      category?: string;
      notes?: string;
      matchedProductId?: string;
      matchedProductName?: string;
      matchedProductCode?: string;
      matchConfidence: 'exact' | 'fuzzy' | 'unmatched';
    }>;

  return {
    transcript: transcript || String(parsed?.transcript || 'بدون متن').trim(),
    supplierName: String(parsed?.supplierName || '').trim(),
    items: normalizedItems,
    engineUsed,
    transcriptionModel,
    durationMs: Date.now() - startedAt,
    rawJson: parsed,
  };
}

const INVOICE_PHOTO_JSON_SCHEMA = {
  type: 'object',
  properties: {
    supplierName: {
      type: 'string',
      description: 'نام فروشنده، شرکت یا تامین‌کننده درج‌شده در بالای فاکتور خرید (در صورت نبود، رشته خالی)',
    },
    invoiceNumber: {
      type: 'string',
      description: 'شماره فاکتور یا شماره پیش‌فاکتور/حواله (با ارقام انگلیسی؛ در صورت نبود، رشته خالی)',
    },
    invoiceDate: {
      type: 'string',
      description: 'تاریخ فاکتور به صورت شمسی YYYY/MM/DD (در صورت نبود، رشته خالی)',
    },
    summary: {
      type: 'string',
      description: 'خلاصه بسیار کوتاه فارسی از فاکتور خرید خوانده‌شده',
    },
    totalAmount: {
      type: 'number',
      description: 'جمع کل فاکتور به عدد (در صورت نبود، ۰)',
    },
    items: {
      type: 'array',
      description: 'تمامی ردیف‌های کالای درج‌شده در جدول فاکتور خرید',
      items: {
        type: 'object',
        properties: {
          productName: { type: 'string', description: 'شرح یا نام دقیق کالا به فارسی' },
          quantity: { type: 'number', description: 'تعداد یا مقدار عددی کالا (بزرگ‌تر از صفر)' },
          unit: { type: 'string', description: 'واحد شمارش (عدد، پاکت، کیسه، شاخه، متر، کیلوگرم، کارتن، بسته و...)' },
          unitPrice: { type: 'number', description: 'قیمت واحد کالا در صورت درج شدن روی فاکتور؛ در غیر این صورت ۰' },
          matchedProductId: { type: 'string', description: 'شناسه دقیق id از لیست مرجع انبار در صورت تطبیق قطعی یا بسیار نزدیک؛ وگرنه رشته خالی' },
          notes: { type: 'string', description: 'توضیح کوتاه ردیف مانند سایز، برند یا رنگ در صورت وجود' },
        },
        required: ['productName', 'quantity', 'unit'],
      },
    },
  },
  required: ['supplierName', 'invoiceNumber', 'summary', 'items'],
} as const;

async function processInvoicePhotoWithAI(
  options: {
    mediaBuffer: Buffer;
    mimeType: string;
    captionHint?: string;
  },
  settings: any,
  existingProducts: any[]
): Promise<{
  summary: string;
  supplierName: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalAmount: number;
  items: Array<{
    productName: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    notes?: string;
    matchedProductId?: string;
    matchedProductName?: string;
    matchedProductCode?: string;
    matchConfidence: 'exact' | 'fuzzy' | 'unmatched';
  }>;
  engineUsed: string;
  durationMs: number;
  rawJson?: any;
}> {
  const startedAt = Date.now();
  const provider = settings?.aiProvider || 'gemini';
  const apiKey = String(settings?.aiApiKey || (provider === 'gemini' ? process.env.GEMINI_API_KEY : '') || '').trim();
  const baseUrl = String(settings?.aiBaseUrl || '').trim();
  const autoMatchEnabled = settings?.aiVoiceAutoMatchProducts !== false;
  const customPrompt = String(settings?.aiCustomPrompt || '').trim();
  const captionHint = String(options.captionHint || '').trim();
  const rawMime = String(options.mimeType || 'image/jpeg').toLowerCase().trim();
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const isPdfDoc = normalizedMime === 'application/pdf';
  const base64Media = options.mediaBuffer.toString('base64');

  const compactCatalog = autoMatchEnabled
    ? existingProducts.slice(0, 180).map((p: any) => ({
        id: p.id,
        name: p.name,
        code: p.code || '',
        unit: p.unit || 'عدد',
      }))
    : [];

  const systemInstruction = [
    'تو متخصص دقیق خواندن (OCR) فاکتورهای خرید فارسی چاپی و دست‌نویس و تبدیل آن به حواله ورود کالا به انبار هستی.',
    'تمامی ردیف‌های کالا، تعداد، واحد شمارش، قیمت واحد، نام تامین‌کننده، شماره فاکتور و تاریخ را با دقت کامل استخراج کن.',
    'قوانین مهم:',
    '۱. اعداد فارسی و عربی را به عدد لاتین تبدیل کن. جداکننده هزارگان را حذف کن.',
    '۲. فقط اقلام واقعی جدول فاکتور را برگردان؛ ردیف‌های جمع کل، تخفیف، مالیات، حمل و توضیح پایانی را به عنوان کالا اضافه نکن.',
    '۳. اگر واحدی روی فاکتور مشخص نیست، از واحد کالای مرجع یا «عدد» استفاده کن.',
    '۴. اگر روی فاکتور دست‌نویس بخشی کمی ناخوانا بود، بهترین خوانش محتمل را بنویس و در notes اشاره کن.',
    autoMatchEnabled
      ? '۵. اگر نام هر کالا با یکی از کالاهای لیست مرجع انبار تطبیق قطعی یا بسیار نزدیک دارد، id آن را در matchedProductId قرار بده؛ در غیر این صورت رشته خالی بگذار.'
      : '۵. تطبیق خودکار غیرفعال است؛ matchedProductId را رشته خالی بگذار.',
    customPrompt ? `۶. واژگان و دستورالعمل اختصاصی فروشگاه:\n${customPrompt}` : '',
    autoMatchEnabled && compactCatalog.length > 0
      ? `لیست کالاهای مرجع انبار (${compactCatalog.length} قلم):\n${JSON.stringify(compactCatalog)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const userPrompt = captionHint
    ? `این ${isPdfDoc ? 'فایل PDF' : 'تصویر'} مربوط به یک فاکتور خرید است. توضیح/کپشن فرستنده: «${captionHint}». تمامی اقلام، مقادیر و مشخصات فاکتور را دقیق استخراج کن.`
    : `این ${isPdfDoc ? 'فایل PDF' : 'تصویر'} مربوط به یک فاکتور خرید است. تمامی اقلام، مقادیر، قیمت‌ها و مشخصات فاکتور را دقیق در قالب JSON استخراج کن.`;

  let parsed: any = null;
  let engineUsed = '';

  if (provider === 'gemini') {
    if (!apiKey) {
      throw new Error('کلید Gemini API در تنظیمات یا متغیر محیطی GEMINI_API_KEY یافت نشد.');
    }
    const aiClient = createGeminiClient(apiKey);
    const extractionModel = resolveGeminiExtractionModel(settings?.aiModel);
    engineUsed = `gemini:${extractionModel}`;

    const mediaBlock = isPdfDoc
      ? { type: 'document' as const, mime_type: 'application/pdf', data: base64Media }
      : { type: 'image' as const, mime_type: normalizedMime, data: base64Media };

    const interaction = await withAiRetry(() =>
      aiClient.interactions.create({
        model: extractionModel,
        input: [
          mediaBlock,
          { type: 'text', text: userPrompt },
        ],
        system_instruction: systemInstruction,
        generation_config: supportsThinkingConfig(extractionModel)
          ? { thinking_level: 'low' }
          : undefined,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: INVOICE_PHOTO_JSON_SCHEMA,
        },
        store: false,
      })
    );

    parsed = parseJsonSafely(interaction.output_text || '{}');
  } else if (provider === 'openai' || provider === 'custom') {
    if (isPdfDoc) {
      throw new Error('پردازش مستقیم فایل PDF فاکتور در این ارائه‌دهنده پشتیبانی نمی‌شود؛ لطفاً عکس فاکتور یا Gemini را انتخاب کنید.');
    }
    const rawModel = String(settings?.aiModel || '').trim();
    const chatModel = rawModel && !rawModel.toLowerCase().includes('whisper')
      ? rawModel
      : (provider === 'openai' ? 'gpt-4o-mini' : 'custom-model');
    engineUsed = `${provider}:${chatModel}`;

    const chatUrl = await assertSafeOutboundUrlResolved(
      baseUrl ? `${baseUrl.replace(/\/$/, '')}/chat/completions` : 'https://api.openai.com/v1/chat/completions',
      { allowLocalProxy: false }
    );

    const chatRes = await withAiRetry(() =>
      fetch(chatUrl, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: chatModel,
          messages: [
            {
              role: 'system',
              content:
                systemInstruction +
                '\n\nفقط و فقط یک آبجکت JSON خالص با کلیدهای supplierName, invoiceNumber, invoiceDate, summary, totalAmount, items (شامل productName, quantity, unit, unitPrice, matchedProductId, notes) بازگردان.',
            },
            {
              role: 'user',
              content: [
                { type: 'text', text: userPrompt },
                {
                  type: 'image_url',
                  image_url: { url: `data:${normalizedMime};base64,${base64Media}` },
                },
              ],
            },
          ],
          response_format: { type: 'json_object' },
        }),
        signal: AbortSignal.timeout(45000),
      })
    );

    const chatData = await chatRes.json().catch(() => ({}));
    if (!chatRes.ok) {
      throw new Error(`خطا در تحلیل تصویر فاکتور: ${chatData?.error?.message || chatRes.statusText}`);
    }
    parsed = parseJsonSafely(chatData?.choices?.[0]?.message?.content || '{}');
  } else {
    throw new Error(`ارائه‌دهنده هوش مصنوعی «${provider}» پشتیبانی نمی‌شود.`);
  }

  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
  const normalizedItems = rawItems
    .map((raw: any) => {
      const productName = String(raw?.productName || '').trim();
      const qtyNum = Number(toAsciiDigits(String(raw?.quantity ?? '0')).replace(/[^\d.]/g, ''));
      if (!productName || !Number.isFinite(qtyNum) || qtyNum <= 0) return null;

      const rawPrice = Number(toAsciiDigits(String(raw?.unitPrice ?? '0')).replace(/[^\d.]/g, ''));
      const unitPrice = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice) : 0;

      const { product: matched, confidence } = matchItemToCatalogProduct(
        { productName, matchedProductId: raw?.matchedProductId },
        existingProducts,
        autoMatchEnabled
      );

      return {
        productName: matched ? matched.name : productName,
        quantity: Math.round(qtyNum * 1000) / 1000,
        unit: normalizeUnitPersian(raw?.unit || matched?.unit || 'عدد'),
        unitPrice,
        notes: String(raw?.notes || '').trim() || undefined,
        matchedProductId: matched ? matched.id : undefined,
        matchedProductName: matched ? matched.name : undefined,
        matchedProductCode: matched ? matched.code : undefined,
        matchConfidence: confidence,
      };
    })
    .filter(Boolean) as Array<{
      productName: string;
      quantity: number;
      unit: string;
      unitPrice: number;
      notes?: string;
      matchedProductId?: string;
      matchedProductName?: string;
      matchedProductCode?: string;
      matchConfidence: 'exact' | 'fuzzy' | 'unmatched';
    }>;

  const rawTotal = Number(toAsciiDigits(String(parsed?.totalAmount ?? '0')).replace(/[^\d.]/g, ''));
  const totalAmount = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.round(rawTotal) : 0;

  return {
    summary: String(parsed?.summary || '').trim(),
    supplierName: String(parsed?.supplierName || '').trim(),
    invoiceNumber: toAsciiDigits(String(parsed?.invoiceNumber || '')).trim(),
    invoiceDate: toAsciiDigits(String(parsed?.invoiceDate || '')).trim(),
    totalAmount,
    items: normalizedItems,
    engineUsed,
    durationMs: Date.now() - startedAt,
    rawJson: parsed,
  };
}

// 12.4.2 Direct Voice / Text Analysis (for Live Test Studio in UI or direct audio upload)
app.post('/api/ai/process-voice', requireAdminOrInventory, async (req, res) => {
  const startedAt = Date.now();
  let activeProvider = 'gemini';
  let activeModel = '-';
  try {
    const { audioBase64, mimeType, text } = req.body || {};
    const cleanText = String(text || '').trim();

    if (!audioBase64 && !cleanText) {
      return res.status(400).json({ success: false, error: 'فایل صوتی یا متن نمونه برای تحلیل ارسال نشده است.' });
    }

    const { data: dbData } = await getLatestConvergedDatabase();
    const settings = dbData?.settings || {};
    activeProvider = String(settings?.aiProvider || 'gemini');
    activeModel = String(settings?.aiModel || '-');
    const products = Array.isArray(dbData?.products) ? dbData.products : [];

    let audioBuffer: Buffer | undefined;
    if (audioBase64) {
      const cleanBase64 = String(audioBase64).replace(/^data:[^,]*;base64,/i, '').trim();
      audioBuffer = Buffer.from(cleanBase64, 'base64');
      if (audioBuffer.length === 0) {
        return res.status(400).json({ success: false, error: 'فایل صوتی ارسالی خالی است.' });
      }
      if (audioBuffer.length > MAX_VOICE_AUDIO_BYTES) {
        return res.status(413).json({ success: false, error: 'حجم فایل صوتی بیش از حد مجاز (۱۵ مگابایت) است.' });
      }
    }

    const cleanMime = String(mimeType || 'audio/ogg').split(';')[0].trim() || 'audio/ogg';
    const result = await processVoiceWithAI(
      {
        audioBuffer,
        mimeType: cleanMime,
        textInput: cleanText || undefined,
      },
      settings,
      products
    );

    recordAiVoiceLog({
      source: 'studio_test',
      provider: activeProvider,
      model: result.engineUsed,
      transcriptionModel: result.transcriptionModel,
      durationMs: result.durationMs,
      status: 'success',
      itemCount: result.items.length,
      matchedCount: result.items.filter((i) => i.matchConfidence !== 'unmatched').length,
      sender: 'آزمایشگاه تست پنل مدیریت',
      transcriptPreview: result.transcript.slice(0, 120),
    });

    return res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('[AI Process Voice] Error:', err);
    const friendlyError = formatAiErrorPersian(err);
    recordAiVoiceLog({
      source: 'studio_test',
      provider: activeProvider,
      model: activeModel,
      durationMs: Date.now() - startedAt,
      status: 'error',
      itemCount: 0,
      matchedCount: 0,
      sender: 'آزمایشگاه تست پنل مدیریت',
      error: friendlyError,
    });
    return res.status(500).json({ success: false, error: friendlyError });
  }
});

// Helper to update a Telegram status message in-place (falls back to sendMessage if edit fails)
async function updateOrSendTelegramReply(
  botToken: string,
  chatId: number | string,
  replyToMessageId: number | undefined,
  statusMessageId: number | undefined,
  htmlText: string
): Promise<{ ok: boolean; messageId?: number }> {
  if (statusMessageId) {
    const edited = await callTelegramApi('editMessageText', {
      token: botToken,
      body: {
        chat_id: chatId,
        message_id: statusMessageId,
        text: htmlText,
        parse_mode: 'HTML',
      },
    });
    if (edited.ok) {
      return {
        ok: true,
        messageId: Number(edited?.data?.result?.message_id || statusMessageId) || statusMessageId,
      };
    }
  }
  const sent = await callTelegramApi('sendMessage', {
    token: botToken,
    body: {
      chat_id: chatId,
      ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}),
      text: htmlText,
      parse_mode: 'HTML',
    },
  });
  return {
    ok: Boolean(sent?.ok),
    messageId: Number(sent?.data?.result?.message_id || 0) || undefined,
  };
}

async function recordPendingTelegramMessagesOnReceipt(
  receiptId: string,
  pendingMessages: Array<{ chatId: string; messageId: number; isForwardedChannel?: boolean }>
) {
  if (!receiptId || pendingMessages.length === 0) return;
  try {
    await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const list = Array.isArray(currentDb.inboundReceipts) ? currentDb.inboundReceipts : [];
      const idx = list.findIndex((r: any) => r && r.id === receiptId);
      if (idx < 0) return;
      const existing = list[idx];
      if (existing.telegramPendingMessagesCleared || existing.status !== 'pending_verification') return;
      list[idx] = {
        ...existing,
        telegramPendingMessages: pendingMessages,
      };
      currentDb.inboundReceipts = list;
      currentDb.updatedAt = new Date().toISOString();
      await writeDatabaseAsync(currentDb, true, true);
      if (getPostgresStatus().connected) {
        await saveStateToPostgres(currentDb);
      }
    });
  } catch (err: any) {
    console.warn('[Telegram Webhook] Failed to record pending Telegram message IDs:', err?.message || err);
  }
}

function buildInboundReceiptConfirmTelegramHtml(receipt: any, settings: any): string {
  const storeName = String(settings?.storeName || 'سامانه بازرگانی و انبارداری');
  const hasDiscrepancy = receipt?.status === 'has_discrepancy' || Number(receipt?.totalDiscrepancy || 0) !== 0;
  const items = Array.isArray(receipt?.items) ? receipt.items : [];
  const itemsLines: string[] = [];
  if (items.length > 0) {
    itemsLines.push(`📦 <b>اقلام تاییدشده (${toPersianDigitsServer(items.length)} ردیف):</b>`);
    items.slice(0, 12).forEach((item: any, idx: number) => {
      const unit = item?.unit ? ` ${escapeTelegramHtml(String(item.unit))}` : '';
      const disc = Number(item?.discrepancy || 0);
      const diffNote = disc !== 0 ? ` (${disc > 0 ? '+' : ''}${toPersianDigitsServer(disc)} مغایرت)` : '';
      itemsLines.push(
        `  ▫️ ${toPersianDigitsServer(idx + 1)}. <b>${escapeTelegramHtml(String(item?.productName || '-'))}</b>: ${toPersianDigitsServer(Number(item?.receivedQuantity || 0))}${unit}${diffNote}`
      );
    });
    if (items.length > 12) {
      itemsLines.push(`  ▫️ <i>... و ${toPersianDigitsServer(items.length - 12)} قلم دیگر</i>`);
    }
  }

  return [
    `✅ <b>تایید ورود کالا به انبار</b>`,
    `▫️ شماره حواله: <code>#${escapeTelegramHtml(toPersianDigitsServer(receipt?.receiptNumber || '-'))}</code>`,
    receipt?.supplierName ? `▫️ تامین‌کننده: <b>${escapeTelegramHtml(String(receipt.supplierName))}</b>` : '',
    receipt?.purchaseInvoiceNumber
      ? `▫️ مرجع: <code>${escapeTelegramHtml(toPersianDigitsServer(receipt.purchaseInvoiceNumber))}</code>`
      : '',
    `▫️ وضعیت: ${hasDiscrepancy ? `⚠️ تایید با مغایرت (${toPersianDigitsServer(Math.abs(Number(receipt?.totalDiscrepancy || 0)))} واحد)` : '✅ تایید کامل و ثبت در کاردکس انبار'}`,
    `▫️ تعداد تحویل‌شده: <b>${toPersianDigitsServer(Number(receipt?.totalReceivedQuantity || 0))} از ${toPersianDigitsServer(Number(receipt?.totalExpectedQuantity || 0))} واحد</b>`,
    ...itemsLines,
    receipt?.verifiedBy ? `▫️ انباردار تاییدکننده: <b>${escapeTelegramHtml(String(receipt.verifiedBy))}</b>` : '',
    receipt?.verifiedDate ? `▫️ زمان تایید: ${escapeTelegramHtml(toPersianDigitsServer(receipt.verifiedDate))}` : '',
    receipt?.warehouseNotes ? `▫️ یادداشت انباردار: <i>«${escapeTelegramHtml(String(receipt.warehouseNotes))}»</i>` : '',
    storeName ? `🏪 <i>${escapeTelegramHtml(storeName)}</i>` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

// 12.4.2b Delete pending Telegram message(s) and send confirmation when an inbound receipt is approved
app.post('/api/telegram/complete-inbound-notification', async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    const isAllowed =
      Boolean(authUser) &&
      (isAdminUser(authUser) ||
        authUser?.role === 'warehouse' ||
        Boolean(authUser?.permissions?.canManageInventory));
    if (!isAllowed) {
      return res.status(403).json({
        success: false,
        error: 'شما مجوز ارسال تاییدیه ورود کالا به تلگرام را ندارید.',
      });
    }

    const receiptId = String(req.body?.receiptId || '').trim();
    if (!receiptId) {
      return res.status(400).json({ success: false, error: 'شناسه حواله ورود مشخص نشده است.' });
    }

    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};
    const botToken = sanitizeTelegramBotToken(
      serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN
    );
    const apiUrl = serverSettings?.telegramApiUrl;
    const proxyUrl = serverSettings?.telegramProxyUrl;

    if (!botToken) {
      return res.json({
        success: false,
        skipped: true,
        deletedCount: 0,
        sentChatIds: [],
        error: 'توکن ربات تلگرام تنظیم نشده است.',
      });
    }

    const list = Array.isArray(dbData?.inboundReceipts) ? dbData.inboundReceipts : [];
    const serverReceipt = list.find((r: any) => r && r.id === receiptId);

    // Authoritative check: receipt MUST exist on server (never fabricate/route unpersisted client snapshots)
    if (!serverReceipt) {
      return res.status(404).json({ success: false, error: 'حواله ورود در سرور یافت نشد.' });
    }

    const isTelegramOrigin =
      serverReceipt.source === 'telegram_photo' || serverReceipt.source === 'telegram_voice';
    // Routing metadata is strictly authoritative from serverReceipt (never from req.body.receiptSnapshot)
    const pendingListRaw = Array.isArray(serverReceipt.telegramPendingMessages)
      ? serverReceipt.telegramPendingMessages
      : [];

    if (!isTelegramOrigin && pendingListRaw.length === 0) {
      return res.json({
        success: true,
        skipped: true,
        deletedCount: 0,
        sentChatIds: [],
      });
    }

    // Collect messages to delete (avoid duplicate deleteMessage calls)
    const deletedKeys = new Set<string>();
    const targetChatIds = new Set<string>();
    let deletedCount = 0;
    const errors: string[] = [];

    for (const entry of pendingListRaw) {
      const cId = String(entry?.chatId || '').trim();
      const mId = Number(entry?.messageId || 0);
      if (!cId || !/^(?:-?\d+|@[a-zA-Z0-9_]{3,})$/.test(cId)) continue;
      targetChatIds.add(cId);
      if (mId > 0) {
        const key = `${cId}:${mId}`;
        if (deletedKeys.has(key)) continue;
        deletedKeys.add(key);
        try {
          const delRes = await callTelegramApi('deleteMessage', {
            token: botToken,
            apiUrl,
            proxyUrl,
            body: { chat_id: cId, message_id: mId },
          });
          if (delRes.ok) {
            deletedCount += 1;
          } else {
            console.warn('[Telegram] deleteMessage non-ok:', key, delRes?.data?.description);
          }
        } catch (delErr: any) {
          console.warn('[Telegram] deleteMessage error:', key, delErr?.message || delErr);
        }
      }
    }

    // Also include original sender chatId from authoritative serverReceipt
    const senderChatId = String(serverReceipt?.voiceSender?.chatId || '').trim();
    if (isTelegramOrigin && senderChatId && /^(?:-?\d+|@[a-zA-Z0-9_]{3,})$/.test(senderChatId)) {
      targetChatIds.add(senderChatId);
    }

    // If telegram auto-send confirm is enabled and default channel exists, ensure it's included too
    const defaultChannelChatId = String(
      serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || ''
    ).trim();
    const shouldIncludeDefaultChannel = Boolean(
      serverSettings?.telegramBotEnabled &&
        (serverSettings?.telegramAutoSendInboundReceiptConfirm ?? Boolean(serverSettings?.telegramAutoSendInboundReceipt)) &&
        defaultChannelChatId
    );
    if (shouldIncludeDefaultChannel && defaultChannelChatId) {
      targetChatIds.add(defaultChannelChatId);
    }

    // Build safe display snapshot preserving server identity/routing and sanitizing any immediate client verification summary
    const clientSnap = req.body?.receiptSnapshot && typeof req.body.receiptSnapshot === 'object' ? req.body.receiptSnapshot : null;
    const safeStatus =
      clientSnap?.status === 'confirmed' || clientSnap?.status === 'has_discrepancy'
        ? clientSnap.status
        : serverReceipt.status;
    const safeItems = Array.isArray(clientSnap?.items)
      ? clientSnap.items.slice(0, 100).map((it: any) => ({
          productName: String(it?.productName || '-').slice(0, 160),
          unit: it?.unit ? String(it.unit).slice(0, 30) : undefined,
          receivedQuantity: Math.max(0, Number(it?.receivedQuantity) || 0),
          discrepancy: Number.isFinite(Number(it?.discrepancy)) ? Number(it.discrepancy) : 0,
        }))
      : serverReceipt.items;
    const receiptForMessage = {
      ...serverReceipt,
      status: safeStatus,
      supplierName: clientSnap?.supplierName ? String(clientSnap.supplierName).slice(0, 160) : serverReceipt.supplierName,
      purchaseInvoiceNumber: clientSnap?.purchaseInvoiceNumber
        ? String(clientSnap.purchaseInvoiceNumber).slice(0, 80)
        : serverReceipt.purchaseInvoiceNumber,
      verifiedBy: clientSnap?.verifiedBy ? String(clientSnap.verifiedBy).slice(0, 120) : serverReceipt.verifiedBy,
      verifiedDate: clientSnap?.verifiedDate ? String(clientSnap.verifiedDate).slice(0, 60) : serverReceipt.verifiedDate,
      warehouseNotes: clientSnap?.warehouseNotes ? String(clientSnap.warehouseNotes).slice(0, 500) : serverReceipt.warehouseNotes,
      totalReceivedQuantity: Number.isFinite(Number(clientSnap?.totalReceivedQuantity))
        ? Math.max(0, Number(clientSnap.totalReceivedQuantity))
        : serverReceipt.totalReceivedQuantity,
      totalExpectedQuantity: Number.isFinite(Number(clientSnap?.totalExpectedQuantity))
        ? Math.max(0, Number(clientSnap.totalExpectedQuantity))
        : serverReceipt.totalExpectedQuantity,
      totalDiscrepancy: Number.isFinite(Number(clientSnap?.totalDiscrepancy))
        ? Number(clientSnap.totalDiscrepancy)
        : serverReceipt.totalDiscrepancy,
      items: safeItems,
    };

    // Always generate escaped confirmation HTML strictly on the server (never raw client HTML)
    const htmlMessage = buildInboundReceiptConfirmTelegramHtml(receiptForMessage, serverSettings).slice(0, 4096);

    const sentChatIds: string[] = [];
    for (const cId of targetChatIds) {
      try {
        let sendRes = await callTelegramApi('sendMessage', {
          token: botToken,
          apiUrl,
          proxyUrl,
          body: {
            chat_id: cId,
            text: htmlMessage,
            parse_mode: 'HTML',
          },
        });
        if (!sendRes.ok && sendRes?.data?.description?.includes("can't parse entities")) {
          sendRes = await callTelegramApi('sendMessage', {
            token: botToken,
            apiUrl,
            proxyUrl,
            body: {
              chat_id: cId,
              text: htmlMessage.replace(/<[^>]+>/g, ''),
            },
          });
        }
        if (sendRes.ok) {
          sentChatIds.push(cId);
        } else {
          errors.push(`${cId}: ${sendRes?.data?.description || 'خطا در ارسال پیام'}`);
        }
      } catch (sendErr: any) {
        errors.push(`${cId}: ${sendErr?.message || 'خطای شبکه'}`);
      }
    }

    // Clear pending message IDs atomically so subsequent edits don't try to re-delete
    if (serverReceipt) {
      await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const curList = Array.isArray(currentDb.inboundReceipts) ? currentDb.inboundReceipts : [];
        const idx = curList.findIndex((r: any) => r && r.id === receiptId);
        if (idx >= 0) {
          curList[idx] = {
            ...curList[idx],
            telegramPendingMessages: [],
            telegramPendingMessagesCleared: true,
          };
          currentDb.inboundReceipts = curList;
          currentDb.updatedAt = new Date().toISOString();
          await writeDatabaseAsync(currentDb, true, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(currentDb);
          }
        }
      });
    }

    return res.json({
      success: sentChatIds.length > 0 || deletedCount > 0,
      deletedCount,
      sentChatIds,
      errors,
    });
  } catch (err: any) {
    console.error('[Telegram] complete-inbound-notification error:', err);
    return res.status(500).json({
      success: false,
      deletedCount: 0,
      sentChatIds: [],
      error: err?.message || 'خطا در بروزرسانی پیام تلگرام',
    });
  }
});

// 12.4.3 Telegram Webhook Handler (Voice, Audio & /in Text Inbound with Deduplication, Auth & Atomic DB Sync)
app.post('/api/telegram/webhook', telegramWebhookLimiter, async (req, res) => {
  // Always acknowledge Telegram promptly so it never stalls or floods retries
  res.status(200).json({ ok: true });

  let activeBotToken = '';
  let activeChatId: number | string | undefined;
  let activeReplyMsgId: number | undefined;
  let statusMsgId: number | undefined;
  let senderLabel = 'کاربر تلگرام';
  const webhookStartedAt = Date.now();

  try {
    const update = req.body;
    if (!update || typeof update !== 'object') return;

    const message = update.message || update.edited_message;
    if (!message || !message.chat?.id) return;

    const { data: dbData } = await getLatestConvergedDatabase();
    const settings = dbData?.settings || {};

    // 1. Strictly verify webhook secret token (constant-time comparison; reject empty secret)
    const expectedSecret = String(settings?.telegramWebhookSecret || '').trim();
    const receivedSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '').trim();
    const expectedSecretHash = crypto.createHash('sha256').update(expectedSecret).digest();
    const receivedSecretHash = crypto.createHash('sha256').update(receivedSecret).digest();
    if (!expectedSecret || !receivedSecret || !crypto.timingSafeEqual(expectedSecretHash, receivedSecretHash)) {
      console.warn('[Telegram Webhook] Rejected request: missing or invalid secret token.');
      return;
    }

    const botToken = sanitizeTelegramBotToken(settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
    if (!botToken || !settings.telegramBotEnabled) {
      return;
    }
    activeBotToken = botToken;

    const chatId = message.chat.id;
    activeChatId = chatId;
    activeReplyMsgId = message.message_id;

    const sender = message.from || {};
    senderLabel =
      [sender.first_name, sender.last_name].filter(Boolean).join(' ').trim() ||
      (sender.username ? `@${sender.username}` : `چت ${chatId}`);

    const rawText = String(message.text || '').trim();
    const captionHint = String(message.caption || '').trim();

    // 2. Utility commands (/start, /help, /myid)
    if (rawText.startsWith('/myid') || rawText === '/id') {
      await callTelegramApi('sendMessage', {
        token: botToken,
        body: {
          chat_id: chatId,
          reply_to_message_id: message.message_id,
          text: [
            '🆔 <b>شناسه چت (Chat ID) شما:</b>',
            `<code>${escapeTelegramHtml(String(chatId))}</code>`,
            '',
            'برای محدودسازی دسترسی ثبت ویس در پنل مدیریت، این عدد را در بخش «چت‌های مجاز» وارد کنید.',
          ].join('\n'),
          parse_mode: 'HTML',
        },
      });
      return;
    }

    if (rawText.startsWith('/start') || rawText.startsWith('/help')) {
      const welcomeText = [
        '👋 <b>دستیار هوشمند ورود کالا به انبار</b>',
        '',
        '📸 <b>ثبت با عکس فاکتور خرید (جدید):</b>',
        'عکس یا فایل PDF فاکتور خرید را مستقیم در همین گروه ارسال کنید تا اقلام به‌صورت خودکار استخراج و حواله ورود کالا ثبت شود.',
        '',
        '🎙️ <b>ثبت با پیام صوتی (Voice):</b>',
        'کافیست ویس ورود کالا را بفرستید؛ مثلاً:',
        '<i>«سلام، امروز ۲۰ پاکت سیمان تیپ ۲ و ۵ شاخه لوله پلیکا از آقای رضایی وارد کارگاه شد.»</i>',
        '',
        '✍️ <b>ثبت با پیام متنی:</b>',
        'کافیست کلمه <b>ورود</b> را در ابتدای پیام بنویسید (یا از <code>/in</code> استفاده کنید)؛ مثلاً:',
        '<code>ورود ۲۰ پاکت سیمان تیپ ۲ و ۵ عدد کلید مینیاتوری از آقای رضایی</code>',
        '',
        `🆔 شناسه چت شما: <code>${escapeTelegramHtml(String(chatId))}</code>`,
      ].join('\n');

      await callTelegramApi('sendMessage', {
        token: botToken,
        body: { chat_id: chatId, text: welcomeText, parse_mode: 'HTML' },
      });
      return;
    }

    // 3. Determine if message is inbound audio, purchase invoice photo/document, or text starting with ورود (/in / /ورود)
    const isVoice = Boolean(message.voice);
    const isAudio = Boolean(message.audio);
    const docMime = String(message.document?.mime_type || '').toLowerCase().trim();
    const docFileName = String(message.document?.file_name || '').toLowerCase().trim();
    const isDocumentAudio = Boolean(message.document && docMime.startsWith('audio/'));
    const isPhoto = Array.isArray(message.photo) && message.photo.length > 0;
    const isInvoiceDoc = Boolean(
      message.document &&
      (/^(image\/(jpeg|jpg|png|webp|heic|heif)|application\/pdf)$/i.test(docMime) ||
        ((!docMime || docMime === 'application/octet-stream') && /\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(docFileName)))
    );
    const isPhotoInbound = isPhoto || isInvoiceDoc;
    const normalizedLeadText = rawText.replace(/^[\s\u200B-\u200D\uFEFF]+/, '');
    const textInboundMatch = normalizedLeadText.match(
      /^(?:\/(?:in|ورود)|ورود(?:\s+کالا)?)(?:[:：\-،\s]+)([\s\S]+)/i
    );
    const isTextInbound = Boolean(textInboundMatch && textInboundMatch[1]?.trim());

    if (!isVoice && !isAudio && !isDocumentAudio && !isPhotoInbound && !isTextInbound) {
      return;
    }

    // Check master enable flag
    if (settings.aiVoiceInboundEnabled === false) {
      await callTelegramApi('sendMessage', {
        token: botToken,
        body: {
          chat_id: chatId,
          reply_to_message_id: message.message_id,
          text: '⏸️ قابلیت ثبت هوشمند ورود کالا در تنظیمات سیستم غیرفعال است.',
          parse_mode: 'HTML',
        },
      });
      return;
    }

    // 4. Optional Chat ID Allowlist Enforcement (empty = all chats/users permitted)
    const allowedChatIds = parseAllowedChatIds(settings.aiVoiceAllowedChatIds);
    if (allowedChatIds.size > 0) {
      const normalizedChatId = String(chatId).trim().toLowerCase();
      const chatUsername = message.chat?.username ? `@${String(message.chat.username).trim().toLowerCase()}` : '';
      const senderId = sender?.id ? String(sender.id).trim().toLowerCase() : '';
      const senderUsername = sender?.username ? `@${String(sender.username).trim().toLowerCase()}` : '';
      const isAuthorizedChat =
        allowedChatIds.has(normalizedChatId) ||
        (chatUsername && allowedChatIds.has(chatUsername)) ||
        (senderId && allowedChatIds.has(senderId)) ||
        (senderUsername && allowedChatIds.has(senderUsername));

      if (!isAuthorizedChat) {
        await callTelegramApi('sendMessage', {
          token: botToken,
          body: {
            chat_id: chatId,
            reply_to_message_id: message.message_id,
            text: [
              '⛔ <b>دسترسی ثبت ورودی برای این چت فعال نیست.</b>',
              `شناسه چت شما: <code>${escapeTelegramHtml(String(chatId))}</code>`,
              'لطفاً این شناسه را برای مدیر سیستم ارسال کنید تا در لیست چت‌های مجاز ثبت شود.',
            ].join('\n'),
            parse_mode: 'HTML',
          },
        });
        return;
      }
    }

    // 5. Deduplication guard against Telegram webhook retries
    const bestPhoto = isPhoto ? message.photo[message.photo.length - 1] : null;
    const fileUniqueId =
      bestPhoto?.file_unique_id ||
      message.voice?.file_unique_id ||
      message.audio?.file_unique_id ||
      message.document?.file_unique_id ||
      '';
    const dedupKey = update.update_id
      ? `upd:${update.update_id}`
      : fileUniqueId
      ? `file:${chatId}:${fileUniqueId}`
      : `msg:${chatId}:${message.message_id}`;

    if (isDuplicateTelegramVoiceUpdate(dedupKey)) {
      console.log(`[Telegram Webhook] Skipping duplicate update (${dedupKey}).`);
      return;
    }

    // 6. Send single live status message (we will edit this same message upon completion or error)
    const ackText = isPhotoInbound
      ? '📸 <b>تصویر فاکتور خرید دریافت شد.</b>\nدر حال خواندن اقلام و تطبیق با انبار توسط هوش مصنوعی...'
      : isTextInbound
      ? '🤖 <b>پیام ورود کالا دریافت شد.</b>\nدر حال تحلیل هوشمند و تطبیق اقلام با انبار...'
      : '🎙️ <b>ویس شما دریافت شد.</b>\nدر حال رونویسی فارسی و استخراج اقلام ورودی به انبار...';

    const ackRes = await callTelegramApi('sendMessage', {
      token: botToken,
      body: {
        chat_id: chatId,
        reply_to_message_id: message.message_id,
        text: ackText,
        parse_mode: 'HTML',
      },
    });
    statusMsgId = ackRes?.data?.result?.message_id;

    // Shared Telegram media downloader with strict SSRF, file_path, MIME and size checks
    const downloadTelegramMedia = async (
      fileId: string,
      reportedSize: number,
      maxBytes: number,
      label: string
    ): Promise<Buffer> => {
      if (!fileId) {
        throw new Error(`شناسه ${label} در پیام تلگرام یافت نشد.`);
      }
      if (reportedSize > maxBytes) {
        throw new Error(`حجم ${label} بیش از حد مجاز (${Math.round(maxBytes / (1024 * 1024))} مگابایت) است.`);
      }
      const { ok: fileOk, data: fileInfo } = await callTelegramApi(`getFile?file_id=${encodeURIComponent(fileId)}`, {
        token: botToken,
      });
      const remotePath = String(fileInfo?.result?.file_path || '').trim();
      if (!fileOk || !remotePath || !/^[a-zA-Z0-9._\/-]+$/.test(remotePath) || remotePath.includes('..')) {
        throw new Error(`امکان دریافت آدرس معتبر ${label} از سرور تلگرام وجود نداشت.`);
      }
      const rawTgBaseUrl = String(settings.telegramApiUrl || process.env.TELEGRAM_API_URL || 'https://api.telegram.org')
        .trim()
        .replace(/\/+$/, '');
      const tgBaseUrl = (await assertSafeOutboundUrlResolved(rawTgBaseUrl, { allowLocalProxy: false })).replace(/\/+$/, '');
      const downloadUrl = `${tgBaseUrl}/file/bot${sanitizeTelegramBotToken(botToken)}/${remotePath}`;
      const proxyUrl = String(settings.telegramProxyUrl || '').trim();
      const dispatcher = await getTelegramDispatcher(proxyUrl);

      const downloadBufferWithHttpsFallback = (
        targetUrl: string,
        directIp?: string
      ): Promise<{ ok: boolean; status: number; buffer: Buffer }> =>
        new Promise((resolve, reject) => {
          try {
            const parsed = new URL(targetUrl);
            const req = https.request(
              {
                protocol: parsed.protocol,
                hostname: directIp || parsed.hostname,
                port: parsed.port || 443,
                path: parsed.pathname + parsed.search,
                method: 'GET',
                headers: {
                  Host: parsed.host,
                  Connection: 'close',
                },
                family: 4,
                servername: parsed.hostname,
                timeout: 30000,
              },
              (resp) => {
                const chunks: Buffer[] = [];
                let totalLen = 0;
                resp.on('data', (chunk) => {
                  const b = Buffer.from(chunk);
                  totalLen += b.length;
                  if (totalLen > maxBytes + 1024) {
                    req.destroy(new Error(`حجم ${label} بیش از ${Math.round(maxBytes / (1024 * 1024))} مگابایت است.`));
                    return;
                  }
                  chunks.push(b);
                });
                resp.on('end', () => {
                  const status = resp.statusCode || 500;
                  resolve({
                    ok: status >= 200 && status < 300,
                    status,
                    buffer: Buffer.concat(chunks),
                  });
                });
              }
            );
            req.on('timeout', () => req.destroy(new Error(`دانلود ${label} از تلگرام منقضی شد (Timeout).`)));
            req.on('error', reject);
            req.end();
          } catch (e) {
            reject(e);
          }
        });

      let buf: Buffer | null = null;
      let lastDownloadError: any = null;
      try {
        const mediaRes = await fetch(downloadUrl, {
          redirect: 'error',
          ...(dispatcher ? ({ dispatcher } as any) : {}),
          signal: AbortSignal.timeout(30000),
        });
        if (!mediaRes.ok) {
          throw new Error(`خطا در دانلود ${label} از تلگرام (کد ${mediaRes.status}).`);
        }
        buf = Buffer.from(await mediaRes.arrayBuffer());
      } catch (fetchErr: any) {
        lastDownloadError = fetchErr;
        if (proxyUrl && /(127\.0\.0\.1|localhost)/i.test(proxyUrl)) {
          try {
            const dockerHostProxy = proxyUrl.replace(/(127\.0\.0\.1|localhost)/i, 'host.docker.internal');
            const dockerDispatcher = await getTelegramDispatcher(dockerHostProxy);
            if (dockerDispatcher) {
              const retryRes = await fetch(downloadUrl, {
                redirect: 'error',
                dispatcher: dockerDispatcher,
                signal: AbortSignal.timeout(30000),
              } as any);
              if (retryRes.ok) {
                buf = Buffer.from(await retryRes.arrayBuffer());
              }
            }
          } catch (e) {
            lastDownloadError = e;
          }
        }
        if (!buf && !proxyUrl && tgBaseUrl.startsWith('https://')) {
          try {
            const fallbackRes = await downloadBufferWithHttpsFallback(downloadUrl);
            if (!fallbackRes.ok) {
              throw new Error(`خطا در دانلود ${label} از تلگرام (کد ${fallbackRes.status}).`);
            }
            buf = fallbackRes.buffer;
          } catch (e1) {
            lastDownloadError = e1;
            if (tgBaseUrl.includes('api.telegram.org')) {
              try {
                const directRes = await downloadBufferWithHttpsFallback(downloadUrl, '149.154.167.220');
                if (!directRes.ok) {
                  throw new Error(`خطا در دانلود ${label} از تلگرام (کد ${directRes.status}).`);
                }
                buf = directRes.buffer;
              } catch (e2) {
                lastDownloadError = e2;
              }
            }
          }
        }
      }

      if (!buf) {
        throw lastDownloadError || new Error(`خطا در دانلود ${label} از تلگرام.`);
      }
      if (buf.length === 0) {
        throw new Error(`${label} دانلودشده خالی بود.`);
      }
      if (buf.length > maxBytes) {
        throw new Error(`حجم ${label} بیش از ${Math.round(maxBytes / (1024 * 1024))} مگابایت است.`);
      }
      return buf;
    };

    const tehranNow = getTehranJalaliDateTime();
    const nowJalali = tehranNow.dateOnly;
    const nowTime = tehranNow.time.slice(0, 5);
    const productsList = Array.isArray(dbData?.products) ? dbData.products : [];

    // BRANCH A: Purchase Invoice Photo / Image Document / PDF
    if (isPhotoInbound) {
      const fileId = bestPhoto?.file_id || message.document?.file_id;
      const reportedSize = Number(bestPhoto?.file_size || message.document?.file_size || 0);
      const inferredExtMime = docFileName.endsWith('.pdf')
        ? 'application/pdf'
        : docFileName.endsWith('.png')
        ? 'image/png'
        : docFileName.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
      const mediaMime = isPhoto
        ? 'image/jpeg'
        : (docMime && docMime !== 'application/octet-stream' ? docMime : inferredExtMime);

      const mediaBuffer = await downloadTelegramMedia(
        fileId,
        reportedSize,
        MAX_INVOICE_MEDIA_BYTES,
        'تصویر فاکتور'
      );

      const photoResult = await processInvoicePhotoWithAI(
        {
          mediaBuffer,
          mimeType: mediaMime,
          captionHint: captionHint || undefined,
        },
        settings,
        productsList
      );

      if (!photoResult.items || photoResult.items.length === 0) {
        recordAiVoiceLog({
          source: 'telegram_photo',
          provider: settings?.aiProvider || 'gemini',
          model: photoResult.engineUsed,
          durationMs: Date.now() - webhookStartedAt,
          status: 'error',
          itemCount: 0,
          matchedCount: 0,
          sender: senderLabel,
          transcriptPreview: (photoResult.summary || captionHint || 'تصویر فاکتور').slice(0, 120),
          error: 'هیچ ردیف کالایی در تصویر فاکتور تشخیص داده نشد',
        });

        await updateOrSendTelegramReply(
          botToken,
          chatId,
          message.message_id,
          statusMsgId,
          [
            '⚠️ <b>هیچ قلم کالایی در تصویر ارسالی تشخیص داده نشد.</b>',
            photoResult.summary ? `\n📝 <i>${escapeTelegramHtml(photoResult.summary)}</i>` : '',
            '',
            '💡 لطفاً عکسی واضح‌تر، با نور مناسب و به‌صورت مستقیم از جدول فاکتور خرید ارسال کنید.',
          ]
            .filter(Boolean)
            .join('\n')
        );
        return;
      }

      const receiptCode = `REC-PH-${Date.now().toString().slice(-5)}`;
      const inboundItems = photoResult.items.map((it, idx) => {
        const matched = it.matchedProductId
          ? productsList.find((p: any) => p && p.id === it.matchedProductId)
          : null;
        const catalogPrice = matched ? Number(matched.buyPrice || matched.purchasePrice || 0) : 0;

        return {
          id: `item-${Date.now()}-${idx}`,
          productId: matched ? matched.id : `photo-prod-${Date.now()}-${idx}`,
          productName: matched ? matched.name : it.productName,
          productCode: matched ? (matched.code || `PH-${idx + 1}`) : 'NEW-PHOTO',
          unit: it.unit || matched?.unit || 'عدد',
          expectedQuantity: Number(it.quantity) || 1,
          receivedQuantity: Number(it.quantity) || 1,
          discrepancy: 0,
          discrepancyReason: it.notes || '',
          buyPrice: it.unitPrice > 0 ? it.unitPrice : catalogPrice,
          matchConfidence: it.matchConfidence,
        };
      });

      const allMatched = inboundItems.every((it) => it.matchConfidence !== 'unmatched');
      const autoConfirmAllowed = settings.aiVoiceRequireAdminApproval === false && allMatched;
      const summaryText =
        photoResult.summary ||
        `فاکتور خرید${photoResult.invoiceNumber ? ` شماره ${photoResult.invoiceNumber}` : ''}${photoResult.supplierName ? ` از ${photoResult.supplierName}` : ''} (${inboundItems.length} قلم کالا)`;

      const parsedInvoiceDateMatch = String(photoResult.invoiceDate || '')
        .trim()
        .match(/^(1[34]\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
      const safePhotoDate = parsedInvoiceDateMatch
        ? `${parsedInvoiceDateMatch[1]}/${parsedInvoiceDateMatch[2].padStart(2, '0')}/${parsedInvoiceDateMatch[3].padStart(2, '0')}`
        : nowJalali;

      const newReceipt: any = {
        id: `inb-photo-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        receiptNumber: receiptCode,
        purchaseInvoiceId: '',
        purchaseInvoiceNumber: photoResult.invoiceNumber || 'عکس-تلگرام',
        supplierName: photoResult.supplierName || `${senderLabel} (تلگرام)`,
        date: safePhotoDate,
        status: autoConfirmAllowed ? 'confirmed' : 'pending_verification',
        ...(autoConfirmAllowed ? { verifiedDate: nowJalali, verifiedBy: 'تایید خودکار هوش مصنوعی' } : {}),
        items: inboundItems,
        totalExpectedQuantity: inboundItems.reduce((sum, i) => sum + i.expectedQuantity, 0),
        totalReceivedQuantity: inboundItems.reduce((sum, i) => sum + i.receivedQuantity, 0),
        totalDiscrepancy: 0,
        source: 'telegram_photo',
        ocrSummary: summaryText,
        voiceSender: {
          userId: sender.id,
          username: sender.username,
          firstName: senderLabel,
          chatId,
        },
        ...(!autoConfirmAllowed && statusMsgId
          ? { telegramPendingMessages: [{ chatId: String(chatId), messageId: Number(statusMsgId) }] }
          : {}),
        createdByName: senderLabel,
        notes: `ثبت هوشمند از تصویر فاکتور خرید تلگرام (${senderLabel}).${photoResult.invoiceNumber ? ` شماره فاکتور: ${photoResult.invoiceNumber}.` : ''}${photoResult.totalAmount > 0 ? ` جمع فاکتور: ${photoResult.totalAmount.toLocaleString('fa-IR')}.` : ''}${captionHint ? ` توضیح فرستنده: «${captionHint}»` : ''}`,
        warehouseNotes: autoConfirmAllowed
          ? 'ثبت و افزایش موجودی خودکار بر اساس تنظیمات هوش مصنوعی'
          : 'استخراج‌شده از عکس فاکتور خرید — در انتظار بررسی و تایید انباردار',
        createdAt: nowJalali,
        createdAtMs: Date.now(),
        updatedAt: nowJalali,
      };

      await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const currentReceipts = Array.isArray(currentDb.inboundReceipts) ? [...currentDb.inboundReceipts] : [];
        currentReceipts.unshift(newReceipt);
        currentDb.inboundReceipts = currentReceipts;

        if (autoConfirmAllowed && Array.isArray(currentDb.products)) {
          const currentMovements = Array.isArray(currentDb.movements) ? [...currentDb.movements] : [];
          for (const item of inboundItems) {
            const prodIdx = currentDb.products.findIndex((p: any) => p && p.id === item.productId);
            if (prodIdx >= 0) {
              const prevStock = Number(currentDb.products[prodIdx].stock) || 0;
              const nextStock = prevStock + item.receivedQuantity;
              currentDb.products[prodIdx] = {
                ...currentDb.products[prodIdx],
                stock: nextStock,
                updatedAt: nowJalali,
              };
              currentMovements.unshift({
                id: `mov-ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                productId: item.productId,
                productName: item.productName,
                type: 'purchase',
                quantity: item.receivedQuantity,
                remainingStock: nextStock,
                invoiceNumber: receiptCode,
                date: nowJalali,
                note: `ورود خودکار از عکس فاکتور خرید تلگرام (${receiptCode}) توسط ${senderLabel}`,
              });
            }
          }
          currentDb.movements = currentMovements;
        }

        const currentLogs = Array.isArray(currentDb.activityLogs) ? [...currentDb.activityLogs] : [];
        currentLogs.unshift({
          id: `log-ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userId: 'telegram-bot',
          userName: senderLabel,
          userRole: 'system',
          userRoleTitle: 'دستیار هوشمند تلگرام',
          category: 'warehouse',
          actionType: autoConfirmAllowed ? 'telegram_photo_inbound_auto' : 'telegram_photo_inbound_pending',
          actionTitle: autoConfirmAllowed ? 'ثبت و تایید خودکار ورود از عکس فاکتور' : 'ثبت حواله ورود از عکس فاکتور (در انتظار تایید)',
          details: `حواله ${receiptCode} شامل ${inboundItems.length} قلم کالا از عکس فاکتور ارسالی ${senderLabel}`,
          timestamp: `${nowJalali} - ${nowTime}`,
          dateOnly: nowJalali,
          createdAtMs: Date.now(),
          severity: allMatched ? 'info' : 'warning',
          entityType: 'inbound_receipt',
          entityId: newReceipt.id,
          entityLabel: receiptCode,
        });
        currentDb.activityLogs = currentLogs.slice(0, 2000);

        currentDb.updatedAt = new Date().toISOString();
        await writeDatabaseAsync(currentDb, true, true);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(currentDb);
        }
      });

      const matchedCount = inboundItems.filter((i) => i.matchConfidence !== 'unmatched').length;
      const totalDurationMs = Date.now() - webhookStartedAt;

      recordAiVoiceLog({
        source: 'telegram_photo',
        provider: settings?.aiProvider || 'gemini',
        model: photoResult.engineUsed,
        durationMs: totalDurationMs,
        status: 'success',
        itemCount: inboundItems.length,
        matchedCount,
        sender: senderLabel,
        transcriptPreview: summaryText.slice(0, 120),
      });

      const itemsSummary = inboundItems
        .map((it, idx) => {
          const badge = it.matchConfidence === 'exact' ? '✅' : it.matchConfidence === 'fuzzy' ? '🔎' : '🆕';
          const priceNote = it.buyPrice > 0 ? ` • فی ${it.buyPrice.toLocaleString('fa-IR')}` : '';
          return `  ${idx + 1}. ${badge} <b>${escapeTelegramHtml(it.productName)}</b>: ${it.expectedQuantity} ${escapeTelegramHtml(it.unit)}${priceNote}`;
        })
        .join('\n');

      const unmatchedNote =
        matchedCount < inboundItems.length
          ? '\n⚠️ <i>اقلام با علامت 🆕 در انبار تطبیق قطعی نداشتند و هنگام تایید قابل اتصال به کالای موجود هستند.</i>'
          : '';

      const replyText = [
        `📸 <b>حواله ورود کالا از عکس فاکتور ثبت شد</b> (<code>${escapeTelegramHtml(receiptCode)}</code>)`,
        photoResult.invoiceNumber ? `🧾 <b>شماره فاکتور:</b> <code>${escapeTelegramHtml(photoResult.invoiceNumber)}</code>` : '',
        photoResult.supplierName ? `🏢 <b>تامین‌کننده:</b> ${escapeTelegramHtml(photoResult.supplierName)}` : '',
        photoResult.totalAmount > 0 ? `💰 <b>جمع کل فاکتور:</b> ${photoResult.totalAmount.toLocaleString('fa-IR')}` : '',
        senderLabel ? `👨‍💼 <b>ثبت‌کننده:</b> <b>${escapeTelegramHtml(senderLabel)}</b>` : '',
        '',
        `📦 <b>اقلام استخراج‌شده (${inboundItems.length} ردیف):</b>`,
        itemsSummary,
        unmatchedNote,
        '',
        autoConfirmAllowed
          ? '🟢 <b>وضعیت:</b> تایید خودکار انجام شد و موجودی انبار به‌روزرسانی گردید.'
          : '⏳ <b>وضعیت:</b> در انتظار بررسی و تایید نهایی در بخش «انبارداری › حواله‌های ورود»',
        `⚡ زمان پردازش: ${(totalDurationMs / 1000).toFixed(1)} ثانیه`,
      ]
        .filter((line) => line !== '')
        .join('\n');

      const replyResult = await updateOrSendTelegramReply(botToken, chatId, message.message_id, statusMsgId, replyText);
      const pendingPhotoMsgs: Array<{ chatId: string; messageId: number; isForwardedChannel?: boolean }> = [];
      if (!autoConfirmAllowed && replyResult.messageId) {
        pendingPhotoMsgs.push({ chatId: String(chatId), messageId: replyResult.messageId });
      }

      const defaultChannelChatId = String(settings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();
      const shouldForwardWebhookInbound = autoConfirmAllowed
        ? (settings?.telegramAutoSendInboundReceiptConfirm ?? Boolean(settings?.telegramAutoSendInboundReceipt))
        : (settings?.telegramAutoSendInboundReceiptIssue ?? Boolean(settings?.telegramAutoSendInboundReceipt));
      if (
        settings?.telegramBotEnabled &&
        shouldForwardWebhookInbound &&
        defaultChannelChatId &&
        defaultChannelChatId !== String(chatId).trim()
      ) {
        const fwdRes = await callTelegramApi('sendMessage', {
          token: botToken,
          apiUrl: settings?.telegramApiUrl,
          proxyUrl: settings?.telegramProxyUrl,
          body: {
            chat_id: defaultChannelChatId,
            text: replyText,
            parse_mode: 'HTML',
          },
        }).catch((e) => {
          console.warn('[Telegram Webhook] Forward photo inbound notification error:', e);
          return null;
        });
        const fwdMsgId = Number(fwdRes?.data?.result?.message_id || 0);
        if (!autoConfirmAllowed && fwdRes?.ok && fwdMsgId > 0) {
          pendingPhotoMsgs.push({
            chatId: String(defaultChannelChatId),
            messageId: fwdMsgId,
            isForwardedChannel: true,
          });
        }
      }
      if (!autoConfirmAllowed && pendingPhotoMsgs.length > 0) {
        const seededMatches =
          pendingPhotoMsgs.length === 1 &&
          statusMsgId &&
          pendingPhotoMsgs[0].chatId === String(chatId) &&
          pendingPhotoMsgs[0].messageId === Number(statusMsgId);
        if (!seededMatches) {
          await recordPendingTelegramMessagesOnReceipt(newReceipt.id, pendingPhotoMsgs);
        }
      }
      return;
    }

    // BRANCH B: Voice / Audio / Text /in Inbound
    let audioBuffer: Buffer | undefined;
    let mimeType = 'audio/ogg';

    if (!isTextInbound) {
      const fileId = message.voice?.file_id || message.audio?.file_id || message.document?.file_id;
      const reportedSize = Number(message.voice?.file_size || message.audio?.file_size || message.document?.file_size || 0);
      mimeType = message.voice?.mime_type || message.audio?.mime_type || message.document?.mime_type || 'audio/ogg';
      audioBuffer = await downloadTelegramMedia(
        fileId,
        reportedSize,
        MAX_VOICE_AUDIO_BYTES,
        'فایل صوتی'
      );
    }

    // 7. Run optimized AI extraction
    const aiResult = await processVoiceWithAI(
      {
        audioBuffer,
        mimeType,
        textInput: isTextInbound ? textInboundMatch?.[1]?.trim() : undefined,
        captionHint: captionHint || undefined,
      },
      settings,
      productsList
    );

    if (!aiResult.items || aiResult.items.length === 0) {
      recordAiVoiceLog({
        source: isTextInbound ? 'telegram_text' : 'telegram_voice',
        provider: settings?.aiProvider || 'gemini',
        model: aiResult.engineUsed,
        transcriptionModel: aiResult.transcriptionModel,
        durationMs: Date.now() - webhookStartedAt,
        status: 'error',
        itemCount: 0,
        matchedCount: 0,
        sender: senderLabel,
        transcriptPreview: aiResult.transcript.slice(0, 120),
        error: 'هیچ قلم کالایی تشخیص داده نشد',
      });

      await updateOrSendTelegramReply(
        botToken,
        chatId,
        message.message_id,
        statusMsgId,
        [
          '⚠️ <b>هیچ قلم کالایی در این پیام تشخیص داده نشد.</b>',
          '',
          '📝 <b>متن پیاده‌سازی‌شده:</b>',
          `<i>«${escapeTelegramHtml(aiResult.transcript)}»</i>`,
          '',
          '💡 لطفاً نام کالا و تعداد آن را واضح‌تر بیان کنید (مثال: «۱۰ پاکت سیمان تیپ ۲»).',
        ].join('\n')
      );
      return;
    }

    // 8. Build InboundReceipt & save atomically with proper revision increment, checksum & ActivityLog
    const receiptCode = `REC-VC-${Date.now().toString().slice(-5)}`;

    const inboundItems = aiResult.items.map((it, idx) => {
      const matched = it.matchedProductId
        ? productsList.find((p: any) => p && p.id === it.matchedProductId)
        : null;
      const catalogPrice = matched ? Number(matched.buyPrice || matched.purchasePrice || 0) : 0;
      const resolvedCategory = matched?.category || it.category || '';

      return {
        id: `item-${Date.now()}-${idx}`,
        productId: matched ? matched.id : `voice-prod-${Date.now()}-${idx}`,
        productName: matched ? matched.name : it.productName,
        productCode: matched ? (matched.code || `VC-${idx + 1}`) : 'NEW-VOICE',
        unit: it.unit || matched?.unit || 'عدد',
        ...(resolvedCategory ? { category: resolvedCategory } : {}),
        expectedQuantity: Number(it.quantity) || 1,
        receivedQuantity: Number(it.quantity) || 1,
        discrepancy: 0,
        discrepancyReason: '',
        buyPrice: it.unitPrice && it.unitPrice > 0 ? it.unitPrice : catalogPrice,
        matchConfidence: it.matchConfidence,
      };
    });

    const allMatched = inboundItems.every((it) => it.matchConfidence !== 'unmatched');
    const autoConfirmAllowed = settings.aiVoiceRequireAdminApproval === false && allMatched;

    const newReceipt: any = {
      id: `inb-voice-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      receiptNumber: receiptCode,
      purchaseInvoiceId: '',
      purchaseInvoiceNumber: isTextInbound ? 'متنی-تلگرام' : 'صوتی-تلگرام',
      supplierName: aiResult.supplierName || `${senderLabel} (تلگرام)`,
      date: nowJalali,
      status: autoConfirmAllowed ? 'confirmed' : 'pending_verification',
      ...(autoConfirmAllowed ? { verifiedDate: nowJalali, verifiedBy: 'تایید خودکار هوش مصنوعی' } : {}),
      items: inboundItems,
      totalExpectedQuantity: inboundItems.reduce((sum, i) => sum + i.expectedQuantity, 0),
      totalReceivedQuantity: inboundItems.reduce((sum, i) => sum + i.receivedQuantity, 0),
      totalDiscrepancy: 0,
      source: 'telegram_voice',
      voiceTranscription: aiResult.transcript,
      voiceSender: {
        userId: sender.id,
        username: sender.username,
        firstName: senderLabel,
        chatId,
      },
      ...(!autoConfirmAllowed && statusMsgId
        ? { telegramPendingMessages: [{ chatId: String(chatId), messageId: Number(statusMsgId) }] }
        : {}),
      createdByName: senderLabel,
      notes: `ثبت هوشمند از ${isTextInbound ? 'پیام متنی' : 'ویس'} تلگرام (${senderLabel}). متن: «${aiResult.transcript}»`,
      warehouseNotes: autoConfirmAllowed
        ? 'ثبت و افزایش موجودی خودکار بر اساس تنظیمات هوش مصنوعی'
        : 'در انتظار بررسی و تایید نهایی مدیر یا انباردار',
      createdAt: nowJalali,
      createdAtMs: Date.now(),
      updatedAt: nowJalali,
    };

    await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const currentReceipts = Array.isArray(currentDb.inboundReceipts) ? [...currentDb.inboundReceipts] : [];
      currentReceipts.unshift(newReceipt);
      currentDb.inboundReceipts = currentReceipts;

      // If auto-approval is enabled AND every item matched an existing warehouse product, update stock & kardex atomically
      if (autoConfirmAllowed && Array.isArray(currentDb.products)) {
        const currentMovements = Array.isArray(currentDb.movements) ? [...currentDb.movements] : [];
        for (const item of inboundItems) {
          const prodIdx = currentDb.products.findIndex((p: any) => p && p.id === item.productId);
          if (prodIdx >= 0) {
            const prevStock = Number(currentDb.products[prodIdx].stock) || 0;
            const nextStock = prevStock + item.receivedQuantity;
            currentDb.products[prodIdx] = {
              ...currentDb.products[prodIdx],
              stock: nextStock,
              updatedAt: nowJalali,
            };
            currentMovements.unshift({
              id: `mov-vc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              productId: item.productId,
              productName: item.productName,
              type: 'purchase',
              quantity: item.receivedQuantity,
              remainingStock: nextStock,
              invoiceNumber: receiptCode,
              date: nowJalali,
              note: `ورود خودکار از ${isTextInbound ? 'پیام متنی' : 'ویس'} تلگرام (${receiptCode}) توسط ${senderLabel}`,
            });
          }
        }
        currentDb.movements = currentMovements;
      }

      // Append Activity Log entry
      const currentLogs = Array.isArray(currentDb.activityLogs) ? [...currentDb.activityLogs] : [];
      currentLogs.unshift({
        id: `log-vc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId: 'telegram-bot',
        userName: senderLabel,
        userRole: 'system',
        userRoleTitle: isTextInbound ? 'دستیار متنی تلگرام' : 'دستیار صوتی تلگرام',
        category: 'warehouse',
        actionType: autoConfirmAllowed ? 'telegram_voice_inbound_auto' : 'telegram_voice_inbound_pending',
        actionTitle: autoConfirmAllowed
          ? (isTextInbound ? 'ثبت و تایید خودکار ورود متنی' : 'ثبت و تایید خودکار ورود صوتی')
          : (isTextInbound ? 'ثبت حواله ورود متنی (در انتظار تایید)' : 'ثبت حواله ورود صوتی (در انتظار تایید)'),
        details: `حواله ${receiptCode} شامل ${inboundItems.length} قلم کالا از ${senderLabel} — متن: «${aiResult.transcript.slice(0, 140)}»`,
        timestamp: `${nowJalali} - ${nowTime}`,
        dateOnly: nowJalali,
        createdAtMs: Date.now(),
        severity: allMatched ? 'info' : 'warning',
        entityType: 'inbound_receipt',
        entityId: newReceipt.id,
        entityLabel: receiptCode,
      });
      currentDb.activityLogs = currentLogs.slice(0, 2000);

      // Update timestamp & increment revision atomically so connected clients sync immediately
      currentDb.updatedAt = new Date().toISOString();
      await writeDatabaseAsync(currentDb, true, true);
      if (getPostgresStatus().connected) {
        await saveStateToPostgres(currentDb);
      }
    });

    const matchedCount = inboundItems.filter((i) => i.matchConfidence !== 'unmatched').length;
    const totalDurationMs = Date.now() - webhookStartedAt;

    recordAiVoiceLog({
      source: isTextInbound ? 'telegram_text' : 'telegram_voice',
      provider: settings?.aiProvider || 'gemini',
      model: aiResult.engineUsed,
      transcriptionModel: aiResult.transcriptionModel,
      durationMs: totalDurationMs,
      status: 'success',
      itemCount: inboundItems.length,
      matchedCount,
      sender: senderLabel,
      transcriptPreview: aiResult.transcript.slice(0, 120),
    });

    // 9. Edit status message in-place with structured summary
    const itemsSummary = inboundItems
      .map((it, idx) => {
        const badge = it.matchConfidence === 'exact' ? '✅' : it.matchConfidence === 'fuzzy' ? '🔎' : '🆕';
        return `  ${idx + 1}. ${badge} <b>${escapeTelegramHtml(it.productName)}</b>: ${it.expectedQuantity} ${escapeTelegramHtml(it.unit)}`;
      })
      .join('\n');

    const unmatchedNote =
      matchedCount < inboundItems.length
        ? '\n⚠️ <i>اقلام با علامت 🆕 در انبار تطبیق قطعی نداشتند و هنگام تایید قابل اتصال به کالای موجود هستند.</i>'
        : '';

    const replyText = [
      `✅ <b>حواله ورود کالا ثبت شد</b> (<code>${escapeTelegramHtml(receiptCode)}</code>)`,
      aiResult.supplierName ? `🏢 <b>تامین‌کننده/مبدأ:</b> ${escapeTelegramHtml(aiResult.supplierName)}` : '',
      senderLabel ? `👨‍💼 <b>ثبت‌کننده:</b> <b>${escapeTelegramHtml(senderLabel)}</b>` : '',
      '',
      isTextInbound ? `📝 <b>متن پیام ورودی:</b>` : `📝 <b>متن پیاده‌سازی‌شده:</b>`,
      `<i>«${escapeTelegramHtml(aiResult.transcript)}»</i>`,
      '',
      `📦 <b>اقلام استخراج‌شده (${inboundItems.length} ردیف):</b>`,
      itemsSummary,
      unmatchedNote,
      '',
      autoConfirmAllowed
        ? '🟢 <b>وضعیت:</b> تایید خودکار انجام شد و موجودی انبار به‌روزرسانی گردید.'
        : '⏳ <b>وضعیت:</b> در انتظار بررسی و تایید نهایی در بخش «انبارداری › حواله‌های ورود»',
      `⚡ زمان پردازش: ${(totalDurationMs / 1000).toFixed(1)} ثانیه`,
    ]
      .filter((line) => line !== '')
      .join('\n');

    const replyResult = await updateOrSendTelegramReply(botToken, chatId, message.message_id, statusMsgId, replyText);
    const pendingVoiceMsgs: Array<{ chatId: string; messageId: number; isForwardedChannel?: boolean }> = [];
    if (!autoConfirmAllowed && replyResult.messageId) {
      pendingVoiceMsgs.push({ chatId: String(chatId), messageId: replyResult.messageId });
    }

    // Forward summary to store default Telegram channel/chat when sender chat differs and inbound auto-send is enabled
    const defaultChannelChatId = String(settings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();
    const shouldForwardWebhookInbound = autoConfirmAllowed
      ? (settings?.telegramAutoSendInboundReceiptConfirm ?? Boolean(settings?.telegramAutoSendInboundReceipt))
      : (settings?.telegramAutoSendInboundReceiptIssue ?? Boolean(settings?.telegramAutoSendInboundReceipt));
    if (
      settings?.telegramBotEnabled &&
      shouldForwardWebhookInbound &&
      defaultChannelChatId &&
      defaultChannelChatId !== String(chatId).trim()
    ) {
      const fwdRes = await callTelegramApi('sendMessage', {
        token: botToken,
        apiUrl: settings?.telegramApiUrl,
        proxyUrl: settings?.telegramProxyUrl,
        body: {
          chat_id: defaultChannelChatId,
          text: replyText,
          parse_mode: 'HTML',
        },
      }).catch((e) => {
        console.warn('[Telegram Webhook] Forward inbound notification error:', e);
        return null;
      });
      const fwdMsgId = Number(fwdRes?.data?.result?.message_id || 0);
      if (!autoConfirmAllowed && fwdRes?.ok && fwdMsgId > 0) {
        pendingVoiceMsgs.push({
          chatId: String(defaultChannelChatId),
          messageId: fwdMsgId,
          isForwardedChannel: true,
        });
      }
    }
    if (!autoConfirmAllowed && pendingVoiceMsgs.length > 0) {
      const seededMatches =
        pendingVoiceMsgs.length === 1 &&
        statusMsgId &&
        pendingVoiceMsgs[0].chatId === String(chatId) &&
        pendingVoiceMsgs[0].messageId === Number(statusMsgId);
      if (!seededMatches) {
        await recordPendingTelegramMessagesOnReceipt(newReceipt.id, pendingVoiceMsgs);
      }
    }
  } catch (webhookErr: any) {
    console.error('[Telegram Webhook Processing] Error:', webhookErr);
    const friendlyError = formatAiErrorPersian(webhookErr);
    recordAiVoiceLog({
      source: 'telegram_voice',
      provider: 'telegram',
      model: '-',
      durationMs: Date.now() - webhookStartedAt,
      status: 'error',
      itemCount: 0,
      matchedCount: 0,
      sender: senderLabel,
      error: friendlyError,
    });

    if (activeBotToken && activeChatId) {
      await updateOrSendTelegramReply(
        activeBotToken,
        activeChatId,
        activeReplyMsgId,
        statusMsgId,
        `❌ <b>خطا در پردازش پیام ورود کالا</b>\n\n${escapeTelegramHtml(friendlyError)}\n\nلطفاً لحظاتی دیگر دوباره ارسال کنید یا به مدیر سیستم اطلاع دهید.`
      ).catch(() => {});
    }
  }
});

// 12.4.4 Set Telegram Webhook with automatic secret_token protection
app.post('/api/telegram/set-webhook', requireAdmin, async (req, res) => {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const settings = dbData?.settings || {};
    const botToken = sanitizeTelegramBotToken(req.body?.botToken || settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
    const webhookUrl = String(req.body?.webhookUrl || '').trim();

    if (!botToken) {
      return res.status(400).json({ ok: false, success: false, description: 'توکن ربات تلگرام مشخص نیست.' });
    }
    if (!webhookUrl || !/^https:\/\//i.test(webhookUrl)) {
      return res.status(400).json({
        ok: false,
        success: false,
        description: 'آدرس وبهوک باید معتبر و با پروتکل امن https:// شروع شود.',
      });
    }

    // Generate or reuse secure secret token (Telegram allows A-Z, a-z, 0-9, _, -)
    let secretToken = String(settings?.telegramWebhookSecret || '').trim();
    if (!secretToken || secretToken.length < 16) {
      secretToken = `whsec_${crypto.randomBytes(20).toString('hex')}`;
    }

    const { data } = await callTelegramApi('setWebhook', {
      token: botToken,
      body: {
        url: webhookUrl,
        secret_token: secretToken,
        max_connections: 40,
        allowed_updates: ['message', 'edited_message'],
        drop_pending_updates: true,
      },
    });

    if (data?.ok) {
      // Persist secret token cleanly in DB so webhook verification activates immediately
      await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        currentDb.settings = {
          ...(currentDb.settings || {}),
          telegramWebhookSecret: secretToken,
        };
        currentDb.updatedAt = new Date().toISOString();
        await writeDatabaseAsync(currentDb, false, true);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(currentDb);
        }
      });
    }

    return res.json({ ...data, secretTokenProtected: Boolean(data?.ok) });
  } catch (err: any) {
    console.error('[Telegram Set Webhook] Error:', err);
    return res.status(500).json({ ok: false, success: false, description: err?.message || 'خطا در ثبت وبهوک تلگرام' });
  }
});

// 12.4.5 Delete / Disable Telegram Webhook
app.post('/api/telegram/delete-webhook', requireAdmin, async (req, res) => {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const settings = dbData?.settings || {};
    const botToken = sanitizeTelegramBotToken(req.body?.botToken || settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);

    if (!botToken) {
      return res.status(400).json({ ok: false, success: false, description: 'توکن ربات تلگرام مشخص نیست.' });
    }

    const { data } = await callTelegramApi('deleteWebhook', {
      token: botToken,
      body: { drop_pending_updates: true },
    });
    return res.json(data);
  } catch (err: any) {
    return res.status(500).json({ ok: false, success: false, description: err?.message || 'خطا در حذف وبهوک تلگرام' });
  }
});

// 12.4.6 Get Webhook Info
app.get('/api/telegram/webhook-info', requireAdmin, async (req, res) => {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const settings = dbData?.settings || {};
    const botToken = sanitizeTelegramBotToken((req.query?.botToken as string) || settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);

    if (!botToken) {
      return res.status(400).json({ ok: false, success: false, description: 'توکن ربات تلگرام مشخص نیست.' });
    }

    const { data } = await callTelegramApi('getWebhookInfo', {
      token: botToken,
    });
    return res.json(data);
  } catch (err: any) {
    return res.status(500).json({ ok: false, success: false, description: err?.message });
  }
});

// -------------------------------------------------------------
// SECURE PUBLIC WEB INVOICE API ENDPOINTS (FOR CUSTOMERS)
// -------------------------------------------------------------

function generateShareToken(): string {
  // 128-bit cryptographic URL-safe token
  return `inv_${crypto.randomBytes(16).toString('base64url')}`;
}

function timingSafeComparePin(providedPin: string, requiredPin: string): boolean {
  const aHash = crypto.createHash('sha256').update(providedPin.trim()).digest();
  const bHash = crypto.createHash('sha256').update(requiredPin.trim()).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

// Short-window deduplication to prevent React StrictMode / accidental rapid refresh from skewing viewCount
const recentPublicViewCache = new Map<string, number>();

function shouldIncrementPublicView(clientKey: string, isOneTime: boolean, isSilentRefresh: boolean): boolean {
  if (isSilentRefresh) return false;
  const now = Date.now();
  const windowMs = isOneTime ? 3000 : 10000;
  const prev = recentPublicViewCache.get(clientKey);
  if (prev && now - prev < windowMs) {
    return false;
  }
  recentPublicViewCache.set(clientKey, now);
  if (recentPublicViewCache.size > 2000) {
    for (const [k, ts] of recentPublicViewCache.entries()) {
      if (now - ts > 60000) recentPublicViewCache.delete(k);
    }
  }
  return true;
}

const handlePublicInvoiceRequest: express.RequestHandler = async (req, res) => {
  try {
    setNoCacheHeaders(res);
    const token = String(req.params.token || '').trim();
    if (!token || token.length > 120 || !/^[a-zA-Z0-9_-]+$/.test(token)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_TOKEN',
        message: 'شناسه لینک فاکتور نامعتبر است.',
      });
    }

    const { data: dbData } = await getLatestConvergedDatabase();
    const storeSettings = dbData?.settings || {};

    // Respect global store kill-switch for public web invoices
    if (storeSettings.webInvoiceEnabled === false) {
      return res.status(403).json({
        success: false,
        code: 'WEB_INVOICE_DISABLED',
        message: 'سرویس مشاهده آنلاین فاکتورها در حال حاضر توسط مدیریت فروشگاه غیرفعال شده است.',
      });
    }

    const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
    const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
    const invoiceIndex = invoices.findIndex((inv: any) => inv?.shareLink?.token === token);
    const customerIndex = invoiceIndex === -1 ? customers.findIndex((c: any) => c?.shareLink?.token === token) : -1;

    if (invoiceIndex === -1 && customerIndex === -1) {
      return res.status(404).json({
        success: false,
        code: 'NOT_FOUND',
        message: 'فاکتور یا صورتحساب مورد نظر یافت نشد یا دسترسی به این پیوند توسط فروشگاه باطل گردیده است.',
      });
    }

    const matchedCustomer = customerIndex !== -1 ? customers[customerIndex] : null;
    const isCustomerPortalOnly = invoiceIndex === -1 && !!matchedCustomer;
    const invoice = invoiceIndex !== -1
      ? invoices[invoiceIndex]
      : {
          id: `cust-portal-${matchedCustomer.id}`,
          invoiceNumber: 'صورتحساب',
          type: 'standard',
          customerId: matchedCustomer.id,
          customerName: matchedCustomer.name,
          customerPhone: matchedCustomer.phone || '',
          customerAddress: matchedCustomer.address || '',
          customerNationalId: matchedCustomer.nationalId || '',
          date: matchedCustomer.createdAt || '',
          items: [],
          subtotal: 0,
          totalDiscount: 0,
          taxRate: 0,
          taxAmount: 0,
          finalTotal: 0,
          paidAmount: 0,
          paymentStatus: 'paid',
          paymentMethod: 'cash',
          notes: matchedCustomer.notes || '',
          createdAt: matchedCustomer.createdAt || new Date().toISOString(),
          shareLink: matchedCustomer.shareLink,
        };
    const shareLink = invoice.shareLink;

    // Check if link is enabled
    if (!shareLink || shareLink.enabled === false) {
      return res.status(403).json({
        success: false,
        code: 'LINK_DISABLED',
        message: 'مشاهده آنلاین این فاکتور در حال حاضر توسط مدیریت فروشگاه غیرفعال شده است.',
      });
    }

    // Check expiration
    if (shareLink.expiresAt) {
      const expTime = new Date(shareLink.expiresAt).getTime();
      if (!isNaN(expTime) && expTime < Date.now()) {
        return res.status(410).json({
          success: false,
          code: 'LINK_EXPIRED',
          message: 'مهلت زمانی مشاهده این فاکتور به پایان رسیده است. جهت دریافت مجدد با فروشگاه تماس بگیرید.',
        });
      }
    }

    // Check one-time link usage (if one-time and already viewed at least once)
    const currentViewCount = Number(shareLink.viewCount) || 0;
    const isSilentRefresh =
      String(req.headers['x-invoice-refresh'] || '') === '1' ||
      String(req.query.refresh || '') === '1';

    if (shareLink.isOneTime && currentViewCount >= 1) {
      return res.status(410).json({
        success: false,
        code: 'ONE_TIME_EXHAUSTED',
        message: 'این فاکتور دارای پیوند یکبارمصرف امن بوده و پیش‌تر مشاهده شده است.',
      });
    }

    // Check max views
    if (shareLink.maxViews && shareLink.maxViews > 0 && currentViewCount >= shareLink.maxViews && !isSilentRefresh) {
      return res.status(410).json({
        success: false,
        code: 'MAX_VIEWS_EXCEEDED',
        message: 'سقف تعداد دفعات مجاز برای مشاهده این لینک تکمیل شده است.',
      });
    }

    // Check PIN protection (accept POST body or X-Invoice-Pin header only; never query strings)
    const hasConfiguredPin = Boolean(
      shareLink.pinHash ||
      shareLink.pinCodeEncrypted ||
      (shareLink.pinCode && String(shareLink.pinCode).trim().length > 0)
    );
    if (shareLink.pinRequired) {
      if (!hasConfiguredPin) {
        return res.status(403).json({
          success: false,
          code: 'PIN_NOT_CONFIGURED',
          pinRequired: true,
          message: 'پین‌کد امنیتی برای این لینک تنظیم نشده است. لطفاً از فروشنده لینک جدید دریافت کنید.',
        });
      }

      const bodyPin = typeof req.body?.pin === 'string' ? req.body.pin : '';
      const headerPin = typeof req.headers['x-invoice-pin'] === 'string' ? req.headers['x-invoice-pin'] : '';
      const clientPin = (bodyPin || headerPin).trim();
      const plainPin =
        decryptSharePinServer(shareLink.pinCodeEncrypted) ||
        (typeof shareLink.pinCode === 'string' ? shareLink.pinCode.trim() : '');
      const isPinValid = Boolean(
        clientPin &&
        (
          (shareLink.pinHash && verifySecret(clientPin, shareLink.pinHash)) ||
          (plainPin && timingSafeComparePin(clientPin, plainPin))
        )
      );

      if (!isPinValid) {
        // Do NOT leak customerName or financial PII prior to PIN verification
        return res.status(clientPin ? 401 : 200).json({
          success: false,
          code: clientPin ? 'INVALID_PIN' : 'PIN_REQUIRED',
          pinRequired: true,
          message: clientPin
            ? 'پین‌کد وارد شده صحیح نمی‌باشد. لطفاً مجدداً بررسی نمایید.'
            : 'مشاهده این فاکتور مستلزم ورود رمز عبور (پین‌کد) می‌باشد.',
          storeName: storeSettings.storeName || 'سامانه حسابداری سپهر',
          storeLogo: storeSettings.logo || storeSettings.storeLogo || '',
          invoiceNumber: isCustomerPortalOnly ? 'صورتحساب' : invoice.invoiceNumber,
          isCustomerPortal: isCustomerPortalOnly,
        });
      }
    }

    // Update view statistics (strict atomic consume for one-time or maxViews-limited links; short-window deduplication for standard links)
    const clientIp = req.ip || 'unknown';
    const shouldCount = shareLink.isOneTime
      ? true
      : shouldIncrementPublicView(`${clientIp}:${token}`, false, isSilentRefresh);
    const nowIso = new Date().toISOString();
    let newViewCount = currentViewCount;

    if (shareLink.isOneTime) {
      let oneTimeRejected = false;
      await enqueueDbWrite(async () => {
        const { data: current } = await getLatestConvergedDatabase(true);
        const targetObj =
          invoiceIndex !== -1 && Array.isArray(current.invoices)
            ? current.invoices.find((i: any) => i.id === invoice.id)
            : customerIndex !== -1 && Array.isArray(current.customers)
              ? current.customers.find((c: any) => c.id === matchedCustomer.id)
              : null;
        const latestShareLink = targetObj?.shareLink;
        const latestViews = Number(latestShareLink?.viewCount) || 0;
        if (!latestShareLink || latestShareLink.enabled === false || (latestShareLink.isOneTime && latestViews >= 1)) {
          oneTimeRejected = true;
          return;
        }
        const consumedShareLink = {
          ...latestShareLink,
          viewCount: latestViews + 1,
          lastViewedAt: nowIso,
          enabled: false,
        };
        newViewCount = consumedShareLink.viewCount;
        targetObj.shareLink = consumedShareLink;
        invoice.shareLink = consumedShareLink;
        await writeDatabaseAsync(current, false, true);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres Public View Sync]:', e?.message));
        }
      });

      if (oneTimeRejected) {
        return res.status(410).json({
          success: false,
          code: 'ONE_TIME_EXHAUSTED',
          message: 'این فاکتور دارای پیوند یکبارمصرف امن بوده و پیش‌تر مشاهده شده است.',
        });
      }
    } else if (shouldCount) {
      const hasMaxViewsLimit = Boolean(shareLink.maxViews && Number(shareLink.maxViews) > 0);
      if (hasMaxViewsLimit) {
        let maxViewsRejected = false;
        let disabledRejected = false;
        await enqueueDbWrite(async () => {
          const { data: current } = await getLatestConvergedDatabase(true);
          const targetObj =
            invoiceIndex !== -1 && Array.isArray(current.invoices)
              ? current.invoices.find((i: any) => i.id === invoice.id)
              : customerIndex !== -1 && Array.isArray(current.customers)
                ? current.customers.find((c: any) => c.id === matchedCustomer.id)
                : null;
          const latestShareLink = targetObj?.shareLink;
          if (!latestShareLink || latestShareLink.enabled === false) {
            disabledRejected = true;
            return;
          }
          const latestViews = Number(latestShareLink.viewCount) || 0;
          const limit = Number(latestShareLink.maxViews) || 0;
          if (limit > 0 && latestViews >= limit) {
            maxViewsRejected = true;
            return;
          }
          newViewCount = latestViews + 1;
          const updatedShareLink = {
            ...latestShareLink,
            viewCount: newViewCount,
            lastViewedAt: nowIso,
            enabled: latestShareLink.enabled,
          };
          targetObj.shareLink = updatedShareLink;
          invoice.shareLink = updatedShareLink;
          await writeDatabaseAsync(current, false, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres Public View Sync]:', e?.message));
          }
        });

        if (disabledRejected) {
          return res.status(403).json({
            success: false,
            code: 'LINK_DISABLED',
            message: 'دسترسی به این لینک غیرفعال شده است.',
          });
        }
        if (maxViewsRejected) {
          return res.status(410).json({
            success: false,
            code: 'MAX_VIEWS_EXCEEDED',
            message: 'سقف تعداد دفعات مجاز برای مشاهده این لینک تکمیل شده است.',
          });
        }
      } else {
        newViewCount = currentViewCount + 1;
        invoice.shareLink = {
          ...shareLink,
          viewCount: newViewCount,
          lastViewedAt: nowIso,
          enabled: shareLink.enabled,
        };

        if (invoiceIndex !== -1) {
          invoices[invoiceIndex] = invoice;
        } else if (customerIndex !== -1) {
          customers[customerIndex].shareLink = invoice.shareLink;
        }

        // Asynchronous non-blocking write inside serialized queue with revision bump + Postgres await
        enqueueDbWrite(async () => {
          const { data: current } = await getLatestConvergedDatabase(true);
          if (invoiceIndex !== -1 && Array.isArray(current.invoices)) {
            const idx = current.invoices.findIndex((i: any) => i.id === invoice.id);
            if (idx !== -1) {
              current.invoices[idx].shareLink = invoice.shareLink;
              await writeDatabaseAsync(current, false, true);
              if (getPostgresStatus().connected) {
                await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres Public View Sync]:', e?.message));
              }
            }
          } else if (customerIndex !== -1 && Array.isArray(current.customers)) {
            const cIdx = current.customers.findIndex((c: any) => c.id === matchedCustomer.id);
            if (cIdx !== -1) {
              current.customers[cIdx].shareLink = invoice.shareLink;
              await writeDatabaseAsync(current, false, true);
              if (getPostgresStatus().connected) {
                await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres Public View Sync]:', e?.message));
              }
            }
          }
        }).catch(() => {});
      }
    }

    const sanitizeItem = (item: any) => ({
      id: item.id,
      productId: item.productId,
      productName: item.productName || item.name || '',
      productCode: item.productCode || item.code || '',
      barcode: item.barcode || '',
      unit: item.unit || 'عدد',
      quantity: Number(item.quantity) || 0,
      unitPrice: Number(item.unitPrice || item.price) || 0,
      discount: Number(item.discount) || 0,
      total: Number(item.total) || 0,
      variantName: item.variantName || '',
      description: item.description || item.notes || '',
      isService: !!item.isService,
      itemType: item.itemType || undefined,
    });

    const dbUsersList = Array.isArray(dbData?.users) ? dbData.users : [];
    const SERVER_ROLE_LABELS: Record<string, string> = {
      admin: 'مدیر کل سیستم',
      accountant: 'حسابدار و امور مالی',
      cashier: 'صندوق‌دار و فروشنده',
      warehouse: 'انباردار و لجستیک',
      viewer: 'ناظر و گزارش‌گیر',
    };
    const resolvePublicCreator = (inv: any) => {
      const matchedUser = inv.createdById
        ? dbUsersList.find((u: any) => u.id === inv.createdById)
        : inv.createdByName && inv.createdByName !== 'مدیر سیستم'
        ? dbUsersList.find(
            (u: any) =>
              String(u.fullName || u.name || '').trim().toLowerCase() ===
              String(inv.createdByName || '').trim().toLowerCase()
          )
        : undefined;
      return {
        createdByName: String(inv.createdByName || matchedUser?.fullName || matchedUser?.name || '').trim(),
        createdByRole: String(
          inv.createdByRole ||
          matchedUser?.roleTitle ||
          (matchedUser?.role ? SERVER_ROLE_LABELS[matchedUser.role] : '') ||
          ''
        ).trim(),
        convertedByName: String(inv.convertedByName || '').trim(),
      };
    };

    const sanitizeInvoiceForPublic = (inv: any) => {
      const creatorMeta = resolvePublicCreator(inv);
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        type: inv.type || 'standard',
        customerId: inv.customerId,
        customerName: inv.customerName,
        customerPhone: inv.customerPhone || '',
        customerAddress: inv.customerAddress || '',
        customerNationalId: inv.customerNationalId || '',
        sellerName: inv.sellerName || '',
        sellerEconomicCode: inv.sellerEconomicCode || '',
        sellerRegistrationNumber: inv.sellerRegistrationNumber || '',
        sellerNationalCode: inv.sellerNationalCode || '',
        sellerPhone: inv.sellerPhone || '',
        sellerAddress: inv.sellerAddress || '',
        createdByName: creatorMeta.createdByName || undefined,
        createdByRole: creatorMeta.createdByRole || undefined,
        convertedByName: creatorMeta.convertedByName || undefined,
        date: inv.date,
        dueDate: inv.dueDate || '',
        items: (inv.items || []).map(sanitizeItem),
        subtotal: Number(inv.subtotal) || 0,
        totalDiscount: Number(inv.totalDiscount) || 0,
        taxRate: Number(inv.taxRate) || 0,
        taxAmount: Number(inv.taxAmount) || 0,
        finalTotal: Number(inv.finalTotal) || 0,
        paymentStatus: inv.paymentStatus || 'unpaid',
        paymentMethod: inv.paymentMethod || 'cash',
        paidAmount: Number(inv.paidAmount) || 0,
        chequeNumber: inv.chequeNumber || '',
        chequeDueDate: inv.chequeDueDate || '',
        chequeName: inv.chequeName || '',
        transferDescription: inv.transferDescription || '',
        notes: inv.notes || '',
        isProforma: !!inv.isProforma,
        convertedAt: inv.convertedAt || '',
        convertedFromProforma: inv.convertedFromProforma || '',
        createdAt: inv.createdAt,
        exitSlip: inv.exitSlip && typeof inv.exitSlip === 'object'
          ? {
              slipNumber: inv.exitSlip.slipNumber,
              isDelivered: Boolean(inv.exitSlip.isDelivered),
              deliveryStatus: inv.exitSlip.deliveryStatus,
              deliveredAt: inv.exitSlip.deliveredAt || undefined,
              receiverName: inv.exitSlip.receiverName || undefined,
              vehicleInfo: inv.exitSlip.vehicleInfo || undefined,
              deliveryNotes: inv.exitSlip.deliveryNotes || undefined,
            }
          : undefined,
      };
    };

    const sanitizedInvoice = sanitizeInvoiceForPublic(invoice);

    // Gather complete customer portfolio: require matching customerId or phone to prevent cross-customer name-collision leakage
    const customerId = String(invoice.customerId || '').trim();
    const customerNameNorm = (invoice.customerName || '').trim().toLowerCase();
    const customerPhoneNorm = (invoice.customerPhone || '').replace(/[^0-9]/g, '');

    const isMatchCustomer = (
      cId?: string,
      cName?: string,
      cPhone?: string,
      requirePhoneIfNoId = false
    ) => {
      const targetId = String(cId || '').trim();
      if (customerId && targetId) {
        return targetId === customerId;
      }
      const pClean = String(cPhone || '').replace(/[^0-9]/g, '');
      if (customerPhoneNorm.length >= 7 && pClean.length >= 7) {
        return pClean === customerPhoneNorm;
      }
      if (requirePhoneIfNoId || customerId || customerPhoneNorm.length >= 7) {
        return false;
      }
      // Only allow name-only fallback when neither the anchor invoice nor the candidate carries an ID or phone
      if (!targetId && pClean.length < 7 && customerNameNorm && cName && cName.trim().toLowerCase() === customerNameNorm) {
        return true;
      }
      return false;
    };

    // 1. All Invoices for this customer (sanitized, without leaking other share tokens)
    const customerInvoices = invoices
      .filter((inv: any) => isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone))
      .map(sanitizeInvoiceForPublic)
      .sort((a: any, b: any) => (b.date || '').localeCompare(a.date || ''));

    // 2. All Customer Deposits & Payments
    const allCustomerTxns = Array.isArray(dbData?.customerTransactions) ? dbData.customerTransactions : [];
    const directDeposits = allCustomerTxns
      .filter((tx: any) => isMatchCustomer(tx.customerId, tx.customerName))
      .map((tx: any) => ({
        id: tx.id,
        type: tx.type || 'deposit',
        amount: Number(tx.amount) || 0,
        date: tx.date,
        title: tx.title || (tx.type === 'deposit' ? 'واریز وجه به حساب' : 'ثبت بدهی دستی'),
        paymentMethod: tx.paymentMethod || 'transfer',
        trackingNumber: tx.trackingNumber || '',
        bankName: tx.bankName || '',
        chequeDueDate: tx.chequeDueDate || '',
        invoiceNumber: tx.invoiceNumber || '',
        notes: tx.notes || '',
      }));

    // Invoices with direct/installment payments (excluding proformas)
    const invoicePayments: any[] = [];
    invoices
      .filter(
        (inv: any) =>
          !inv.isProforma &&
          isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone) &&
          Number(inv.paidAmount) > 0
      )
      .forEach((inv: any) => {
        const historyList = Array.isArray(inv.paymentHistory)
          ? inv.paymentHistory.filter((p: any) => p && Number(p.amount) > 0)
          : [];
        if (historyList.length > 0) {
          let historySum = 0;
          historyList.forEach((rec: any, idx: number) => {
            const recAmount = Math.max(0, Number(rec.amount) || 0);
            historySum += recAmount;
            invoicePayments.push({
              id: `inv-pay-${inv.id}-${rec.id || idx}`,
              type: 'deposit' as const,
              amount: recAmount,
              date: rec.date || inv.paidDate || inv.date,
              title: `دریافت وجه فاکتور ${inv.invoiceNumber}`,
              paymentMethod: rec.paymentMethod || inv.paymentMethod || 'cash',
              trackingNumber: rec.trackingNumber || rec.chequeNumber || '',
              bankName: rec.chequeName || (rec.notes ? 'حساب بانکی' : ''),
              chequeDueDate: rec.chequeDueDate || '',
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
              paymentMethod: inv.paymentMethod || 'cash',
              trackingNumber: inv.chequeNumber || '',
              bankName: inv.chequeName || (inv.transferDescription ? 'حساب بانکی' : ''),
              chequeDueDate: inv.chequeDueDate || '',
              invoiceNumber: inv.invoiceNumber,
              notes: inv.transferDescription || inv.notes || '',
            });
          }
        } else {
          invoicePayments.push({
            id: `inv-pay-${inv.id}`,
            type: 'deposit' as const,
            amount: Number(inv.paidAmount) || 0,
            date: inv.paidDate || inv.date,
            title: `پرداخت وجه فاکتور ${inv.invoiceNumber}`,
            paymentMethod: inv.paymentMethod || 'cash',
            trackingNumber: inv.chequeNumber || '',
            bankName: inv.chequeName || (inv.transferDescription ? 'حساب بانکی' : ''),
            chequeDueDate: inv.chequeDueDate || '',
            invoiceNumber: inv.invoiceNumber,
            notes: inv.transferDescription || inv.notes || '',
          });
        }
      });

    const allDeposits = [...directDeposits, ...invoicePayments].sort((a: any, b: any) => (b.date || '').localeCompare(a.date || ''));

    // 3. Remittances & Delivery Slips (حواله‌های خروج و بارگیری)
    const serverExitLogsMap =
      dbData?.exitSlipLogs && typeof dbData.exitSlipLogs === 'object' ? dbData.exitSlipLogs : {};
    const exitSlipRemittances = invoices
      .filter((inv: any) => {
        if (inv.isProforma || !isMatchCustomer(inv.customerId, inv.customerName, inv.customerPhone)) {
          return false;
        }
        const es = inv.exitSlip || serverExitLogsMap[inv.id];
        return Boolean(
          es && (es.slipNumber || es.isDelivered || es.deliveryStatus === 'partial' || (Array.isArray(es.deliveryBatches) && es.deliveryBatches.length > 0) || es.deliveredAt || es.receiverName)
        );
      })
      .map((inv: any) => {
        const es = inv.exitSlip || serverExitLogsMap[inv.id];
        const isPartial = !es.isDelivered && (es.deliveryStatus === 'partial' || (Array.isArray(es.deliveryBatches) && es.deliveryBatches.length > 0));
        return {
          id: `es-${inv.id}`,
          remittanceNumber: es.slipNumber || `حواله-${inv.invoiceNumber}`,
          sourceType: 'invoice_exit_slip' as const,
          invoiceNumber: inv.invoiceNumber,
          invoiceId: inv.id,
          date: es.deliveredAt || inv.date,
          receiverName: es.receiverName || inv.customerName,
          receiverPhone: es.receiverPhone || inv.customerPhone || '',
          vehicleInfo: es.vehicleInfo || '',
          deliveredBy: es.deliveredBy || '',
          deliveryNotes: es.deliveryNotes || '',
          status: es.isDelivered ? ('delivered' as const) : ('dispatched' as const),
          statusTitle: es.isDelivered
            ? 'تحویل داده شده به مشتری'
            : isPartial
              ? 'تحویل جزئی (مرحله‌ای)'
              : 'صادر شده / در حال ارسال',
          items: (inv.items || []).map((it: any) => ({
            productName: it.productName || it.name || '',
            quantity: Number(it.quantity) || 0,
            unit: it.unit || 'عدد',
          })),
        };
      });

    const allDirectTransfers = Array.isArray(dbData?.directTransfers) ? dbData.directTransfers : [];
    const directTransferRemittances = allDirectTransfers
      .filter((trf: any) => isMatchCustomer(undefined, trf.receiverName, trf.receiverPhone, true))
      .map((trf: any) => ({
        id: `trf-${trf.id}`,
        remittanceNumber: trf.transferNumber || trf.id,
        sourceType: 'direct_transfer' as const,
        invoiceNumber: '',
        invoiceId: '',
        date: trf.dispatchedAt || trf.createdAt,
        receiverName: trf.receiverName,
        receiverPhone: trf.receiverPhone || '',
        vehicleInfo: trf.dispatchVehicleInfo || '',
        deliveredBy: trf.dispatchedBy || '',
        deliveryNotes: trf.dispatchNotes || trf.title || '',
        status: trf.status === 'returned' ? ('returned' as const) : ('dispatched' as const),
        statusTitle: trf.status === 'returned' ? 'عودت داده شده' : 'ارسال شده به مشتری/پروژه',
        items: (trf.items || []).map((it: any) => ({
          productName: it.productName || '',
          quantity: Number(it.quantity) || 0,
          unit: it.unit || 'عدد',
        })),
      }));

    const allRemittances = [...exitSlipRemittances, ...directTransferRemittances].sort((a: any, b: any) =>
      (b.date || '').localeCompare(a.date || '')
    );

    // 4. Customer Financial Ledger Summary & Complete Chronological Statement Entries
    const paymentMethodLabels: Record<string, string> = {
      cash: 'نقدی',
      transfer: 'واریز به حساب / کارت به کارت',
      pos: 'کارتخوان (POS)',
      cheque: 'چک بانکی',
      card: 'کارت به کارت',
      credit: 'نسیه / اعتباری',
      other: 'سایر',
    };

    const nonProformas = customerInvoices.filter((inv: any) => !inv.isProforma);
    let unpaidInvoicesCount = 0;
    const rawLedgerEntries: any[] = [];

    nonProformas.forEach((inv: any) => {
      const rem = Math.max(0, (Number(inv.finalTotal) || 0) - (Number(inv.paidAmount) || 0));
      if (rem > 0) unpaidInvoicesCount++;

      const itemsList = Array.isArray(inv.items) ? inv.items : [];
      const isItemSrv = (it: any) =>
        Boolean(
          it.isService ||
          it.itemType === 'service' ||
          String(it.id || '').startsWith('service-') ||
          String(it.productCode || it.code || '').toUpperCase().startsWith('SRV-') ||
          !it.productId
        );
      const srvItems = itemsList.filter(isItemSrv);
      const prodItems = itemsList.filter((it: any) => !isItemSrv(it));
      const hasServices = srvItems.length > 0;
      const isOnlyServices = hasServices && prodItems.length === 0;
      const itemsSummary = itemsList
        .map((it: any) => `${it.productName || it.name || ''} (${it.quantity || 1} ${it.unit || 'عدد'})`)
        .filter(Boolean)
        .join(' ، ');

      let docLabel = inv.type === 'official' ? 'فاکتور رسمی فروش' : 'فاکتور فروش';
      let invDesc = `خرید کالا طبق فاکتور شماره ${inv.invoiceNumber} (${itemsList.length} ردیف)${itemsSummary ? `: ${itemsSummary}` : ''}${inv.notes ? ` - ${inv.notes}` : ''}`;

      if (isOnlyServices) {
        docLabel = inv.type === 'official' ? 'فاکتور رسمی خدماتی' : 'فاکتور خدماتی';
        invDesc = `فاکتور خدماتی شماره ${inv.invoiceNumber} (${srvItems.length} مورد خدمات)${itemsSummary ? `: ${itemsSummary}` : ''}${inv.notes ? ` - ${inv.notes}` : ''}`;
      } else if (hasServices) {
        docLabel = inv.type === 'official' ? 'فاکتور رسمی فروش و خدمات' : 'فاکتور فروش و خدمات';
        invDesc = `فاکتور فروش و خدمات شماره ${inv.invoiceNumber} (${prodItems.length} قلم کالا و ${srvItems.length} خدمت)${itemsSummary ? `: ${itemsSummary}` : ''}${inv.notes ? ` - ${inv.notes}` : ''}`;
      }

      rawLedgerEntries.push({
        id: `inv-deb-${inv.id}`,
        date: inv.date || '',
        documentNumber: String(inv.invoiceNumber || ''),
        documentType: 'invoice',
        documentTypeLabel: docLabel,
        description: invDesc,
        debit: Number(inv.finalTotal) || 0,
        credit: 0,
        paymentMethod: inv.paymentMethod ? paymentMethodLabels[inv.paymentMethod] || inv.paymentMethod : undefined,
        paymentMethodKey: inv.paymentMethod || undefined,
        notes: inv.notes || '',
        invoiceId: inv.id,
        itemsSummary,
        hasService: hasServices,
        isOnlyService: isOnlyServices,
      });

      const historyList = Array.isArray(inv.paymentHistory)
        ? inv.paymentHistory.filter((p: any) => p && Number(p.amount) > 0)
        : [];
      if (historyList.length > 0) {
        let historySum = 0;
        historyList.forEach((rec: any, idx: number) => {
          const recAmount = Math.max(0, Number(rec.amount) || 0);
          historySum += recAmount;
          const recMethodKey = rec.paymentMethod || inv.paymentMethod || 'cash';
          const payMethodTxt = paymentMethodLabels[recMethodKey] || recMethodKey;
          const effectivePayDate = rec.date || inv.paidDate || inv.date || '';
          const isDeferredPay = Boolean(effectivePayDate && effectivePayDate !== inv.date);
          rawLedgerEntries.push({
            id: `inv-pay-${inv.id}-${rec.id || idx}`,
            date: effectivePayDate,
            documentNumber: String(rec.trackingNumber || rec.chequeNumber || inv.invoiceNumber || ''),
            documentType: 'invoice_payment',
            documentTypeLabel: isDeferredPay ? 'دریافت / تسویه فاکتور' : 'واریز همزمان با فاکتور',
            description: `${isDeferredPay ? 'دریافت قسط / تسویه' : 'پرداخت وجه'} فاکتور شماره ${inv.invoiceNumber} [${payMethodTxt}]${rec.notes ? ` (${rec.notes})` : ''}`,
            debit: 0,
            credit: recAmount,
            paymentMethod: payMethodTxt,
            paymentMethodKey: recMethodKey,
            trackingNumber: rec.trackingNumber || rec.chequeNumber || '',
            chequeDueDate: rec.chequeDueDate || '',
            bankName: rec.chequeName || '',
            notes: rec.notes || inv.notes || '',
            invoiceId: inv.id,
          });
        });
        const gap = Math.max(0, (Number(inv.paidAmount) || 0) - historySum);
        if (gap > 0.01) {
          const payMethodTxt = inv.paymentMethod ? paymentMethodLabels[inv.paymentMethod] || inv.paymentMethod : 'نقدی';
          const effectivePayDate = inv.paidDate || inv.date || '';
          const isDeferredPay = Boolean(inv.paidDate && inv.paidDate !== inv.date);
          rawLedgerEntries.push({
            id: `inv-pay-${inv.id}-legacy`,
            date: effectivePayDate,
            documentNumber: String(inv.invoiceNumber || ''),
            documentType: 'invoice_payment',
            documentTypeLabel: isDeferredPay ? 'واریز تسویه فاکتور' : 'واریز همزمان با فاکتور',
            description: `${isDeferredPay ? 'پرداخت و تسویه' : 'پرداخت وجه همزمان با صدور'} فاکتور شماره ${inv.invoiceNumber} [${payMethodTxt}]${inv.transferDescription ? ` (${inv.transferDescription})` : ''}`,
            debit: 0,
            credit: gap,
            paymentMethod: payMethodTxt,
            paymentMethodKey: inv.paymentMethod || 'cash',
            trackingNumber: inv.chequeNumber || '',
            chequeDueDate: inv.chequeDueDate || '',
            bankName: inv.chequeName || '',
            notes: inv.transferDescription || inv.notes || '',
            invoiceId: inv.id,
          });
        }
      } else if (Number(inv.paidAmount) > 0) {
        const payMethodTxt = inv.paymentMethod ? paymentMethodLabels[inv.paymentMethod] || inv.paymentMethod : 'نقدی';
        const effectivePayDate = inv.paidDate || inv.date || '';
        const isDeferredPay = Boolean(inv.paidDate && inv.paidDate !== inv.date);
        rawLedgerEntries.push({
          id: `inv-pay-${inv.id}`,
          date: effectivePayDate,
          documentNumber: String(inv.invoiceNumber || ''),
          documentType: 'invoice_payment',
          documentTypeLabel: isDeferredPay ? 'واریز تسویه فاکتور' : 'واریز همزمان با فاکتور',
          description: `${isDeferredPay ? 'پرداخت و تسویه' : 'پرداخت وجه همزمان با صدور'} فاکتور شماره ${inv.invoiceNumber} [${payMethodTxt}]${inv.transferDescription ? ` (${inv.transferDescription})` : ''}`,
          debit: 0,
          credit: Number(inv.paidAmount) || 0,
          paymentMethod: payMethodTxt,
          paymentMethodKey: inv.paymentMethod || 'cash',
          trackingNumber: inv.chequeNumber || '',
          chequeDueDate: inv.chequeDueDate || '',
          bankName: inv.chequeName || '',
          notes: inv.transferDescription || inv.notes || '',
          invoiceId: inv.id,
        });
      }
    });

    directDeposits.forEach((tx: any) => {
      const payMethodTxt = tx.paymentMethod ? paymentMethodLabels[tx.paymentMethod] || tx.paymentMethod : 'واریز به حساب';
      if (tx.type === 'deposit') {
        rawLedgerEntries.push({
          id: `txn-${tx.id}`,
          date: tx.date || '',
          documentNumber: String(tx.trackingNumber || String(tx.id || '').substring(0, 8)),
          documentType: 'deposit',
          documentTypeLabel: 'واریز',
          description: `${tx.title || 'واریز وجه مشتری'}${tx.bankName ? ` - بانک ${tx.bankName}` : ''}${tx.invoiceNumber ? ` (بابت فاکتور ${tx.invoiceNumber})` : ''}${tx.notes ? ` - ${tx.notes}` : ''}`,
          debit: 0,
          credit: Number(tx.amount) || 0,
          paymentMethod: payMethodTxt,
          paymentMethodKey: tx.paymentMethod || 'transfer',
          trackingNumber: tx.trackingNumber || '',
          bankName: tx.bankName || '',
          chequeDueDate: tx.chequeDueDate || '',
          notes: tx.notes || '',
        });
      } else {
        rawLedgerEntries.push({
          id: `txn-${tx.id}`,
          date: tx.date || '',
          documentNumber: String(tx.trackingNumber || String(tx.id || '').substring(0, 8)),
          documentType: 'debt',
          documentTypeLabel: 'ثبت بدهی دستی / مانده',
          description: `${tx.title || 'سند افزایش بدهی'}${tx.notes ? ` - ${tx.notes}` : ''}`,
          debit: Number(tx.amount) || 0,
          credit: 0,
          trackingNumber: tx.trackingNumber || '',
          notes: tx.notes || '',
        });
      }
    });

    // Purchase invoices where this customer/party is also a supplier
    const allPurchases = Array.isArray(dbData?.purchaseInvoices) ? dbData.purchaseInvoices : [];
    const customerPurchases = allPurchases.filter((pur: any) =>
      isMatchCustomer(undefined, pur.supplierName, pur.supplierPhone, true)
    );
    customerPurchases.forEach((pur: any) => {
      const remPur = Math.max(0, (Number(pur.finalTotal) || 0) - (Number(pur.paidAmount) || 0));
      if (remPur > 0) unpaidInvoicesCount++;
      const purItems = Array.isArray(pur.items) ? pur.items : [];
      const itemsSummary = purItems
        .map((it: any) => `${it.productName || ''} (${it.quantity || 1} ${it.unit || 'عدد'})`)
        .filter(Boolean)
        .join(' ، ');

      rawLedgerEntries.push({
        id: `pur-cred-${pur.id}`,
        date: pur.date || '',
        documentNumber: String(pur.invoiceNumber || ''),
        documentType: 'purchase_invoice',
        documentTypeLabel: pur.isServiceOnly ? 'فاکتور خرید خدمات' : 'فاکتور خرید کالا',
        description: `خرید از طرف‌حساب طبق فاکتور شماره ${pur.invoiceNumber} (${purItems.length} ردیف)${itemsSummary ? `: ${itemsSummary}` : ''}${pur.notes ? ` - ${pur.notes}` : ''}`,
        debit: 0,
        credit: Number(pur.finalTotal) || 0,
        paymentMethod: pur.paymentMethod ? paymentMethodLabels[pur.paymentMethod] || pur.paymentMethod : undefined,
        paymentMethodKey: pur.paymentMethod || undefined,
        notes: pur.notes || '',
        itemsSummary,
      });

      if (Number(pur.paidAmount) > 0) {
        const payMethodTxt = pur.paymentMethod ? paymentMethodLabels[pur.paymentMethod] || pur.paymentMethod : 'نقدی';
        rawLedgerEntries.push({
          id: `pur-pay-${pur.id}`,
          date: pur.date || '',
          documentNumber: String(pur.invoiceNumber || ''),
          documentType: 'purchase_payment',
          documentTypeLabel: 'پرداخت وجه خرید',
          description: `پرداخت وجه بابت فاکتور خرید شماره ${pur.invoiceNumber} [${payMethodTxt}]${pur.transferDescription ? ` (${pur.transferDescription})` : ''}`,
          debit: Number(pur.paidAmount) || 0,
          credit: 0,
          paymentMethod: payMethodTxt,
          paymentMethodKey: pur.paymentMethod || undefined,
          trackingNumber: pur.chequeNumber || '',
          notes: pur.transferDescription || pur.notes || '',
        });
      }
    });

    rawLedgerEntries.sort((a, b) => {
      const cmp = String(a.date || '').localeCompare(String(b.date || ''));
      if (cmp !== 0) return cmp;
      const isBaseA = a.documentType === 'invoice' || a.documentType === 'purchase_invoice';
      const isBaseB = b.documentType === 'invoice' || b.documentType === 'purchase_invoice';
      if (isBaseA && !isBaseB) return -1;
      if (!isBaseA && isBaseB) return 1;
      if (a.debit > 0 && b.credit > 0) return -1;
      if (a.credit > 0 && b.debit > 0) return 1;
      return 0;
    });

    let runningBalance = 0;
    let totalDebit = 0;
    let totalCredit = 0;

    const ledgerEntries = rawLedgerEntries.map((entry) => {
      totalDebit += entry.debit;
      totalCredit += entry.credit;
      runningBalance += entry.debit - entry.credit;
      const balanceStatus = runningBalance > 0 ? 'debtor' : runningBalance < 0 ? 'creditor' : 'settled';
      return {
        ...entry,
        balance: runningBalance,
        balanceStatus,
      };
    });

    const totalPurchases = nonProformas.reduce((sum: number, inv: any) => sum + (inv.finalTotal || 0), 0);
    const netBalance = totalDebit - totalCredit;

    const customerLedger = {
      customerName: invoice.customerName,
      customerPhone: invoice.customerPhone || '',
      customerAddress: invoice.customerAddress || '',
      customerNationalId: invoice.customerNationalId || '',
      totalInvoicesCount: customerInvoices.length,
      unpaidInvoicesCount,
      totalPurchases,
      totalDebit,
      totalPaid: totalCredit,
      totalCredit,
      balance: netBalance,
      balanceStatus: netBalance > 0 ? 'debtor' : netBalance < 0 ? 'creditor' : 'settled',
      entries: shareLink.includeCustomerStatement !== false ? ledgerEntries : [],
    };

    const publicSettings = {
      storeName: storeSettings.storeName || 'بازرگانی سپهر',
      tagline: storeSettings.tagline || storeSettings.storeTagline || '',
      logo: storeSettings.logo || storeSettings.storeLogo || '',
      sellerName: storeSettings.sellerName || '',
      phone: storeSettings.phone || storeSettings.storePhone || '',
      mobile: storeSettings.mobile || '',
      whatsappNumber: storeSettings.whatsappNumber || '',
      address: storeSettings.address || storeSettings.storeAddress || '',
      postalCode: storeSettings.postalCode || storeSettings.storePostalCode || '',
      economicCode: storeSettings.economicCode || '',
      registrationNumber: storeSettings.registrationNumber || '',
      nationalCode: storeSettings.nationalCode || storeSettings.storeNationalId || '',
      currency: storeSettings.currency || 'تومان',
      invoiceFooterText: storeSettings.invoiceFooterText || storeSettings.invoiceFooterNote || '',
      taxEnabled: !!storeSettings.taxEnabled || !!storeSettings.enableTax,
      taxPercent: Number(storeSettings.taxPercent) || 0,
      officialTaxPercent: Number(storeSettings.officialTaxPercent ?? storeSettings.taxPercent ?? 10),
      autoApplyOfficialTax: storeSettings.autoApplyOfficialTax !== false,
      printLayout: storeSettings.printLayout || undefined,
    };

    const publicShareMeta = {
      token: shareLink.token,
      allowPdfDownload: shareLink.allowPdfDownload !== false,
      includeCustomerStatement: shareLink.includeCustomerStatement !== false,
      isOneTime: !!shareLink.isOneTime,
      maxViews: shareLink.maxViews || undefined,
      expiresAt: shareLink.expiresAt || null,
      viewCount: newViewCount,
      lastViewedAt: shouldCount ? nowIso : shareLink.lastViewedAt,
    };

    return res.json({
      success: true,
      invoice: sanitizedInvoice,
      settings: publicSettings,
      shareLink: publicShareMeta,
      customerInvoices,
      deposits: allDeposits,
      remittances: allRemittances,
      customerLedger,
    });
  } catch (err: any) {
    console.error('[Public Invoice API] error:', err);
    return res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'خطای سیستمی در بارگذاری فاکتور آنلاین.',
    });
  }
};

// 13.1 Public endpoints to fetch customer invoice via secure token (GET for standard load, POST for secure PIN verification)
app.get('/api/public/invoice/:token', publicInvoiceFetchLimiter, handlePublicInvoiceRequest);
app.post('/api/public/invoice/:token', publicInvoicePinLimiter, handlePublicInvoiceRequest);

// 13.2 Generate or Update Share Link for an Invoice or Customer Portal
app.post('/api/invoices/:id/share-link', async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (
      isReadOnlyRoleUser(authUser) ||
      authUser?.role === 'warehouse' ||
      (!isAdminUser(authUser) &&
        !authUser?.permissions?.canCreateInvoice &&
        !authUser?.permissions?.canManageCustomers)
    ) {
      return res.status(403).json({
        success: false,
        message: 'شما مجوز صدور یا مدیریت پیوند تحت وب را ندارید.',
      });
    }

    const invoiceId = req.params.id;
    const body = req.body || {};

    const { data: dbData } = await getLatestConvergedDatabase();
    const storeSettings = dbData?.settings || {};
    if (storeSettings.webInvoiceEnabled === false) {
      return res.status(403).json({
        success: false,
        message: 'قابلیت صدور لینک نسخه آنلاین در تنظیمات فروشگاه غیرفعال شده است.',
      });
    }

    const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
    const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
    const isCustomerPortalId = invoiceId.startsWith('cust-portal-');
    const rawCustomerId = isCustomerPortalId ? invoiceId.replace('cust-portal-', '') : invoiceId;

    const invoiceIndex = invoices.findIndex((inv: any) => inv?.id === invoiceId);
    const customerIndex = invoiceIndex === -1 ? customers.findIndex((c: any) => c?.id === rawCustomerId) : -1;

    if (invoiceIndex === -1 && customerIndex === -1) {
      return res.status(404).json({ success: false, message: 'فاکتور یا مشتری مورد نظر یافت نشد.' });
    }

    const existingShareLink = invoiceIndex !== -1
      ? invoices[invoiceIndex].shareLink
      : customers[customerIndex].shareLink;

    const regenerateToken = !!body.regenerateToken;
    let token = existingShareLink?.token;
    if (!token || regenerateToken) {
      token = generateShareToken();
    }

    // Apply store defaults on first issuance if caller didn't explicitly supply options
    const defaultExpiryHours = Number(storeSettings.webInvoiceDefaultExpiryHours) || 0;
    const defaultExpiresAt =
      !existingShareLink && defaultExpiryHours > 0
        ? new Date(Date.now() + defaultExpiryHours * 3600 * 1000).toISOString()
        : null;

    let resolvedExpiresAt: string | null = existingShareLink ? existingShareLink.expiresAt || null : defaultExpiresAt;
    if (body.expiresAt !== undefined) {
      if (body.expiresAt === null || body.expiresAt === '') {
        resolvedExpiresAt = null;
      } else {
        const expMs = Date.parse(String(body.expiresAt));
        if (!Number.isFinite(expMs)) {
          return res.status(400).json({ success: false, message: 'تاریخ انقضای لینک معتبر نیست.' });
        }
        resolvedExpiresAt = new Date(expMs).toISOString();
      }
    }

    const resolvedIsOneTime = body.isOneTime !== undefined ? !!body.isOneTime : !!existingShareLink?.isOneTime;
    const rawMaxViews = body.maxViews !== undefined ? Number(body.maxViews) : existingShareLink?.maxViews;
    const resolvedMaxViews = resolvedIsOneTime
      ? 1
      : rawMaxViews && Number.isFinite(rawMaxViews) && rawMaxViews > 0
      ? Math.min(100000, Math.floor(rawMaxViews))
      : undefined;

    const resolvedPinRequired =
      body.pinRequired !== undefined
        ? !!body.pinRequired
        : existingShareLink
        ? !!existingShareLink.pinRequired
        : !!storeSettings.webInvoiceRequirePinDefault;

    const rawPin =
      body.pinCode !== undefined
        ? String(body.pinCode || '').trim()
        : decryptSharePinServer(existingShareLink?.pinCodeEncrypted) || existingShareLink?.pinCode;
    const resolvedPinCode = rawPin ? String(rawPin).trim().slice(0, 32) : undefined;

    const resolvedAllowPdf =
      body.allowPdfDownload !== undefined
        ? body.allowPdfDownload !== false
        : existingShareLink
        ? existingShareLink.allowPdfDownload !== false
        : storeSettings.webInvoiceAllowPdfDownload !== false;

    const resolvedIncludeStatement =
      body.includeCustomerStatement !== undefined
        ? body.includeCustomerStatement !== false
        : existingShareLink
        ? existingShareLink.includeCustomerStatement !== false
        : true;

    const updatedShareLink = sealShareLinkServer(
      {
        token,
        enabled: body.enabled !== undefined ? body.enabled !== false : true,
        createdAt: existingShareLink?.createdAt || new Date().toISOString(),
        expiresAt: resolvedExpiresAt,
        isOneTime: resolvedIsOneTime,
        maxViews: resolvedMaxViews,
        viewCount: regenerateToken ? 0 : (Number(existingShareLink?.viewCount) || 0),
        lastViewedAt: regenerateToken ? undefined : existingShareLink?.lastViewedAt,
        pinRequired: resolvedPinRequired,
        pinCode: resolvedPinCode,
        allowPdfDownload: resolvedAllowPdf,
        includeCustomerStatement: resolvedIncludeStatement,
      },
      existingShareLink
    );

    if (invoiceIndex !== -1) {
      const currentInvoice = invoices[invoiceIndex];
      currentInvoice.shareLink = updatedShareLink;
      invoices[invoiceIndex] = currentInvoice;
    } else if (customerIndex !== -1) {
      customers[customerIndex].shareLink = updatedShareLink;
    }

    await enqueueDbWrite(async () => {
      const { data: current } = await getLatestConvergedDatabase(true);
      const actor = (current?.users || []).find((u: any) => u.id === authUser?.userId);
      const targetLabel =
        invoiceIndex !== -1
          ? `فاکتور #${invoices[invoiceIndex]?.invoiceNumber || invoiceId}`
          : `پورتال مشتری «${customers[customerIndex]?.name || rawCustomerId}»`;

      if (invoiceIndex !== -1 && Array.isArray(current.invoices)) {
        const idx = current.invoices.findIndex((i: any) => i.id === invoiceId);
        if (idx !== -1) {
          current.invoices[idx].shareLink = updatedShareLink;
          appendLogToDbObject(current, req, {
            userId: authUser?.userId || 'sys',
            userName: actor?.fullName || authUser?.username || 'کاربر',
            userRole: actor?.role || authUser?.role || 'cashier',
            userRoleTitle: actor?.roleTitle,
            category: 'sales',
            actionType: updatedShareLink.enabled ? 'share_link_update' : 'share_link_revoke',
            actionTitle: updatedShareLink.enabled ? 'صدور یا تنظیم لینک اشتراک تحت وب' : 'غیرفعال‌سازی لینک اشتراک فاکتور',
            details: `${updatedShareLink.enabled ? 'تنظیم لینک تحت وب برای' : 'ابطال لینک تحت وب'} ${targetLabel}`,
            severity: 'warning',
            entityType: 'invoice',
            entityId: invoiceId,
            entityLabel: targetLabel,
          });
          await writeDatabaseAsync(current, false, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres ShareLink Sync]:', e?.message));
          }
        }
      } else if (customerIndex !== -1 && Array.isArray(current.customers)) {
        const cIdx = current.customers.findIndex((c: any) => c.id === rawCustomerId);
        if (cIdx !== -1) {
          current.customers[cIdx].shareLink = updatedShareLink;
          appendLogToDbObject(current, req, {
            userId: authUser?.userId || 'sys',
            userName: actor?.fullName || authUser?.username || 'کاربر',
            userRole: actor?.role || authUser?.role || 'cashier',
            userRoleTitle: actor?.roleTitle,
            category: 'customer',
            actionType: updatedShareLink.enabled ? 'share_link_update' : 'share_link_revoke',
            actionTitle: updatedShareLink.enabled ? 'صدور لینک پورتال حساب مشتری' : 'لغو لینک پورتال حساب مشتری',
            details: `${updatedShareLink.enabled ? 'تنظیم لینک اشتراک برای' : 'لغو لینک اشتراک'} ${targetLabel}`,
            severity: 'warning',
            entityType: 'customer',
            entityId: rawCustomerId,
            entityLabel: targetLabel,
          });
          await writeDatabaseAsync(current, false, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres ShareLink Sync]:', e?.message));
          }
        }
      }
    });

    const configuredAppUrl = (() => {
      const raw = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
      if (!raw) return '';
      try {
        const u = new URL(raw);
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
        }
      } catch {
        // ignore invalid APP_URL
      }
      return '';
    })();
    const forwardedHost = sanitizeHostHeaderServer(req.get('x-forwarded-host'));
    const directHost = sanitizeHostHeaderServer(req.get('host'));
    const host = forwardedHost || directHost || 'localhost:3000';
    const protocol = sanitizeHttpProtocolServer(req.get('x-forwarded-proto'), req.protocol);
    const baseOrigin = configuredAppUrl || `${protocol}://${host}`;
    const fullUrl = `${baseOrigin}/v/${token}`;

    return res.json({
      success: true,
      message: 'پیوند نسخه تحت وب فاکتور با موفقیت صادر و تنظیم شد.',
      shareLink: sanitizeShareLinkForClient(updatedShareLink, true),
      fullUrl,
    });
  } catch (err: any) {
    console.error('[Share Link API] create/update error:', err);
    return res.status(500).json({ success: false, message: err.message || 'خطا در صدور لینک آنلاین فاکتور' });
  }
});

// 13.3 Revoke or Disable Share Link for an Invoice OR Customer Portal
app.delete('/api/invoices/:id/share-link', async (req, res) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (
      isReadOnlyRoleUser(authUser) ||
      authUser?.role === 'warehouse' ||
      (!isAdminUser(authUser) &&
        !authUser?.permissions?.canCreateInvoice &&
        !authUser?.permissions?.canManageCustomers)
    ) {
      return res.status(403).json({
        success: false,
        message: 'شما مجوز لغو پیوند تحت وب را ندارید.',
      });
    }
    const invoiceId = req.params.id;
    const isCustomerPortalId = invoiceId.startsWith('cust-portal-');
    const rawCustomerId = isCustomerPortalId ? invoiceId.replace('cust-portal-', '') : invoiceId;

    const { data: dbData } = await getLatestConvergedDatabase();
    const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
    const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
    const invoiceIndex = invoices.findIndex((inv: any) => inv?.id === invoiceId);
    const customerIndex = invoiceIndex === -1 ? customers.findIndex((c: any) => c?.id === rawCustomerId) : -1;

    if (invoiceIndex === -1 && customerIndex === -1) {
      return res.status(404).json({ success: false, message: 'فاکتور یا مشتری مورد نظر یافت نشد.' });
    }

    await enqueueDbWrite(async () => {
      const { data: current } = await getLatestConvergedDatabase(true);
      const actor = (current?.users || []).find((u: any) => u.id === authUser?.userId);

      if (invoiceIndex !== -1 && Array.isArray(current.invoices)) {
        const idx = current.invoices.findIndex((i: any) => i.id === invoiceId);
        if (idx !== -1 && current.invoices[idx].shareLink) {
          current.invoices[idx].shareLink.enabled = false;
          appendLogToDbObject(current, req, {
            userId: authUser?.userId || 'sys',
            userName: actor?.fullName || authUser?.username || 'کاربر',
            userRole: actor?.role || authUser?.role || 'cashier',
            userRoleTitle: actor?.roleTitle,
            category: 'sales',
            actionType: 'share_link_revoke',
            actionTitle: 'لغو لینک اشتراک فاکتور',
            details: `لغو دسترسی پیوند آنلاین فاکتور #${current.invoices[idx].invoiceNumber || invoiceId}`,
            severity: 'warning',
            entityType: 'invoice',
            entityId: invoiceId,
            entityLabel: `فاکتور #${current.invoices[idx].invoiceNumber || invoiceId}`,
          });
          await writeDatabaseAsync(current, false, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres ShareLink Revoke Sync]:', e?.message));
          }
        }
      } else if (customerIndex !== -1 && Array.isArray(current.customers)) {
        const cIdx = current.customers.findIndex((c: any) => c.id === rawCustomerId);
        if (cIdx !== -1 && current.customers[cIdx].shareLink) {
          current.customers[cIdx].shareLink.enabled = false;
          appendLogToDbObject(current, req, {
            userId: authUser?.userId || 'sys',
            userName: actor?.fullName || authUser?.username || 'کاربر',
            userRole: actor?.role || authUser?.role || 'cashier',
            userRoleTitle: actor?.roleTitle,
            category: 'customer',
            actionType: 'share_link_revoke',
            actionTitle: 'لغو لینک پورتال مشتری',
            details: `لغو دسترسی پیوند آنلاین پورتال مشتری «${current.customers[cIdx].name || rawCustomerId}»`,
            severity: 'warning',
            entityType: 'customer',
            entityId: rawCustomerId,
            entityLabel: `پورتال مشتری «${current.customers[cIdx].name || rawCustomerId}»`,
          });
          await writeDatabaseAsync(current, false, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(current).catch((e: any) => console.warn('[Postgres ShareLink Revoke Sync]:', e?.message));
          }
        }
      }
    });

    return res.json({
      success: true,
      message: 'دسترسی به لینک آنلاین با موفقیت لغو و مسدود شد.',
    });
  } catch (err: any) {
    console.error('[Share Link API] delete error:', err);
    return res.status(500).json({ success: false, message: err.message });
  }
});

// -------------------------------------------------------------
// VITE OR STATIC CLIENT SERVING
// -------------------------------------------------------------
async function startServer() {
  const server = http.createServer(app);
  // Keep-Alive timeout must be higher than Nginx keepalive_timeout (60s) to prevent race-condition 502 errors
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // Security: never expose compiled server bundle or source maps over HTTP
    app.use((req, res, next) => {
      const reqPath = (req.path || '').toLowerCase();
      if (reqPath === '/server.cjs' || reqPath.endsWith('.cjs') || reqPath.endsWith('.map')) {
        return res.status(404).end();
      }
      next();
    });
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest' ||
            base.startsWith('workbox-')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Listen immediately so Nginx / Docker healthchecks succeed in <200ms
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Factor Server] Centralized multi-user server running on http://0.0.0.0:${PORT}`);
    console.log(`[Factor Server] Persistent storage mounted at: ${DATA_DIR}`);

    // Initialize PostgreSQL cleanly after port binding, then run queued startup migration & backup check
    (async () => {
      try {
        await testAndInitPostgres().catch((err: any) => {
          console.warn('[PostgreSQL Bootstrap Warning]:', err.message);
        });
        await enqueueDbWrite(async () => {
          const { data: current } = await getLatestConvergedDatabase(true);
          const migrated = ensureUsersPasswordsHashed(current.users || []);
          if (migrated.changed) {
            current.users = migrated.users;
            await writeDatabaseAsync(current, false, false);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(current).catch(() => {});
            }
            console.log('[Security] Migrated legacy plaintext user passwords to scrypt hashes.');
            if (process.env.NODE_ENV === 'production' && !INITIAL_ADMIN_PASSWORD) {
              console.warn('[Security] Default bootstrap passwords detected in production. Change user passwords immediately or set INITIAL_ADMIN_PASSWORD / INITIAL_USER_PASSWORD in .env.');
            }
          }
          const existingBackups = getBackupsList();
          if (existingBackups.length === 0) {
            createBackup('startup', 'نسخه اولیه راه‌اندازی سیستم و دیتابیس');
          }
        });
      } catch (e) {
        console.error('[Backup Engine] Failed initial startup tasks:', e);
      }
    })();

    // Schedule automated periodic backup check (every 4 hours)
    const autoBackupInterval = setInterval(() => {
      try {
        createBackup('auto', 'پشتیبان‌گیری خودکار دوره‌ای سیستم');
      } catch (err) {
        console.error('[Backup Engine] Scheduled auto-backup error:', err);
      }
    }, 4 * 60 * 60 * 1000);
    autoBackupInterval.unref();

    // Schedule Standby / Primary background auto-sync checker (evaluates every 60s)
    const serverSyncInterval = setInterval(() => {
      try {
        const cfg = loadNodeSyncConfig(DATA_DIR);
        if (!cfg.autoSyncEnabled || !cfg.peerUrl || cfg.splitBrainPaused) return;
        const intervalMs = Math.max(1, cfg.autoSyncIntervalMinutes || 10) * 60 * 1000;
        const lastMs = cfg.lastSyncAt ? Date.parse(cfg.lastSyncAt) : 0;
        if (!lastMs || Date.now() - lastMs >= intervalMs) {
          executeScheduledOrManualSyncCycle(false).catch((err) => {
            console.warn('[ServerSync] Background auto-sync error:', err?.message || err);
          });
        }
      } catch (err) {
        console.warn('[ServerSync] Auto-sync scheduler error:', err);
      }
    }, 60 * 1000);
    serverSyncInterval.unref();

    // Clean shutdown when running as PID 1 in Docker (clears background timers & drains in-flight DB writes)
    let isShuttingDown = false;
    const handleShutdown = (signal: string) => {
      if (isShuttingDown) return;
      isShuttingDown = true;
      console.log(`[Factor Server] Received ${signal}, draining in-flight writes and shutting down...`);

      clearInterval(authCleanupTimer);
      clearTimeout(proformaStartupTimer);
      clearInterval(proformaInterval);
      clearTimeout(followUpStartupTimer);
      clearInterval(followUpInterval);
      if (chequeReminderDebounceTimer) {
        clearTimeout(chequeReminderDebounceTimer);
        chequeReminderDebounceTimer = null;
      }
      clearTimeout(chequeStartupTimer);
      clearInterval(chequeInterval);
      clearInterval(autoBackupInterval);
      clearInterval(serverSyncInterval);

      const forceExitTimer = setTimeout(() => process.exit(0), 3000);
      forceExitTimer.unref();

      server.close(() => {
        dbWriteQueue
          .catch(() => {})
          .finally(() => {
            clearTimeout(forceExitTimer);
            process.exit(0);
          });
      });
    };

    process.on('SIGTERM', () => handleShutdown('SIGTERM'));
    process.on('SIGINT', () => handleShutdown('SIGINT'));
  });
}

startServer();

