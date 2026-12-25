import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express from 'express';
import {
  BACKUPS_DIR,
  DATA_DIR,
  DB_FILE,
  DEFAULT_INITIAL_DATA,
} from './config';
import {
  createPostgresDbBackupRecord,
  getPostgresStatus,
  loadStateFromPostgres,
  saveStateToPostgres,
} from './db';
import {
  hashSecret,
  isHashedSecret,
  normalizeUserPermissionsServer,
} from './security';
import {
  appendLogToDbObject,
  buildServerLogEntry,
} from './audit';

// -------------------------------------------------------------
// DATABASE HARDENING & AUTOMATED BACKUP ENGINE
// -------------------------------------------------------------

export function computeChecksum(obj: any): string {
  try {
    const jsonStr = typeof obj === 'string' ? obj : JSON.stringify(obj);
    return crypto.createHash('sha256').update(jsonStr).digest('hex');
  } catch {
    return '';
  }
}

export function validateDatabaseSchema(data: any): { valid: boolean; error?: string } {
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

export interface BackupRecord {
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

export function computeBackupStats(d: any) {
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

export interface RestoreMergeMeta {
  state: any;
  credentialsPreservedCount: number;
  preservedAdminFallback: boolean;
  secretsPreservedKeys: string[];
  usersWithoutPasswordCount: number;
}

export function reconcileRestoredUsers(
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

export function reconcileRestoredSettings(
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

export function prepareRestoredDatabaseStateWithMeta(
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

export function prepareRestoredDatabaseState(currentDb: any, targetData: any, selectedModules?: string[]): any {
  return prepareRestoredDatabaseStateWithMeta(currentDb, targetData, selectedModules).state;
}

export function resolveSafeBackupPath(rawFilename: unknown): { safeFilename: string; filePath: string } | null {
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

export function pruneOldBackups(maxKeep = 30) {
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

export function createBackup(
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

export function getBackupsList(): BackupRecord[] {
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

export function restoreFromLatestBackup(): any | null {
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

export function readDatabaseRaw(): any {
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

export function readDatabase() {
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

export function writeDatabase(data: any, allowAutoSnapshot = true, autoIncrementRev = false): boolean {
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

export async function writeDatabaseAsync(data: any, allowAutoSnapshot = true, autoIncrementRev = false): Promise<boolean> {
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

export function mergeCollectionById(currentArr: any[], incomingArr: any[], delSet: Set<string>): any[] {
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

// Sequential promise chain to serialize all database writes and eliminate race conditions
let dbWriteQueue: Promise<any> = Promise.resolve();
let activeWriteQueueCount = 0;

export function enqueueDbWrite<T>(task: () => Promise<T>): Promise<T> {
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

export function waitForPendingDbWrites(): Promise<void> {
  return dbWriteQueue.catch(() => {});
}

export async function getLatestConvergedDatabase(forceFresh = false): Promise<{ data: any; source: 'postgresql' | 'local-file' }> {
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

    if (!pgHasEntities && pgRev <= 1 && localHasEntities) {
      resolved = { data: localData, source: 'local-file' };
    } else if (!localHasEntities && localRev <= 1 && pgHasEntities) {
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

export async function getRequestConvergedDatabase(req: express.Request): Promise<{ data: any; source: 'postgresql' | 'local-file' }> {
  const cached = (req as any)._convergedDb;
  if (cached && cached.data) return cached;
  const fresh = await getLatestConvergedDatabase();
  (req as any)._convergedDb = fresh;
  return fresh;
}

export async function recordServerActivityLog(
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
