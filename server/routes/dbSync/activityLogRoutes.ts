import crypto from 'crypto';
import express from 'express';
import { getPostgresStatus, saveStateToPostgres } from '../../db';
import {
  enqueueDbWrite,
  getLatestConvergedDatabase,
  writeDatabaseAsync,
} from '../../persistence';
import {
  appendLogToDbObject,
  inferActivitySeverityServer,
  mergeActivityLogs,
  normalizeLogMetadata,
} from '../../audit';
import {
  AuthenticatedRequest,
  activityLogWriteLimiter,
  isAdminUser,
  isReadOnlyRoleUser,
} from '../../security';
import {
  getRequestClientIp,
  getTehranJalaliDateTime,
  parseUserAgentSummary,
  setNoCacheHeaders,
  toPersianDigitsServer,
} from '../../utils/netAndDates';

export function registerActivityLogRoutes(
  app: express.Express,
  requireAdmin: express.RequestHandler
): void {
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
          ...(typeof body.entityType === 'string' && body.entityType.trim()
            ? { entityType: body.entityType.trim().slice(0, 40) }
            : {}),
          ...(typeof body.entityId === 'string' && body.entityId.trim()
            ? { entityId: body.entityId.trim().slice(0, 80) }
            : {}),
          ...(typeof body.entityLabel === 'string' && body.entityLabel.trim()
            ? { entityLabel: body.entityLabel.trim().slice(0, 120) }
            : {}),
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

}
