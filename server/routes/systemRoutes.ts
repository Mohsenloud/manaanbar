import express from 'express';
import fs from 'fs';
import {
  createPostgresDbBackupRecord,
  executeRawSql,
  exportLiveDatabaseDump,
  getLastPostgresSaveError,
  getPostgresStatus,
  loadStateFromPostgres,
  saveStateToPostgres,
} from '../db';
import {
  enqueueDbWrite,
  getLatestConvergedDatabase,
  readDatabase,
  recordServerActivityLog,
  writeDatabaseAsync,
} from '../persistence';
import { AuthenticatedRequest } from '../security';
import { setNoCacheHeaders } from '../utils/netAndDates';

export interface SystemRouteDeps {
  dbFile: string;
  backupsDir: string;
  getPostgresStatus: () => any;
  testPostgresConnectionDetails: () => Promise<any>;
  getBackupsList: () => any[];
  requireAdmin: express.RequestHandler;
}

export function registerHealthRoute(
  app: express.Express,
  deps: Pick<SystemRouteDeps, 'dbFile' | 'backupsDir' | 'getPostgresStatus'>
): void {
  // Unified fast async healthcheck & status endpoint for Docker, Nginx & monitoring
  app.get('/api/health', async (_req, res) => {
    let dbStats = { exists: false, sizeBytes: 0 };
    try {
      const stat = await fs.promises.stat(deps.dbFile);
      dbStats = { exists: true, sizeBytes: stat.size };
    } catch {
      dbStats = { exists: false, sizeBytes: 0 };
    }

    let backupsTotal = 0;
    try {
      const files = await fs.promises.readdir(deps.backupsDir);
      backupsTotal = files.filter((f) => f.endsWith('.json')).length;
    } catch {
      backupsTotal = 0;
    }

    res.status(200).json({
      ok: true,
      status: 'ok',
      mode: process.env.NODE_ENV || 'development',
      timestamp: Date.now(),
      serverTime: new Date().toISOString(),
      database: dbStats,
      postgres: deps.getPostgresStatus(),
      backups: {
        total: backupsTotal,
        autoBackupIntervalHours: 4,
      },
    });
  });
}

export function registerDatabaseDiagnosticRoutes(
  app: express.Express,
  deps: Pick<
    SystemRouteDeps,
    'dbFile' | 'testPostgresConnectionDetails' | 'getBackupsList' | 'requireAdmin'
  >
): void {
  // Detailed Database Diagnostic & Status (async file stat)
  app.get('/api/database/status', deps.requireAdmin, async (_req, res) => {
    try {
      const diag = await deps.testPostgresConnectionDetails();
      let localFileStats = { exists: false, sizeBytes: 0, path: deps.dbFile };
      try {
        const s = await fs.promises.stat(deps.dbFile);
        localFileStats = { exists: true, sizeBytes: s.size, path: deps.dbFile };
      } catch {
        localFileStats = { exists: false, sizeBytes: 0, path: deps.dbFile };
      }

      const backups = deps.getBackupsList();

      res.json({
        success: true,
        postgres: diag,
        localFile: localFileStats,
        backupsCount: backups.length,
        serverTime: new Date().toISOString(),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  // Test PostgreSQL Connection manually on demand
  app.post('/api/database/test', deps.requireAdmin, async (_req, res) => {
    try {
      const result = await deps.testPostgresConnectionDetails();
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });
}

export function registerDatabaseMaintenanceRoutes(
  app: express.Express,
  deps: Pick<SystemRouteDeps, 'testPostgresConnectionDetails' | 'requireAdmin'>
): void {
  // 1.3 Force Synchronization from Local to PostgreSQL or vice versa
  app.post('/api/database/force-sync', deps.requireAdmin, async (_req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const dataToSync = dbData || (await loadStateFromPostgres()) || readDatabase();
      const pgStatus = getPostgresStatus();

      if (!pgStatus.connected) {
        const test = await deps.testPostgresConnectionDetails();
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
      }
      const errDetail = getLastPostgresSaveError();
      return res.status(500).json({
        success: false,
        message: errDetail
          ? `خطا در ثبت اطلاعات در دیتابیس PostgreSQL: ${errDetail}`
          : 'خطا در ثبت اطلاعات در دیتابیس PostgreSQL. لطفاً از اتصال کانتینر اطمینان حاصل فرمایید.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  // 1.4 Secure Non-Blocking Database Dump Endpoint (100% Read-Only, Isolated ACID Snapshot, Zero Table Wipe)
  const handleSecureDatabaseDump = async (_req: express.Request, res: express.Response) => {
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

  app.get('/api/database/dump-sql', deps.requireAdmin, handleSecureDatabaseDump);
  app.all('/api/database/export-sql', deps.requireAdmin, handleSecureDatabaseDump);

  // 1.5 Import SQL Script or Raw Data directly into PostgreSQL mana_db
  app.post(
    '/api/database/import-sql',
    deps.requireAdmin,
    express.text({ type: ['application/sql', 'text/plain'], limit: '50mb' }),
    async (req, res) => {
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
    }
  );

  // 1.6 Create direct snapshot record in PostgreSQL db_backups table
  app.post('/api/database/snapshot', deps.requireAdmin, async (req, res) => {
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
}
