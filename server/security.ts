import express from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  DATA_DIR,
  normalizePersianDigitsServer,
} from './config';
import {
  sanitizeTelegramBotToken,
  reconcileServerExitSlips,
} from './utils/netAndDates';
import { mergeActivityLogs } from './audit';

// Rate Limiters
export const apiGeneralLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: 'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی صبر کرده و مجدداً تلاش نمایید.',
  },
});

export const dbWriteLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: {
    success: false,
    message: 'نرخ ذخیره‌سازی اطلاعات فراتر از حد مجاز است. لطفاً چند لحظه صبر نمایید.',
  },
});

export const activityLogWriteLimiter = rateLimit({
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

export const telegramWebhookLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: { ok: false },
});

export const authLoginLimiter = rateLimit({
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

export const publicInvoiceFetchLimiter = rateLimit({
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

export const publicInvoicePinLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 15,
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

export const SESSION_COOKIE_NAME = 'mana_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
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

export const SESSION_SECRET = loadOrCreateSessionSecret();

export function isHashedSecret(val?: string): boolean {
  return typeof val === 'string' && val.startsWith('scrypt$') && val.split('$').length === 3;
}

export function hashSecret(plain: string): string {
  const clean = String(plain || '').trim();
  if (!clean) return '';
  if (isHashedSecret(clean)) return clean;
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifySecret(plain: string, stored?: string): boolean {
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

  const candBuf = Buffer.from(candidate, 'utf-8');
  const targetBuf = Buffer.from(target, 'utf-8');
  if (candBuf.length !== targetBuf.length) return false;
  return crypto.timingSafeEqual(candBuf, targetBuf);
}

export function ensureUsersPasswordsHashed(users: any[]): { users: any[]; changed: boolean } {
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

export const DEFAULT_ROLE_PERMISSIONS_SERVER: Record<string, Record<string, boolean>> = {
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

export function normalizeUserPermissionsServer(role: string, perms?: Record<string, any> | null): Record<string, boolean> {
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

export function verifyUserPasswordServer(user: any, rawPassword: string): boolean {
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

export function encryptSharePinServer(plainPin?: string): string | undefined {
  const clean = String(plainPin || '').trim();
  if (!clean) return undefined;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSharePinEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `encv1$${iv.toString('hex')}$${tag.toString('hex')}$${enc.toString('hex')}`;
}

export function decryptSharePinServer(stored?: string): string | undefined {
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

export function sealShareLinkServer(link: any, prevLink?: any): any {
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

export function sanitizeShareLinkForClient(link: any, canViewPin: boolean): any {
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

export function computeSessionFingerprint(user: any): string {
  const material = `${String(user?.password || '')}::${String(user?.pin || '')}`;
  return crypto.createHmac('sha256', SESSION_SECRET).update(material).digest('hex').slice(0, 16);
}

export function sanitizeUserForClient(u: any): any {
  if (!u || typeof u !== 'object') return u;
  const { password, pin, ...safe } = u;
  const normalizedPerms = normalizeUserPermissionsServer(safe.role, safe.permissions);
  return {
    ...safe,
    permissions: normalizedPerms,
    hasPassword: Boolean(password || pin),
    mustChangePassword: Boolean(safe.mustChangePassword),
  };
}

export interface AuthSessionPayload {
  userId: string;
  username: string;
  role: string;
  permissions: Record<string, boolean>;
  pwSig?: string;
  exp: number;
}

export interface AuthenticatedRequest extends express.Request {
  authUser?: AuthSessionPayload;
}

export function isAdminUser(user?: { role?: string; permissions?: Record<string, boolean> } | null): boolean {
  return Boolean(user && (user.role === 'admin' || user.permissions?.canAccessAdmin === true));
}

export function isReadOnlyAccountant(user?: { role?: string } | null): boolean {
  return Boolean(user && user.role === 'accountant');
}

export function isReadOnlyRoleUser(user?: { role?: string } | null): boolean {
  return Boolean(user && user.role === 'accountant');
}

export function getSafeUserRoleTitleServer(u: any): string {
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

export function canUserSendMessagesServer(userOrAuth: any, settings?: any): boolean {
  if (!userOrAuth) return false;
  if (settings?.enableUserMessaging === false) return false;
  if (isAdminUser(userOrAuth) || userOrAuth.role === 'supervisor' || userOrAuth.permissions?.canManageUsers) {
    return true;
  }
  return settings?.allowAllUsersToSendMessages !== false;
}

export function buildSafeMessageRecipients(allUsers: any[], authUser?: AuthSessionPayload, settings?: any): any[] {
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

export function filterUserMessagesForClient(rawMessages: any, userId?: string, settings?: any): any[] {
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

export function sanitizeDbForClient(data: any, authUser?: AuthSessionPayload): any {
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

export function signSessionToken(user: any): string {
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

export function verifySessionToken(token?: string | null): AuthSessionPayload | null {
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

export function parseCookies(cookieHeader?: string): Record<string, string> {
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

export function extractAuthToken(req: express.Request): string | null {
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

export function setSessionCookie(req: express.Request, res: express.Response, token: string) {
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

export function clearSessionCookie(res: express.Response, req?: express.Request) {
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

export interface LoginAttemptState {
  count: number;
  lockedUntil: number;
  updatedAt: number;
}
export const loginAttemptsMap = new Map<string, LoginAttemptState>();
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 60 * 1000;

export function getLoginAttemptKey(req: express.Request, username: string): string {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return `${ip}:${username.trim().toLowerCase()}`;
}

export function checkLoginLockout(key: string): number {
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

export function recordFailedLoginAttempt(key: string): { attemptsLeft: number; lockedSeconds: number } {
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

export function clearLoginAttempts(key: string) {
  loginAttemptsMap.delete(key);
}
