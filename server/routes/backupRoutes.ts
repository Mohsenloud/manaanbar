import express from 'express';
import fs from 'fs';
import path from 'path';
import {
  ALLOWED_ORIGINS,
  BACKUPS_DIR,
  hasDangerousObjectKeysServer,
} from '../config';
import { getPostgresStatus, saveStateToPostgres } from '../db';
import {
  RestoreMergeMeta,
  computeBackupStats,
  computeChecksum,
  createBackup,
  enqueueDbWrite,
  getBackupsList,
  getLatestConvergedDatabase,
  prepareRestoredDatabaseStateWithMeta,
  recordServerActivityLog,
  resolveSafeBackupPath,
  validateDatabaseSchema,
  writeDatabaseAsync,
} from '../persistence';
import { appendLogToDbObject } from '../audit';
import {
  AuthenticatedRequest,
  computeSessionFingerprint,
  ensureUsersPasswordsHashed,
  sanitizeDbForClient,
} from '../security';
import { setNoCacheHeaders } from '../utils/netAndDates';

export function registerBackupRoutes(
  app: express.Express,
  deps: { requireAdmin: express.RequestHandler }
): void {
  const { requireAdmin } = deps;

  // 4. Security & Backup Engine Status check
  app.get('/api/security/status', requireAdmin, (_req, res) => {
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
  app.get('/api/backups', requireAdmin, (_req, res) => {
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
        parsed?.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : parsed;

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
          actionTitle:
            selectedModules && selectedModules.length > 0
              ? 'بازیابی انتخابی از نسخه پشتیبان'
              : 'بازیابی کامل پایگاه‌داده از پشتیبان',
          details: `بازیابی از فایل «${safeFilename}»${
            selectedModules && selectedModules.length > 0 ? ` (بخش‌ها: ${selectedModules.join('، ')})` : ' (کامل)'
          }`,
          severity: 'critical',
          entityType: 'backup',
          entityId: safeFilename,
        });

        const ok = await writeDatabaseAsync(finalState, false);
        if (!ok) {
          throw new Error('خطا در اعمال اطلاعات نسخه پشتیبان بر روی پایگاه‌داده.');
        }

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

  // 10. Backups API: Upload & Import external backup file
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
        parsed?.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data) ? parsed.data : parsed;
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

  // 11. Download live converged backup JSON
  app.get('/api/backup', requireAdmin, async (_req, res) => {
    try {
      setNoCacheHeaders(_req ? res : res);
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
}
