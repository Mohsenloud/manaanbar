import express from 'express';
import http from 'http';
import path from 'path';
import dns from 'dns';
import helmet from 'helmet';
import {
  PORT,
  ALLOWED_ORIGINS,
  DATA_DIR,
  DB_FILE,
  BACKUPS_DIR,
  ensureDataDirectories,
  INITIAL_ADMIN_PASSWORD,
  hasConfiguredAdminPassword,
  sanitizeHostHeaderServer,
  validateBootstrapEnvPasswords,
} from './server/config';
import {
  testAndInitPostgres,
  saveStateToPostgres,
  getPostgresStatus,
  testPostgresConnectionDetails,
} from './server/db';
import { loadNodeSyncConfig } from './server/syncEngine';
import { apiGeneralLimiter, ensureUsersPasswordsHashed, hashSecret } from './server/security';
import {
  createBackup,
  getBackupsList,
  enqueueDbWrite,
  waitForPendingDbWrites,
  getLatestConvergedDatabase,
  writeDatabaseAsync,
} from './server/persistence';
import {
  callTelegramApi,
  scheduleServerChequeReminderCheck,
  startTelegramReminderSchedulers,
} from './server/services/telegramService';
import {
  registerHealthRoute,
  registerDatabaseDiagnosticRoutes,
  registerDatabaseMaintenanceRoutes,
} from './server/routes/systemRoutes';
import {
  authGuardMiddleware,
  readOnlyAccountantGuard,
  requireAdmin,
  requireAdminOrInventory,
  registerPublicAuthRoutes,
  registerAuthenticatedAuthRoutes,
} from './server/routes/authRoutes';
import { registerDbSyncRoutes } from './server/routes/dbSyncRoutes';
import { registerBackupRoutes } from './server/routes/backupRoutes';
import {
  executeScheduledOrManualSyncCycle,
  registerPeerSyncRoutes,
} from './server/routes/peerSyncRoutes';
import { registerTelegramRoutes } from './server/routes/telegramRoutes';
import { registerAiRoutes } from './server/routes/aiRoutes';
import { registerTelegramWebhookRoutes } from './server/routes/telegramWebhookRoutes';
import { registerPublicInvoiceRoutes } from './server/routes/publicInvoiceRoutes';

export { sanitizeTelegramBotToken } from './server/utils/netAndDates';

// Enforce IPv4-first DNS resolution to prevent undici / fetch hanging on Telegram IPv6 addresses
try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // ignore
}

ensureDataDirectories();

const app = express();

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

// General API rate limiter (protects against DoS / scraping)
app.use('/api/', apiGeneralLimiter);

// Pre-auth public/system routes
registerHealthRoute(app, { dbFile: DB_FILE, backupsDir: BACKUPS_DIR, getPostgresStatus });
const { stopAuthCleanupTimer } = registerPublicAuthRoutes(app, { callTelegramApi });

// Centralized Authentication & Read-Only Enforcement Guards
app.use('/api', authGuardMiddleware);
app.use('/api', readOnlyAccountantGuard);

// Authenticated & domain routes
registerAuthenticatedAuthRoutes(app);
registerDatabaseDiagnosticRoutes(app, {
  dbFile: DB_FILE,
  testPostgresConnectionDetails,
  getBackupsList,
  requireAdmin,
});
registerDatabaseMaintenanceRoutes(app, {
  testPostgresConnectionDetails,
  requireAdmin,
});
registerDbSyncRoutes(app, {
  requireAdmin,
  scheduleServerChequeReminderCheck,
});
registerBackupRoutes(app, { requireAdmin });
registerPeerSyncRoutes(app, { requireAdmin });
registerTelegramRoutes(app, { requireAdmin });
registerAiRoutes(app, { requireAdmin, requireAdminOrInventory });
registerTelegramWebhookRoutes(app, { requireAdmin });
registerPublicInvoiceRoutes(app);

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
        let envBootstrapValid = true;
        try {
          validateBootstrapEnvPasswords();
        } catch (err: any) {
          envBootstrapValid = false;
          console.error(`[Security] ${err?.message || err}`);
          if (process.env.NODE_ENV === 'production') {
            process.exit(1);
          }
        }
        await enqueueDbWrite(async () => {
          const { data: current } = await getLatestConvergedDatabase(true);
          let dbChanged = false;
          const migrated = ensureUsersPasswordsHashed(current.users || []);
          if (migrated.changed) {
            current.users = migrated.users;
            dbChanged = true;
            console.log('[Security] Migrated legacy plaintext user passwords to scrypt hashes.');
          }

          if (envBootstrapValid && INITIAL_ADMIN_PASSWORD && !hasConfiguredAdminPassword(current.users || [])) {
            const adminIdx = (current.users || []).findIndex((u: any) => u?.role === 'admin' && u?.isActive !== false);
            if (adminIdx >= 0) {
              const hashedInitial = hashSecret(INITIAL_ADMIN_PASSWORD);
              current.users[adminIdx] = {
                ...current.users[adminIdx],
                password: hashedInitial,
                pin: hashedInitial,
                mustChangePassword: true,
              };
              dbChanged = true;
              console.log('[Security] Applied INITIAL_ADMIN_PASSWORD to initial admin account (password change required on first login).');
            }
          }

          if (dbChanged) {
            await writeDatabaseAsync(current, false, false);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(current).catch(() => {});
            }
          }

          if (!hasConfiguredAdminPassword(current.users || []) && !(envBootstrapValid && INITIAL_ADMIN_PASSWORD)) {
            console.log('[Security] No admin password configured yet. Open the app to complete one-time first-run admin setup.');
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

    const stopTelegramSchedulers = startTelegramReminderSchedulers();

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

      stopAuthCleanupTimer();
      stopTelegramSchedulers();
      clearInterval(autoBackupInterval);
      clearInterval(serverSyncInterval);

      const forceExitTimer = setTimeout(() => process.exit(0), 3000);
      forceExitTimer.unref();

      server.close(() => {
        waitForPendingDbWrites()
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
