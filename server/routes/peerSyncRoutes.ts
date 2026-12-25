import crypto from 'crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import {
  DATA_DIR,
  DEFAULT_INITIAL_DATA,
  hasDangerousObjectKeysServer,
} from '../config';
import { getPostgresStatus, saveStateToPostgres } from '../db';
import {
  computeChecksum,
  createBackup,
  enqueueDbWrite,
  getLatestConvergedDatabase,
  recordServerActivityLog,
  validateDatabaseSchema,
  writeDatabaseAsync,
} from '../persistence';
import { appendLogToDbObject, mergeActivityLogs } from '../audit';
import {
  AuthenticatedRequest,
  ensureUsersPasswordsHashed,
  sanitizeDbForClient,
} from '../security';
import {
  applySyncMerge,
  computeBusinessChecksum,
  computeDbQuickCounts,
  detectStandbyDivergence,
  diffDatabases,
  getEffectiveSyncSecret,
  getEnvSyncSecretStatus,
  isNodeSyncStorageWritable,
  loadNodeSyncBaseline,
  loadNodeSyncConfig,
  saveNodeSyncBaseline,
  saveNodeSyncConfig,
  saveNodeSyncConfigWithError,
  validateSafePeerUrl,
  verifySyncSecretHeader,
  type ConflictResolutionPolicy,
  type StoredNodeSyncConfig,
  type SyncStrategy,
} from '../syncEngine';
import { reconcileServerExitSlips, setNoCacheHeaders } from '../utils/netAndDates';

// -------------------------------------------------------------
// SERVER-TO-SERVER COMPARISON, APPROVAL-GATED MERGE & STANDBY SYNC
// -------------------------------------------------------------

export const peerSyncLimiter = rateLimit({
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

export const requirePeerSyncAuth: express.RequestHandler = (req, res, next) => {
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

export function sanitizeNodeConfigForClient(cfg: StoredNodeSyncConfig) {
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

let isAutoSyncCycleRunning = false;

export async function executeScheduledOrManualSyncCycle(forceAttempt = false): Promise<{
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

export function registerPeerSyncRoutes(
  app: express.Express,
  deps: { requireAdmin: express.RequestHandler }
): void {
  const { requireAdmin } = deps;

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
}
