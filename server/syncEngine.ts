import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dns from 'dns';
import net from 'net';

export type ServerNodeRole = 'primary' | 'standby' | 'standalone';
export type AutoSyncDirection = 'pull_from_peer' | 'push_to_peer';
export type SyncStrategy = 'smart_merge' | 'mirror_remote';
export type ConflictResolutionPolicy = 'newer_wins' | 'local_wins' | 'remote_wins';

export interface StoredNodeSyncConfig {
  serverLabel: string;
  nodeRole: ServerNodeRole;
  peerUrl: string;
  syncSecret: string;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  autoSyncDirection: AutoSyncDirection;
  lastSyncAt?: string;
  lastSyncStatus?: 'idle' | 'success' | 'warning' | 'error' | 'conflict_paused';
  lastSyncMessage?: string;
  splitBrainPaused?: boolean;
  lastKnownPeerChecksum?: string;
  lastKnownPeerBusinessChecksum?: string;
}

export interface NodeSyncBaseline {
  updatedAt: string;
  businessChecksum: string;
  recordHashes: Record<string, string>;
  categoriesChecksum: string;
  settingsChecksum: string;
  tombstonesChecksum: string;
}

export interface SyncDiffItemPreview {
  id: string;
  collection: string;
  kind: 'only_local' | 'only_remote' | 'conflict' | 'deleted_in_local' | 'deleted_in_remote';
  title: string;
  subtitle?: string;
  localSummary?: string;
  remoteSummary?: string;
  localUpdatedAt?: string;
  remoteUpdatedAt?: string;
  recommendedWinner?: 'local' | 'remote';
  changedFields?: string[];
}

export interface SyncCollectionDiffSummary {
  key: string;
  title: string;
  localCount: number;
  remoteCount: number;
  onlyLocalCount: number;
  onlyRemoteCount: number;
  conflictCount: number;
  deletedInLocalCount: number;
  deletedInRemoteCount: number;
  identicalCount: number;
  truncatedCount?: number;
  items: SyncDiffItemPreview[];
}

export interface ServerSyncDiffReport {
  comparedAt: string;
  sourceType: 'peer' | 'file';
  localMeta: {
    label: string;
    revision: number;
    updatedAt: string;
    checksum: string;
    businessChecksum?: string;
    counts: Record<string, number>;
  };
  remoteMeta: {
    label: string;
    revision: number;
    updatedAt: string;
    checksum: string;
    businessChecksum?: string;
    counts: Record<string, number>;
  };
  settingsChanged: boolean;
  settingsSummary?: {
    localUpdatedAt?: string;
    remoteUpdatedAt?: string;
    changedKeys: string[];
    nodeLocalChangedKeys?: string[];
  };
  categoriesDiff: {
    onlyLocal: string[];
    onlyRemote: string[];
    deletedInLocal: string[];
    deletedInRemote: string[];
  };
  totals: {
    onlyLocal: number;
    onlyRemote: number;
    conflicts: number;
    deletions: number;
    hasDifferences: boolean;
  };
  collections: SyncCollectionDiffSummary[];
}

export interface SyncApplyOptions {
  strategy: SyncStrategy;
  conflictPolicy: ConflictResolutionPolicy;
  resolutionOverrides?: Record<string, 'local' | 'remote'>;
  modules?: string[];
  respectTombstones?: boolean;
  preserveNodeNetworkSettings?: boolean;
}

export const NODE_LOCAL_SETTING_KEYS = [
  'telegramApiUrl',
  'telegramProxyUrl',
  'aiBaseUrl',
  'aiProvider',
  'aiTranscriptionEngine',
  'aiTinyAsrLang',
  'aiModel',
  'aiApiKey',
  'aiProfiles',
  'telegramBotToken',
  'telegramWebhookSecret',
  'telegramChatId',
] as const;

const COLLECTION_DEFINITIONS: Array<{ key: string; title: string; tombstoneKey?: string }> = [
  { key: 'invoices', title: 'فاکتورها و پیش‌فاکتورهای فروش', tombstoneKey: 'invoices' },
  { key: 'products', title: 'کالاها و موجودی انبار', tombstoneKey: 'products' },
  { key: 'customers', title: 'مشتریان و طرف‌حساب‌ها', tombstoneKey: 'customers' },
  { key: 'customerTransactions', title: 'تراکنش‌های مالی و دریافت/پرداخت', tombstoneKey: 'customerTransactions' },
  { key: 'purchaseInvoices', title: 'فاکتورهای خرید و خدمات', tombstoneKey: 'purchaseInvoices' },
  { key: 'inboundReceipts', title: 'حواله‌های ورود به انبار', tombstoneKey: 'inboundReceipts' },
  { key: 'directTransfers', title: 'حواله‌های انتقال و امانی', tombstoneKey: 'directTransfers' },
  { key: 'movements', title: 'کاردکس گردش کالا' },
  { key: 'savedVehicles', title: 'خودروها و ناوگان حمل', tombstoneKey: 'savedVehicles' },
  { key: 'users', title: 'کاربران و دسترسی‌ها', tombstoneKey: 'users' },
  { key: 'userMessages', title: 'پیام‌های داخلی کاربران' },
];

const MODULE_TO_COLLECTIONS: Record<string, string[]> = {
  invoices: ['invoices'],
  products: ['products'],
  customers: ['customers', 'customerTransactions'],
  purchaseInvoices: ['purchaseInvoices', 'inboundReceipts'],
  movements: ['movements', 'directTransfers', 'savedVehicles'],
  users: ['users'],
  messages: ['userMessages'],
};

const FIELD_LABELS_FA: Record<string, string> = {
  name: 'نام',
  fullName: 'نام کامل',
  username: 'نام کاربری',
  password: 'رمز عبور',
  pin: 'کد پین',
  roleTitle: 'عنوان شغلی',
  title: 'عنوان',
  code: 'کد',
  barcode: 'بارکد',
  category: 'دسته‌بندی',
  unit: 'واحد',
  stock: 'موجودی',
  minStockAlert: 'حد هشدار موجودی',
  variants: 'تنوع‌ها',
  sellPrice: 'قیمت فروش',
  buyPrice: 'قیمت خرید',
  purchasePrice: 'قیمت خرید',
  wholesalePrice: 'قیمت همکار',
  priceHistory: 'تاریخچه قیمت',
  finalTotal: 'مبلغ نهایی',
  subtotal: 'جمع اقلام',
  paidAmount: 'مبلغ پرداخت‌شده',
  paymentStatus: 'وضعیت تسویه',
  paymentMethod: 'روش پرداخت',
  items: 'اقلام سند',
  status: 'وضعیت',
  isProforma: 'نوع سند (پیش‌فاکتور/فاکتور)',
  phone: 'تلفن',
  address: 'نشانی',
  customerName: 'نام مشتری',
  supplierName: 'نام تامین‌کننده',
  chequeNumber: 'شماره چک',
  chequeDueDate: 'تاریخ سررسید چک',
  plateNumber: 'شماره پلاک',
  driverName: 'نام راننده',
  warehouseId: 'انبار',
  amount: 'مبلغ',
  type: 'نوع',
  date: 'تاریخ',
  notes: 'توضیحات',
  isActive: 'وضعیت فعال',
  role: 'نقش کاربری',
  permissions: 'مجوزها',
  exitSlip: 'حواله خروج',
  shareLink: 'لینک اشتراک وب',
  returnRecords: 'سوابق بازگشت',
};

// ---------------------------------------------------------------------------
// SSRF & Peer URL Validation
// ---------------------------------------------------------------------------

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isBlockedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase().split('%')[0];
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (mapped.includes('.')) {
      return isBlockedIpv4(mapped);
    }
    const hexParts = mapped.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (Number.isFinite(hi) && Number.isFinite(lo) && hi >= 0 && hi <= 0xffff && lo >= 0 && lo <= 0xffff) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isBlockedIpv4(ipv4);
      }
    }
    return true;
  }
  if (lower.startsWith('64:ff9b:')) {
    return true; // NAT64 IPv4/IPv6 translation
  }
  if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // link-local fe80::/10
  }
  if (lower.startsWith('fc') || lower.startsWith('fd')) {
    return true; // unique local fc00::/7
  }
  if (lower.startsWith('ff')) {
    return true; // multicast
  }
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const clean = String(ip || '').trim();
  const ver = net.isIP(clean);
  if (ver === 4) return isBlockedIpv4(clean);
  if (ver === 6) return isBlockedIpv6(clean);
  return true;
}

export async function validateSafePeerUrl(rawUrl: string): Promise<{ valid: boolean; normalizedUrl?: string; error?: string }> {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { valid: false, error: 'آدرس سرور مقابل وارد نشده است.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'فرمت آدرس سرور مقابل معتبر نیست (مثال: https://ir.yourdomain.com).' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'فقط پروتکل‌های http و https برای آدرس سرور مجاز هستند.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'درج نام کاربری یا رمز عبور داخل آدرس URL مجاز نیست.' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    return { valid: false, error: 'آدرس‌های لوکال یا داخلی برای همگام‌سازی بین دو سرور مجاز نیستند.' };
  }

  if (net.isIP(hostname) !== 0) {
    if (isBlockedIpAddress(hostname)) {
      return { valid: false, error: 'آی‌پی‌های خصوصی، لوکال یا متادیتا مجاز نیستند. لطفاً دامنه یا IP عمومی سرور مقابل را وارد کنید.' };
    }
    return { valid: true, normalizedUrl: `${parsed.protocol}//${parsed.host}` };
  }

  try {
    const records = await dns.promises.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      return { valid: false, error: 'نام دامنه سرور مقابل قابل شناسایی (DNS Lookup) نیست.' };
    }
    for (const rec of records) {
      if (isBlockedIpAddress(rec.address)) {
        return { valid: false, error: 'دامنه واردشده به یک آی‌پی داخلی یا غیرمجاز اشاره می‌کند.' };
      }
    }
  } catch {
    return { valid: false, error: 'امکان ترجمه DNS برای دامنه سرور مقابل وجود ندارد. اتصال اینترنت و دامنه را بررسی کنید.' };
  }

  return { valid: true, normalizedUrl: `${parsed.protocol}//${parsed.host}` };
}

// ---------------------------------------------------------------------------
// Node Config & Baseline Storage (Isolated per server)
// ---------------------------------------------------------------------------

export function getNodeSyncConfigPath(dataDir: string): string {
  return path.join(dataDir, '.server_sync_node.json');
}

export function getNodeSyncBaselinePath(dataDir: string): string {
  return path.join(dataDir, '.server_sync_baseline.json');
}

export function loadNodeSyncConfig(dataDir: string): StoredNodeSyncConfig {
  const defaults: StoredNodeSyncConfig = {
    serverLabel: 'سرور فعلی',
    nodeRole: 'standalone',
    peerUrl: '',
    syncSecret: '',
    autoSyncEnabled: false,
    autoSyncIntervalMinutes: 10,
    autoSyncDirection: 'pull_from_peer',
    lastSyncStatus: 'idle',
    splitBrainPaused: false,
  };
  try {
    const filePath = getNodeSyncConfigPath(dataDir);
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      return {
        ...defaults,
        ...parsed,
        autoSyncIntervalMinutes: Math.max(1, Math.min(1440, Number(parsed?.autoSyncIntervalMinutes) || 10)),
      };
    }
  } catch (err) {
    console.warn('[ServerSync] Failed to read node sync config:', err);
  }
  return defaults;
}

export function isNodeSyncStorageWritable(dataDir: string): boolean {
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.accessSync(dataDir, fs.constants.W_OK);
    const filePath = getNodeSyncConfigPath(dataDir);
    if (fs.existsSync(filePath)) {
      fs.accessSync(filePath, fs.constants.W_OK);
    }
    return true;
  } catch {
    return false;
  }
}

export function saveNodeSyncConfigWithError(
  dataDir: string,
  cfg: StoredNodeSyncConfig
): { ok: boolean; code?: string; error?: string } {
  let tmp = '';
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const filePath = getNodeSyncConfigPath(dataDir);
    tmp = `${filePath}.tmp.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, filePath);
    return { ok: true };
  } catch (err: any) {
    if (tmp) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // ignore cleanup failure
      }
    }
    console.error('[ServerSync] Failed to save node sync config:', err);
    return {
      ok: false,
      code: typeof err?.code === 'string' ? err.code : undefined,
      error: err?.message || 'Unknown filesystem error',
    };
  }
}

export function saveNodeSyncConfig(dataDir: string, cfg: StoredNodeSyncConfig): boolean {
  return saveNodeSyncConfigWithError(dataDir, cfg).ok;
}

export function loadNodeSyncBaseline(dataDir: string): NodeSyncBaseline | null {
  try {
    const filePath = getNodeSyncBaselinePath(dataDir);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.businessChecksum === 'string' && parsed.recordHashes && typeof parsed.recordHashes === 'object') {
      return parsed as NodeSyncBaseline;
    }
  } catch (err) {
    console.warn('[ServerSync] Failed to read node sync baseline:', err);
  }
  return null;
}

export function saveNodeSyncBaseline(dataDir: string, db: any): boolean {
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const fp = buildBusinessFingerprint(db);
    const baseline: NodeSyncBaseline = {
      updatedAt: new Date().toISOString(),
      businessChecksum: fp.businessChecksum,
      recordHashes: fp.recordHashes,
      categoriesChecksum: fp.categoriesChecksum,
      settingsChecksum: fp.settingsChecksum,
      tombstonesChecksum: fp.tombstonesChecksum,
    };
    const filePath = getNodeSyncBaselinePath(dataDir);
    const tmp = `${filePath}.tmp.${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(baseline), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, filePath);
    return true;
  } catch (err) {
    console.error('[ServerSync] Failed to save node sync baseline:', err);
    return false;
  }
}

export function getEnvSyncSecretStatus(): { raw: string; active: boolean; tooShort: boolean } {
  const raw = String(process.env.SYNC_SECRET || '').trim();
  return {
    raw,
    active: raw.length >= 8,
    tooShort: raw.length > 0 && raw.length < 8,
  };
}

export function getEffectiveSyncSecret(cfg: StoredNodeSyncConfig): string {
  const envStatus = getEnvSyncSecretStatus();
  if (envStatus.active) return envStatus.raw;
  const savedSecret = String(cfg.syncSecret || '').trim();
  if (savedSecret.length >= 8) return savedSecret;
  return savedSecret || envStatus.raw;
}

export function verifySyncSecretHeader(provided: string, expected: string): boolean {
  const p = String(provided || '').trim();
  const e = String(expected || '').trim();
  if (!p || !e || e.length < 8) return false;
  const h1 = crypto.createHash('sha256').update(p).digest();
  const h2 = crypto.createHash('sha256').update(e).digest();
  return crypto.timingSafeEqual(h1, h2);
}

// ---------------------------------------------------------------------------
// Canonicalization, Default-Salt Normalization & Fingerprinting
// ---------------------------------------------------------------------------

const defaultPinMatchCache = new Map<string, boolean>();

function isDefaultSeedPinHash(storedHash: any): boolean {
  if (typeof storedHash !== 'string') return false;
  if (storedHash === '1234') return true;
  if (!storedHash.startsWith('scrypt$')) return false;

  const cached = defaultPinMatchCache.get(storedHash);
  if (cached !== undefined) return cached;

  let matched = false;
  try {
    const parts = storedHash.split('$');
    if (parts.length === 3) {
      const salt = parts[1];
      const expectedHex = parts[2];
      const derived = crypto.scryptSync('1234', salt, 64);
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      if (derived.length === expectedBuf.length) {
        matched = crypto.timingSafeEqual(derived, expectedBuf);
      }
    }
  } catch {
    matched = false;
  }

  if (defaultPinMatchCache.size >= 500) {
    const firstKey = defaultPinMatchCache.keys().next().value;
    if (firstKey !== undefined) defaultPinMatchCache.delete(firstKey);
  }
  defaultPinMatchCache.set(storedHash, matched);
  return matched;
}

function canonicalizeRecordForDiff(collection: string, rec: any): any {
  if (!rec || typeof rec !== 'object') return rec;
  if (collection !== 'users') return rec;
  const copy = { ...rec };
  if (isDefaultSeedPinHash(copy.password)) {
    copy.password = '__DEFAULT_SEED_PIN_1234__';
  }
  if (isDefaultSeedPinHash(copy.pin)) {
    copy.pin = '__DEFAULT_SEED_PIN_1234__';
  }
  return copy;
}

function sortKeysDeep(val: any): any {
  if (val === null || val === undefined) return undefined;
  if (Array.isArray(val)) {
    return val.map((item) => sortKeysDeep(item));
  }
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    const keys = Object.keys(val).sort();
    for (const k of keys) {
      const next = sortKeysDeep(val[k]);
      if (next !== undefined) {
        out[k] = next;
      }
    }
    return out;
  }
  return val;
}

function stableRecordSignature(record: any): string {
  try {
    return JSON.stringify(sortKeysDeep(record));
  } catch {
    return '';
  }
}

function sha256Hex(str: string): string {
  return crypto.createHash('sha256').update(str).digest('hex');
}

function extractBusinessSettingsForCompare(settings: any): Record<string, any> {
  if (!settings || typeof settings !== 'object') return {};
  const nodeLocalSet = new Set<string>(NODE_LOCAL_SETTING_KEYS);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(settings)) {
    if (k === 'updatedAt' || nodeLocalSet.has(k)) continue;
    out[k] = v;
  }
  return out;
}

function normalizeTombstonesForFingerprint(db: any): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const ts = db?.tombstones && typeof db.tombstones === 'object' ? db.tombstones : {};
  const keys = [
    'invoices',
    'products',
    'customers',
    'purchaseInvoices',
    'inboundReceipts',
    'directTransfers',
    'savedVehicles',
    'customerTransactions',
    'users',
    'categories',
  ];
  for (const k of keys) {
    const set = new Set<string>(Array.isArray(ts[k]) ? ts[k].map(String) : []);
    if (k === 'invoices' && Array.isArray(db?.deletedInvoiceIds)) {
      db.deletedInvoiceIds.forEach((id: any) => set.add(String(id)));
    }
    out[k] = Array.from(set).sort();
  }
  return out;
}

export interface BusinessFingerprint {
  businessChecksum: string;
  recordHashes: Record<string, string>;
  categoriesChecksum: string;
  settingsChecksum: string;
  tombstonesChecksum: string;
}

export function buildBusinessFingerprint(db: any): BusinessFingerprint {
  const recordHashes: Record<string, string> = {};
  for (const def of COLLECTION_DEFINITIONS) {
    const arr = Array.isArray(db?.[def.key]) ? db[def.key] : [];
    for (const item of arr) {
      if (item && item.id) {
        const canonical = canonicalizeRecordForDiff(def.key, item);
        recordHashes[`${def.key}:${String(item.id)}`] = sha256Hex(stableRecordSignature(canonical));
      }
    }
  }

  const normalizedCats = (Array.isArray(db?.categories) ? db.categories : [])
    .map(normalizeCatKey)
    .filter(Boolean)
    .sort();
  const categoriesChecksum = sha256Hex(JSON.stringify(normalizedCats));
  const settingsChecksum = sha256Hex(stableRecordSignature(extractBusinessSettingsForCompare(db?.settings)));
  const tombstonesChecksum = sha256Hex(stableRecordSignature(normalizeTombstonesForFingerprint(db)));

  const sortedRecordKeys = Object.keys(recordHashes).sort();
  const recordEntries = sortedRecordKeys.map((k) => [k, recordHashes[k]]);
  const businessChecksum = sha256Hex(
    JSON.stringify({
      records: recordEntries,
      categoriesChecksum,
      settingsChecksum,
      tombstonesChecksum,
    })
  );

  return {
    businessChecksum,
    recordHashes,
    categoriesChecksum,
    settingsChecksum,
    tombstonesChecksum,
  };
}

export function computeBusinessChecksum(db: any): string {
  return buildBusinessFingerprint(db).businessChecksum;
}

function isFreshUntouchedSeedDb(db: any): boolean {
  const emptyCollections = [
    'invoices',
    'purchaseInvoices',
    'inboundReceipts',
    'directTransfers',
    'movements',
    'customerTransactions',
    'userMessages',
  ];
  for (const key of emptyCollections) {
    if (Array.isArray(db?.[key]) && db[key].length > 0) return false;
  }
  const prodSeed = new Set(['prod-1', 'prod-2', 'prod-3', 'prod-4']);
  const custSeed = new Set(['cust-1', 'cust-2']);
  const userSeed = new Set(['user-1', 'user-2', 'user-3', 'user-4', 'user-5']);

  for (const p of Array.isArray(db?.products) ? db.products : []) {
    if (!prodSeed.has(String(p?.id))) return false;
  }
  for (const c of Array.isArray(db?.customers) ? db.customers : []) {
    if (!custSeed.has(String(c?.id))) return false;
  }
  for (const u of Array.isArray(db?.users) ? db.users : []) {
    if (!userSeed.has(String(u?.id))) return false;
  }
  return true;
}

function parseTimestampMs(raw?: any): number {
  if (!raw) return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const str = String(raw).trim();
  if (!str) return 0;
  const parsed = Date.parse(str);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getRecordTimestampMs(rec: any): number {
  if (!rec || typeof rec !== 'object') return 0;
  return Math.max(
    parseTimestampMs(rec.updatedAt),
    parseTimestampMs(rec.convertedAt),
    parseTimestampMs(rec.paidDate),
    parseTimestampMs(rec.createdAt)
  );
}

function getRecordTimestampDisplay(rec: any): string {
  if (!rec || typeof rec !== 'object') return '';
  return String(rec.updatedAt || rec.convertedAt || rec.date || rec.createdAt || '');
}

function formatItemTitle(collection: string, rec: any): { title: string; subtitle?: string } {
  if (!rec || typeof rec !== 'object') return { title: 'رکورد نامشخص' };
  switch (collection) {
    case 'invoices':
      return {
        title: `${rec.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} #${rec.invoiceNumber || rec.id}`,
        subtitle: rec.customerName || 'مشتری عمومی',
      };
    case 'products':
      return {
        title: rec.name || `کالای ${rec.code || rec.id}`,
        subtitle: `کد: ${rec.code || rec.barcode || '-'}`,
      };
    case 'customers':
      return {
        title: rec.name || 'مشتری بدون نام',
        subtitle: rec.phone || '',
      };
    case 'customerTransactions':
      return {
        title: rec.title || (rec.type === 'deposit' ? 'واریزی مشتری' : 'بدهی مشتری'),
        subtitle: rec.customerName || '',
      };
    case 'purchaseInvoices':
      return {
        title: `فاکتور خرید #${rec.invoiceNumber || rec.id}`,
        subtitle: rec.supplierName || '',
      };
    case 'inboundReceipts':
      return {
        title: `رسید ورود #${rec.receiptNumber || rec.id}`,
        subtitle: rec.supplierName || '',
      };
    case 'directTransfers':
      return {
        title: `حواله #${rec.transferNumber || rec.id}`,
        subtitle: rec.title || rec.receiverName || '',
      };
    case 'movements':
      return {
        title: rec.productName || 'گردش انبار',
        subtitle: `${rec.date || ''} · ${rec.note || ''}`.trim(),
      };
    case 'savedVehicles':
      return {
        title: rec.plateNumber || rec.driverName || 'خودرو',
        subtitle: rec.vehicleType || '',
      };
    case 'users':
      return {
        title: rec.fullName || rec.username || 'کاربر',
        subtitle: rec.username ? `@${rec.username}` : '',
      };
    case 'userMessages':
      return {
        title: rec.title || 'پیام داخلی',
        subtitle: rec.senderName || '',
      };
    default:
      return { title: String(rec.name || rec.title || rec.id || '') };
  }
}

function formatItemSummary(collection: string, rec: any): string {
  if (!rec || typeof rec !== 'object') return '-';
  switch (collection) {
    case 'invoices':
      return `مبلغ: ${Number(rec.finalTotal || 0).toLocaleString('fa-IR')} · پرداختی: ${Number(rec.paidAmount || 0).toLocaleString('fa-IR')} · اقلام: ${Array.isArray(rec.items) ? rec.items.length : 0}`;
    case 'products':
      return `موجودی: ${Number(rec.stock || 0)} · فروش: ${Number(rec.sellPrice || 0).toLocaleString('fa-IR')} · خرید: ${Number(rec.buyPrice || 0).toLocaleString('fa-IR')}`;
    case 'customers':
      return `تلفن: ${rec.phone || '-'} · نوع: ${rec.customerType === 'colleague' ? 'همکار' : 'عادی'}`;
    case 'customerTransactions':
      return `${rec.type === 'deposit' ? 'بستانکار/واریز' : 'بدهکار'} · ${Number(rec.amount || 0).toLocaleString('fa-IR')} · ${rec.date || ''}`;
    case 'purchaseInvoices':
      return `جمع: ${Number(rec.finalTotal || 0).toLocaleString('fa-IR')} · وضعیت: ${rec.status || '-'}`;
    case 'inboundReceipts':
      return `تعداد تایید: ${Number(rec.totalReceivedQuantity || 0)} · وضعیت: ${rec.status || '-'}`;
    case 'directTransfers':
      return `گیرنده: ${rec.receiverName || '-'} · وضعیت: ${rec.status || '-'}`;
    case 'movements':
      return `تعداد: ${Number(rec.quantity || 0)} · مانده: ${Number(rec.remainingStock || 0)}`;
    case 'users':
      return `نقش: ${rec.role || '-'} · ${rec.isActive === false ? 'غیرفعال' : 'فعال'}`;
    default:
      return String(rec.updatedAt || rec.createdAt || 'ثبت‌شده');
  }
}

function getChangedFieldLabels(collection: string, localRec: any, remoteRec: any): string[] {
  if (!localRec || !remoteRec) return [];
  const normLocal = canonicalizeRecordForDiff(collection, localRec);
  const normRemote = canonicalizeRecordForDiff(collection, remoteRec);
  const keys = new Set([...Object.keys(normLocal), ...Object.keys(normRemote)]);
  const changed: string[] = [];
  for (const k of keys) {
    if (k === 'updatedAt') continue;
    if (stableRecordSignature(normLocal[k]) !== stableRecordSignature(normRemote[k])) {
      changed.push(FIELD_LABELS_FA[k] || k);
    }
  }
  return changed.slice(0, 8);
}

function normalizeCatKey(c: any): string {
  return String(c || '')
    .replace(/[\u200B\uFEFF]/g, '')
    .replace(/[يیى]/g, 'ی')
    .replace(/[كک]/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// ---------------------------------------------------------------------------
// Read-only Database Diff Engine
// ---------------------------------------------------------------------------

export function computeDbQuickCounts(db: any): Record<string, number> {
  return {
    invoices: Array.isArray(db?.invoices) ? db.invoices.length : 0,
    products: Array.isArray(db?.products) ? db.products.length : 0,
    customers: Array.isArray(db?.customers) ? db.customers.length : 0,
    customerTransactions: Array.isArray(db?.customerTransactions) ? db.customerTransactions.length : 0,
    purchaseInvoices: Array.isArray(db?.purchaseInvoices) ? db.purchaseInvoices.length : 0,
    inboundReceipts: Array.isArray(db?.inboundReceipts) ? db.inboundReceipts.length : 0,
    directTransfers: Array.isArray(db?.directTransfers) ? db.directTransfers.length : 0,
    movements: Array.isArray(db?.movements) ? db.movements.length : 0,
    users: Array.isArray(db?.users) ? db.users.length : 0,
  };
}

export function diffDatabases(
  localDb: any,
  remoteDb: any,
  opts?: {
    sourceType?: 'peer' | 'file';
    localLabel?: string;
    remoteLabel?: string;
    maxPreviewPerCollection?: number;
  }
): ServerSyncDiffReport {
  const maxPreview = opts?.maxPreviewPerCollection ?? 80;
  const localTombstones = localDb?.tombstones || {};
  const remoteTombstones = remoteDb?.tombstones || {};

  const collections: SyncCollectionDiffSummary[] = [];
  let totalOnlyLocal = 0;
  let totalOnlyRemote = 0;
  let totalConflicts = 0;
  let totalDeletions = 0;

  for (const def of COLLECTION_DEFINITIONS) {
    const localArr = Array.isArray(localDb?.[def.key]) ? localDb[def.key] : [];
    const remoteArr = Array.isArray(remoteDb?.[def.key]) ? remoteDb[def.key] : [];

    const localMap = new Map<string, any>();
    for (const item of localArr) {
      if (item && item.id) localMap.set(String(item.id), item);
    }

    const remoteMap = new Map<string, any>();
    for (const item of remoteArr) {
      if (item && item.id) remoteMap.set(String(item.id), item);
    }

    const localDelSet = new Set<string>(
      def.tombstoneKey && Array.isArray(localTombstones[def.tombstoneKey])
        ? localTombstones[def.tombstoneKey].map(String)
        : []
    );
    const remoteDelSet = new Set<string>(
      def.tombstoneKey && Array.isArray(remoteTombstones[def.tombstoneKey])
        ? remoteTombstones[def.tombstoneKey].map(String)
        : []
    );
    if (def.key === 'invoices') {
      (Array.isArray(localDb?.deletedInvoiceIds) ? localDb.deletedInvoiceIds : []).forEach((id: any) => localDelSet.add(String(id)));
      (Array.isArray(remoteDb?.deletedInvoiceIds) ? remoteDb.deletedInvoiceIds : []).forEach((id: any) => remoteDelSet.add(String(id)));
    }

    const allIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
    let onlyLocalCount = 0;
    let onlyRemoteCount = 0;
    let conflictCount = 0;
    let deletedInLocalCount = 0;
    let deletedInRemoteCount = 0;
    let identicalCount = 0;

    const previewConflicts: SyncDiffItemPreview[] = [];
    const previewOthers: SyncDiffItemPreview[] = [];

    for (const id of allIds) {
      const l = localMap.get(id);
      const r = remoteMap.get(id);

      if (l && !r) {
        if (remoteDelSet.has(id)) {
          deletedInRemoteCount++;
          if (previewOthers.length < maxPreview) {
            const t = formatItemTitle(def.key, l);
            previewOthers.push({
              id,
              collection: def.key,
              kind: 'deleted_in_remote',
              title: t.title,
              subtitle: t.subtitle,
              localSummary: formatItemSummary(def.key, l),
              remoteSummary: 'حذف‌شده در سرور مقابل',
            });
          }
        } else {
          onlyLocalCount++;
          if (previewOthers.length < maxPreview) {
            const t = formatItemTitle(def.key, l);
            previewOthers.push({
              id,
              collection: def.key,
              kind: 'only_local',
              title: t.title,
              subtitle: t.subtitle,
              localSummary: formatItemSummary(def.key, l),
              localUpdatedAt: getRecordTimestampDisplay(l),
            });
          }
        }
      } else if (!l && r) {
        if (localDelSet.has(id)) {
          deletedInLocalCount++;
          if (previewOthers.length < maxPreview) {
            const t = formatItemTitle(def.key, r);
            previewOthers.push({
              id,
              collection: def.key,
              kind: 'deleted_in_local',
              title: t.title,
              subtitle: t.subtitle,
              localSummary: 'حذف‌شده در این سرور',
              remoteSummary: formatItemSummary(def.key, r),
            });
          }
        } else {
          onlyRemoteCount++;
          if (previewOthers.length < maxPreview) {
            const t = formatItemTitle(def.key, r);
            previewOthers.push({
              id,
              collection: def.key,
              kind: 'only_remote',
              title: t.title,
              subtitle: t.subtitle,
              remoteSummary: formatItemSummary(def.key, r),
              remoteUpdatedAt: getRecordTimestampDisplay(r),
            });
          }
        }
      } else if (l && r) {
        const canonL = canonicalizeRecordForDiff(def.key, l);
        const canonR = canonicalizeRecordForDiff(def.key, r);
        if (stableRecordSignature(canonL) === stableRecordSignature(canonR)) {
          identicalCount++;
        } else {
          conflictCount++;
          const lMs = getRecordTimestampMs(l);
          const rMs = getRecordTimestampMs(r);
          const recommendedWinner: 'local' | 'remote' = rMs > lMs ? 'remote' : 'local';
          if (previewConflicts.length < maxPreview) {
            const t = formatItemTitle(def.key, l);
            previewConflicts.push({
              id,
              collection: def.key,
              kind: 'conflict',
              title: t.title,
              subtitle: t.subtitle,
              localSummary: formatItemSummary(def.key, l),
              remoteSummary: formatItemSummary(def.key, r),
              localUpdatedAt: getRecordTimestampDisplay(l),
              remoteUpdatedAt: getRecordTimestampDisplay(r),
              recommendedWinner,
              changedFields: getChangedFieldLabels(def.key, l, r),
            });
          }
        }
      }
    }

    totalOnlyLocal += onlyLocalCount;
    totalOnlyRemote += onlyRemoteCount;
    totalConflicts += conflictCount;
    totalDeletions += deletedInLocalCount + deletedInRemoteCount;

    const totalCollectionDiffs =
      conflictCount + onlyLocalCount + onlyRemoteCount + deletedInLocalCount + deletedInRemoteCount;
    const combinedItems = [...previewConflicts, ...previewOthers].slice(0, maxPreview);
    const truncatedCount = Math.max(0, totalCollectionDiffs - combinedItems.length);

    collections.push({
      key: def.key,
      title: def.title,
      localCount: localArr.length,
      remoteCount: remoteArr.length,
      onlyLocalCount,
      onlyRemoteCount,
      conflictCount,
      deletedInLocalCount,
      deletedInRemoteCount,
      identicalCount,
      truncatedCount,
      items: combinedItems,
    });
  }

  // Categories diff
  const localCats: string[] = Array.isArray(localDb?.categories) ? localDb.categories : [];
  const remoteCats: string[] = Array.isArray(remoteDb?.categories) ? remoteDb.categories : [];
  const localCatKeys = new Map(localCats.map((c) => [normalizeCatKey(c), c]));
  const remoteCatKeys = new Map(remoteCats.map((c) => [normalizeCatKey(c), c]));
  const localCatDel = new Set((Array.isArray(localTombstones.categories) ? localTombstones.categories : []).map(normalizeCatKey));
  const remoteCatDel = new Set((Array.isArray(remoteTombstones.categories) ? remoteTombstones.categories : []).map(normalizeCatKey));

  const catOnlyLocal: string[] = [];
  const catOnlyRemote: string[] = [];
  const catDeletedLocal: string[] = [];
  const catDeletedRemote: string[] = [];

  for (const [k, label] of localCatKeys.entries()) {
    if (!remoteCatKeys.has(k)) {
      if (remoteCatDel.has(k)) catDeletedRemote.push(label);
      else catOnlyLocal.push(label);
    }
  }
  for (const [k, label] of remoteCatKeys.entries()) {
    if (!localCatKeys.has(k)) {
      if (localCatDel.has(k)) catDeletedLocal.push(label);
      else catOnlyRemote.push(label);
    }
  }

  // Settings diff (separating business settings vs node-local proxy keys)
  const localSettings = localDb?.settings || {};
  const remoteSettings = remoteDb?.settings || {};
  const nodeLocalSet = new Set<string>(NODE_LOCAL_SETTING_KEYS);
  const changedSettingsKeys: string[] = [];
  const nodeLocalChangedKeys: string[] = [];
  const allSettingsKeys = new Set([...Object.keys(localSettings), ...Object.keys(remoteSettings)]);
  for (const k of allSettingsKeys) {
    if (k === 'updatedAt') continue;
    if (stableRecordSignature(localSettings[k]) !== stableRecordSignature(remoteSettings[k])) {
      if (nodeLocalSet.has(k)) {
        nodeLocalChangedKeys.push(k);
      } else {
        changedSettingsKeys.push(k);
      }
    }
  }
  const settingsChanged = changedSettingsKeys.length > 0;

  const hasDifferences =
    totalOnlyLocal > 0 ||
    totalOnlyRemote > 0 ||
    totalConflicts > 0 ||
    totalDeletions > 0 ||
    catOnlyLocal.length > 0 ||
    catOnlyRemote.length > 0 ||
    settingsChanged;

  return {
    comparedAt: new Date().toISOString(),
    sourceType: opts?.sourceType || 'peer',
    localMeta: {
      label: opts?.localLabel || 'سرور فعلی',
      revision: typeof localDb?.revision === 'number' ? localDb.revision : 1,
      updatedAt: String(localDb?.updatedAt || ''),
      checksum: String(localDb?.checksum || ''),
      businessChecksum: computeBusinessChecksum(localDb),
      counts: computeDbQuickCounts(localDb),
    },
    remoteMeta: {
      label: opts?.remoteLabel || 'سرور مقابل',
      revision: typeof remoteDb?.revision === 'number' ? remoteDb.revision : 1,
      updatedAt: String(remoteDb?.updatedAt || ''),
      checksum: String(remoteDb?.checksum || ''),
      businessChecksum: computeBusinessChecksum(remoteDb),
      counts: computeDbQuickCounts(remoteDb),
    },
    settingsChanged,
    settingsSummary:
      settingsChanged || nodeLocalChangedKeys.length > 0
        ? {
            localUpdatedAt: localSettings.updatedAt,
            remoteUpdatedAt: remoteSettings.updatedAt,
            changedKeys: changedSettingsKeys.slice(0, 20),
            nodeLocalChangedKeys,
          }
        : undefined,
    categoriesDiff: {
      onlyLocal: catOnlyLocal,
      onlyRemote: catOnlyRemote,
      deletedInLocal: catDeletedLocal,
      deletedInRemote: catDeletedRemote,
    },
    totals: {
      onlyLocal: totalOnlyLocal,
      onlyRemote: totalOnlyRemote,
      conflicts: totalConflicts,
      deletions: totalDeletions,
      hasDifferences,
    },
    collections,
  };
}

/**
 * 3-Way Divergence Check for Standby Auto-Sync:
 * Distinguishes normal Primary edits from true Standby local mutations (split-brain).
 * - If local business data matches remote business data -> alreadyInSync: true, diverged: false.
 * - If a sync baseline exists -> diverged is true ONLY if local Standby added/edited/deleted
 *   records relative to baseline that don't match remote. Normal Primary edits do NOT pause auto-sync!
 * - If no baseline exists (initial setup) -> diverged is false only if local is fresh/seed or subset of remote.
 */
export function detectStandbyDivergence(
  localDb: any,
  remoteDb: any,
  baseline?: NodeSyncBaseline | null
): {
  diverged: boolean;
  alreadyInSync: boolean;
  localChangesCount: number;
  reason?: string;
  report: ServerSyncDiffReport;
} {
  const localFp = buildBusinessFingerprint(localDb);
  const remoteFp = buildBusinessFingerprint(remoteDb);

  if (localFp.businessChecksum === remoteFp.businessChecksum) {
    const emptyReport = diffDatabases(localDb, remoteDb, { maxPreviewPerCollection: 10 });
    return {
      diverged: false,
      alreadyInSync: true,
      localChangesCount: 0,
      report: emptyReport,
    };
  }

  const report = diffDatabases(localDb, remoteDb, { maxPreviewPerCollection: 15 });

  if (baseline) {
    let localChangesCount = 0;

    // 1. Check additions or edits made on local since baseline (that differ from remote)
    for (const [key, localHash] of Object.entries(localFp.recordHashes)) {
      const baseHash = baseline.recordHashes[key];
      const remoteHash = remoteFp.recordHashes[key];
      if (!baseHash) {
        // Added locally since last sync
        if (localHash !== remoteHash) {
          localChangesCount++;
        }
      } else if (localHash !== baseHash) {
        // Modified locally since last sync
        if (localHash !== remoteHash) {
          localChangesCount++;
        }
      }
    }

    // 2. Check local deletions of baseline records that remote did NOT delete
    for (const [key, baseHash] of Object.entries(baseline.recordHashes)) {
      if (!(key in localFp.recordHashes)) {
        const remoteHash = remoteFp.recordHashes[key];
        if (remoteHash && remoteHash === baseHash) {
          localChangesCount++;
        }
      }
    }

    // 3. Check local categories or business settings edits since baseline
    if (
      localFp.categoriesChecksum !== baseline.categoriesChecksum &&
      localFp.categoriesChecksum !== remoteFp.categoriesChecksum
    ) {
      localChangesCount++;
    }
    if (
      localFp.settingsChecksum !== baseline.settingsChecksum &&
      localFp.settingsChecksum !== remoteFp.settingsChecksum
    ) {
      localChangesCount++;
    }

    return {
      diverged: localChangesCount > 0,
      alreadyInSync: false,
      localChangesCount,
      reason:
        localChangesCount > 0
          ? `${localChangesCount} تغییر مستقل روی این سرور پس از آخرین همگام‌سازی ثبت شده است.`
          : undefined,
      report,
    };
  }

  // No baseline yet (first auto-sync):
  // Safe if local has zero unique items & zero conflicts, OR if local is strictly untouched fresh seed DB.
  const onlyRemoteOrIdentical = report.totals.onlyLocal === 0 && report.totals.conflicts === 0;
  const freshSeed = isFreshUntouchedSeedDb(localDb);
  const diverged = !onlyRemoteOrIdentical && !freshSeed;
  const localChangesCount = diverged ? report.totals.onlyLocal + report.totals.conflicts : 0;

  return {
    diverged,
    alreadyInSync: false,
    localChangesCount,
    reason: diverged
      ? `این سرور دارای ${report.totals.onlyLocal} رکورد اختصاصی و ${report.totals.conflicts} رکورد متفاوت با سرور مقابل است.`
      : undefined,
    report,
  };
}

// ---------------------------------------------------------------------------
// Approval-Gated Merge & Apply Engine
// ---------------------------------------------------------------------------

function mergeSettingsWithLocalProxyProtection(
  defaultSettings: any,
  localSettings: any,
  remoteSettings: any,
  preserveNodeNetworkSettings: boolean,
  startFromLocal: boolean
): any {
  const merged = {
    ...defaultSettings,
    ...(startFromLocal ? localSettings || {} : {}),
    ...(remoteSettings || {}),
  };
  if (preserveNodeNetworkSettings && localSettings && typeof localSettings === 'object') {
    for (const key of NODE_LOCAL_SETTING_KEYS) {
      if (localSettings[key] !== undefined) {
        merged[key] = localSettings[key];
      }
    }
  }
  return merged;
}

export function applySyncMerge(
  localDb: any,
  remoteDb: any,
  options: SyncApplyOptions,
  helpers: {
    defaultSettings: any;
    reconcileExitSlips: (invoices: any[], products: any[], exitSlipLogs: any, delSet: Set<string>) => { invoices: any[]; exitSlipLogs: any };
    ensureUsersPasswordsHashed: (users: any[]) => { users: any[]; changed: boolean };
    mergeActivityLogs: (a: any[], b: any[]) => any[];
  }
): any {
  const strategy = options.strategy || 'smart_merge';
  const conflictPolicy = options.conflictPolicy || 'newer_wins';
  const overrides = options.resolutionOverrides || {};
  const respectTombstones = options.respectTombstones !== false;
  const preserveNodeNetworkSettings = options.preserveNodeNetworkSettings !== false;

  const selectedModuleSet =
    Array.isArray(options.modules) && options.modules.length > 0 ? new Set(options.modules) : null;

  const isCollectionSelected = (collectionKey: string): boolean => {
    if (!selectedModuleSet) return true;
    for (const [modKey, cols] of Object.entries(MODULE_TO_COLLECTIONS)) {
      if (selectedModuleSet.has(modKey) && cols.includes(collectionKey)) {
        return true;
      }
    }
    return false;
  };

  if (strategy === 'mirror_remote' && !selectedModuleSet) {
    // Full mirror from remote (preserving local activity logs + optional node-local proxy settings)
    const cloned = JSON.parse(JSON.stringify(remoteDb));
    const hashedUsers = Array.isArray(cloned.users)
      ? helpers.ensureUsersPasswordsHashed(cloned.users).users
      : localDb.users || [];
    const mergedLogs = helpers.mergeActivityLogs(localDb?.activityLogs || [], cloned.activityLogs || []);
    const delInvSet = new Set<string>([
      ...(Array.isArray(cloned.deletedInvoiceIds) ? cloned.deletedInvoiceIds : []),
      ...(Array.isArray(cloned.tombstones?.invoices) ? cloned.tombstones.invoices : []),
    ]);
    const reconciled = helpers.reconcileExitSlips(
      cloned.invoices || [],
      cloned.products || [],
      cloned.exitSlipLogs || {},
      delInvSet
    );
    return {
      ...localDb,
      ...cloned,
      users: hashedUsers,
      invoices: reconciled.invoices,
      exitSlipLogs: reconciled.exitSlipLogs,
      deletedInvoiceIds: Array.from(delInvSet),
      activityLogs: mergedLogs,
      settings: mergeSettingsWithLocalProxyProtection(
        helpers.defaultSettings,
        localDb?.settings,
        cloned.settings,
        preserveNodeNetworkSettings,
        false
      ),
      revision: Math.max(Number(localDb?.revision) || 1, Number(cloned?.revision) || 1) + 1,
      updatedAt: new Date().toISOString(),
    };
  }

  // Smart Merge (or selective module mirror/merge)
  const nextDb: any = {
    ...localDb,
    tombstones: {
      invoices: [...(localDb?.tombstones?.invoices || [])],
      products: [...(localDb?.tombstones?.products || [])],
      customers: [...(localDb?.tombstones?.customers || [])],
      purchaseInvoices: [...(localDb?.tombstones?.purchaseInvoices || [])],
      inboundReceipts: [...(localDb?.tombstones?.inboundReceipts || [])],
      directTransfers: [...(localDb?.tombstones?.directTransfers || [])],
      savedVehicles: [...(localDb?.tombstones?.savedVehicles || [])],
      customerTransactions: [...(localDb?.tombstones?.customerTransactions || [])],
      users: [...(localDb?.tombstones?.users || [])],
      categories: [...(localDb?.tombstones?.categories || [])],
    },
  };

  for (const def of COLLECTION_DEFINITIONS) {
    const colKey = def.key;
    const localArr = Array.isArray(localDb?.[colKey]) ? localDb[colKey] : [];
    if (!isCollectionSelected(colKey)) {
      nextDb[colKey] = localArr;
      continue;
    }

    const remoteArr = Array.isArray(remoteDb?.[colKey]) ? remoteDb[colKey] : [];
    if (strategy === 'mirror_remote') {
      nextDb[colKey] = JSON.parse(JSON.stringify(remoteArr));
      if (def.tombstoneKey && Array.isArray(remoteDb?.tombstones?.[def.tombstoneKey])) {
        nextDb.tombstones[def.tombstoneKey] = [...remoteDb.tombstones[def.tombstoneKey]];
      }
      if (colKey === 'invoices') {
        const invDel = new Set<string>([
          ...(Array.isArray(remoteDb?.tombstones?.invoices) ? remoteDb.tombstones.invoices.map(String) : []),
          ...(Array.isArray(remoteDb?.deletedInvoiceIds) ? remoteDb.deletedInvoiceIds.map(String) : []),
        ]);
        nextDb.tombstones.invoices = Array.from(invDel);
      }
      continue;
    }

    const localMap = new Map<string, any>();
    for (const item of localArr) if (item?.id) localMap.set(String(item.id), item);

    const remoteMap = new Map<string, any>();
    for (const item of remoteArr) if (item?.id) remoteMap.set(String(item.id), item);

    const localDel = new Set<string>(
      def.tombstoneKey && Array.isArray(localDb?.tombstones?.[def.tombstoneKey])
        ? localDb.tombstones[def.tombstoneKey].map(String)
        : []
    );
    const remoteDel = new Set<string>(
      def.tombstoneKey && Array.isArray(remoteDb?.tombstones?.[def.tombstoneKey])
        ? remoteDb.tombstones[def.tombstoneKey].map(String)
        : []
    );
    if (colKey === 'invoices') {
      (Array.isArray(localDb?.deletedInvoiceIds) ? localDb.deletedInvoiceIds : []).forEach((id: any) => localDel.add(String(id)));
      (Array.isArray(remoteDb?.deletedInvoiceIds) ? remoteDb.deletedInvoiceIds : []).forEach((id: any) => remoteDel.add(String(id)));
    }

    const mergedIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
    const mergedList: any[] = [];
    const activeIds = new Set<string>();

    for (const id of mergedIds) {
      const l = localMap.get(id);
      const r = remoteMap.get(id);
      const override = overrides[`${colKey}:${id}`] || overrides[id];

      if (l && !r) {
        if (respectTombstones && remoteDel.has(id) && override !== 'local') {
          continue; // Deleted in remote
        }
        mergedList.push(l);
        activeIds.add(id);
      } else if (!l && r) {
        if (respectTombstones && localDel.has(id) && override !== 'remote') {
          continue; // Deleted in local
        }
        mergedList.push(JSON.parse(JSON.stringify(r)));
        activeIds.add(id);
      } else if (l && r) {
        const canonL = canonicalizeRecordForDiff(colKey, l);
        const canonR = canonicalizeRecordForDiff(colKey, r);
        if (stableRecordSignature(canonL) === stableRecordSignature(canonR)) {
          mergedList.push(l);
          activeIds.add(id);
        } else {
          let winner: 'local' | 'remote';
          if (override === 'local' || override === 'remote') {
            winner = override;
          } else if (conflictPolicy === 'local_wins') {
            winner = 'local';
          } else if (conflictPolicy === 'remote_wins') {
            winner = 'remote';
          } else {
            const lMs = getRecordTimestampMs(l);
            const rMs = getRecordTimestampMs(r);
            winner = rMs > lMs ? 'remote' : 'local';
          }
          mergedList.push(winner === 'remote' ? JSON.parse(JSON.stringify(r)) : l);
          activeIds.add(id);
        }
      }
    }

    nextDb[colKey] = mergedList;

    if (def.tombstoneKey) {
      const combinedDel = new Set<string>([...localDel, ...remoteDel]);
      for (const actId of activeIds) combinedDel.delete(actId);
      nextDb.tombstones[def.tombstoneKey] = Array.from(combinedDel).slice(-2000);
    }
  }

  // Categories
  if (isCollectionSelected('products')) {
    const localCats: string[] = Array.isArray(localDb?.categories) ? localDb.categories : [];
    const remoteCats: string[] = Array.isArray(remoteDb?.categories) ? remoteDb.categories : [];
    if (strategy === 'mirror_remote') {
      nextDb.categories = [...remoteCats];
    } else {
      const catDelSet = respectTombstones
        ? new Set([
            ...(Array.isArray(localDb?.tombstones?.categories) ? localDb.tombstones.categories : []).map(normalizeCatKey),
            ...(Array.isArray(remoteDb?.tombstones?.categories) ? remoteDb.tombstones.categories : []).map(normalizeCatKey),
          ])
        : new Set<string>();
      const catMap = new Map<string, string>();
      for (const c of [...localCats, ...remoteCats]) {
        const k = normalizeCatKey(c);
        if (!k) continue;
        if (k !== 'عمومی' && catDelSet.has(k)) continue;
        if (!catMap.has(k)) catMap.set(k, k === 'عمومی' ? 'عمومی' : String(c).trim());
      }
      if (!catMap.has('عمومی')) catMap.set('عمومی', 'عمومی');
      nextDb.categories = Array.from(catMap.values());
    }
  }

  // Users password hashing guarantee + active admin lock-out safety
  if (Array.isArray(nextDb.users)) {
    nextDb.users = helpers.ensureUsersPasswordsHashed(nextDb.users).users;
    const activeAdmins = nextDb.users.filter((u: any) => u?.role === 'admin' && u?.isActive !== false);
    if (activeAdmins.length === 0 && Array.isArray(localDb?.users)) {
      const localAdmins = localDb.users.filter((u: any) => u?.role === 'admin' && u?.isActive !== false);
      nextDb.users = [...localAdmins, ...nextDb.users];
    }
  }

  // Settings
  const syncSettings = !selectedModuleSet || selectedModuleSet.has('settings');
  if (syncSettings && remoteDb?.settings && typeof remoteDb.settings === 'object') {
    if (strategy === 'mirror_remote') {
      nextDb.settings = mergeSettingsWithLocalProxyProtection(
        helpers.defaultSettings,
        localDb?.settings,
        remoteDb.settings,
        preserveNodeNetworkSettings,
        false
      );
    } else {
      const overrideSettings = overrides['settings:global'];
      const lMs = parseTimestampMs(localDb?.settings?.updatedAt);
      const rMs = parseTimestampMs(remoteDb?.settings?.updatedAt);
      const useRemoteSettings =
        overrideSettings === 'remote' ||
        (overrideSettings !== 'local' &&
          (conflictPolicy === 'remote_wins' || (conflictPolicy === 'newer_wins' && rMs > lMs)));
      if (useRemoteSettings) {
        nextDb.settings = {
          ...mergeSettingsWithLocalProxyProtection(
            helpers.defaultSettings,
            localDb?.settings,
            remoteDb.settings,
            preserveNodeNetworkSettings,
            true
          ),
          updatedAt: new Date().toISOString(),
        };
      }
    }
  }

  // Reconcile exitSlipLogs and deletedInvoiceIds
  const rawExitLogs = {
    ...(localDb?.exitSlipLogs || {}),
    ...(isCollectionSelected('invoices') ? remoteDb?.exitSlipLogs || {} : {}),
  };
  const invDelSet = new Set<string>(nextDb.tombstones?.invoices || []);
  const reconciledExit = helpers.reconcileExitSlips(
    nextDb.invoices || [],
    nextDb.products || [],
    rawExitLogs,
    invDelSet
  );
  nextDb.invoices = reconciledExit.invoices;
  nextDb.exitSlipLogs = reconciledExit.exitSlipLogs;
  nextDb.deletedInvoiceIds = Array.from(invDelSet);

  // Union merge activity logs
  nextDb.activityLogs = helpers.mergeActivityLogs(localDb?.activityLogs || [], remoteDb?.activityLogs || []);

  nextDb.revision = Math.max(Number(localDb?.revision) || 1, Number(remoteDb?.revision) || 1) + 1;
  nextDb.updatedAt = new Date().toISOString();
  return nextDb;
}
