import express from 'express';
import fs from 'fs';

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
