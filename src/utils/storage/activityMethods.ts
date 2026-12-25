import { ActivityActionCategory, ActivityLog, ActivityLogSeverity, UserRole } from '../../types';
import { apiFetch, hasAuthToken, waitForSessionReady } from '../authClient';
import { getCurrentJalaliDate, getCurrentJalaliTime } from '../jalali';
import { detectClientDeviceInfo, inferClientLogSeverity, mergeActivityLogsClient } from './activityHelpers';
import { ROLE_LABELS, STORAGE_KEYS } from './constants';
import { isReadOnlyRole, LOCAL_ACTIVITY_LOGS_LIMIT, safeLocalStorageGet, safeLocalStorageSet } from './localCache';
import { initialActivityLogs } from './seedData';

export const activityMethods = {
  // ACTIVITY LOGS (ثبت وقایع و ردگیری فعالیت کاربران)
  getActivityLogs(this: any): ActivityLog[] {
    if (this._fullActivityLogsCache !== null) {
      return this._fullActivityLogsCache;
    }
    const data = safeLocalStorageGet(STORAGE_KEYS.ACTIVITY_LOGS);
    if (!data) {
      safeLocalStorageSet(STORAGE_KEYS.ACTIVITY_LOGS, JSON.stringify(initialActivityLogs));
      return [];
    }
    try {
      const parsed = JSON.parse(data);
      return mergeActivityLogsClient([], Array.isArray(parsed) ? parsed : []);
    } catch {
      return [];
    }
  },

  saveActivityLogs(this: any, logs: ActivityLog[]) {
    const normalized = mergeActivityLogsClient([], Array.isArray(logs) ? logs : []);
    this._fullActivityLogsCache = normalized;
    safeLocalStorageSet(
      STORAGE_KEYS.ACTIVITY_LOGS,
      JSON.stringify(normalized.slice(0, LOCAL_ACTIVITY_LOGS_LIMIT))
    );
  },

  async fetchActivityLogsFromServer(this: any): Promise<{ success: boolean; logs: ActivityLog[]; message?: string }> {
    if (!hasAuthToken()) {
      const ready = await waitForSessionReady();
      if (!ready) {
        return { success: false, logs: this.getActivityLogs(), message: 'نشست کاربری فعال نیست.' };
      }
    }
    try {
      const res = await apiFetch(`/api/activity-logs?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && Array.isArray(json.logs)) {
        const cleaned = mergeActivityLogsClient([], json.logs);
        this._fullActivityLogsCache = cleaned;
        safeLocalStorageSet(
          STORAGE_KEYS.ACTIVITY_LOGS,
          JSON.stringify(cleaned.slice(0, LOCAL_ACTIVITY_LOGS_LIMIT))
        );
        this.notifyChange();
        return { success: true, logs: cleaned };
      }
      return {
        success: false,
        logs: this.getActivityLogs(),
        message: json?.message || 'خطا در دریافت لاگ‌های فعالیت از سرور.',
      };
    } catch {
      return {
        success: false,
        logs: this.getActivityLogs(),
        message: 'ارتباط با سرور برای بروزرسانی لاگ‌ها برقرار نشد.',
      };
    }
  },

  logActivity(this: any, params: {
    userId?: string;
    userName?: string;
    userRole?: string;
    userRoleTitle?: string;
    category: ActivityActionCategory;
    actionType: string;
    actionTitle: string;
    details: string;
    severity?: ActivityLogSeverity;
    entityType?: string;
    entityId?: string;
    entityLabel?: string;
    metadata?: Record<string, string | number | boolean | null>;
    deviceInfo?: string;
  }): ActivityLog {
    const now = new Date();
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const dateOnly = getCurrentJalaliDate();
    const timeWithSec = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const createdAtMs = now.getTime();

    try {
      const activeUser = this.getActiveUser();
      const userId = params.userId || activeUser?.id || 'sys';
      const userName = params.userName || activeUser?.fullName || 'کاربر سیستم';
      const userRole = params.userRole || activeUser?.role || 'admin';
      const userRoleTitle = params.userRoleTitle || activeUser?.roleTitle || ROLE_LABELS[activeUser?.role as UserRole] || 'کاربر';

      const newLog: ActivityLog = {
        id: `log-${createdAtMs}-${Math.random().toString(36).slice(2, 7)}`,
        userId,
        userName,
        userRole,
        userRoleTitle,
        category: params.category,
        actionType: params.actionType,
        actionTitle: params.actionTitle,
        details: params.details,
        timestamp: `${dateOnly} - ${timeWithSec || getCurrentJalaliTime()}`,
        dateOnly,
        createdAtMs,
        severity: params.severity || inferClientLogSeverity(params.actionType, params.category),
        source: 'client',
        deviceInfo: params.deviceInfo || detectClientDeviceInfo(),
        ...(params.entityType ? { entityType: params.entityType } : {}),
        ...(params.entityId ? { entityId: params.entityId } : {}),
        ...(params.entityLabel ? { entityLabel: params.entityLabel } : {}),
        ...(params.metadata ? { metadata: params.metadata } : {}),
      };

      // Strictly respect read-only accountant role
      if (isReadOnlyRole(activeUser?.role)) {
        return newLog;
      }

      const currentLogs = this.getActivityLogs();
      const updatedLogs = mergeActivityLogsClient(currentLogs, [newLog], 2000);
      this._fullActivityLogsCache = updatedLogs;
      safeLocalStorageSet(
        STORAGE_KEYS.ACTIVITY_LOGS,
        JSON.stringify(updatedLogs.slice(0, LOCAL_ACTIVITY_LOGS_LIMIT))
      );
      this.notifyChange();

      // Send ONLY the new log atomically via POST /api/activity-logs instead of pushing the entire DB array
      void (async () => {
        if (!hasAuthToken()) {
          const ready = await waitForSessionReady();
          if (!ready) return;
        }
        const res = await apiFetch('/api/activity-logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' },
          body: JSON.stringify(newLog),
        });
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        if (json?.success && json.log?.id) {
          const latestLocal = this.getActivityLogs();
          const merged = mergeActivityLogsClient(latestLocal, [json.log], 2000);
          this._fullActivityLogsCache = merged;
          safeLocalStorageSet(
            STORAGE_KEYS.ACTIVITY_LOGS,
            JSON.stringify(merged.slice(0, LOCAL_ACTIVITY_LOGS_LIMIT))
          );
          this.notifyChange();
        }
      })().catch(() => {
        // Retain local copy if temporarily offline
      });

      return newLog;
    } catch (err) {
      console.error('Failed to record activity log:', err);
      return {
        id: `log-${createdAtMs}`,
        userId: 'err',
        userName: 'سیستم',
        userRole: 'admin',
        category: params.category,
        actionType: params.actionType,
        actionTitle: params.actionTitle,
        details: params.details,
        timestamp: `${dateOnly} - ${timeWithSec}`,
        dateOnly,
        createdAtMs,
        severity: params.severity || 'warning',
        source: 'client',
      };
    }
  },

  async clearActivityLogs(this: any): Promise<{ success: boolean; logs: ActivityLog[]; message?: string }> {
    if (!hasAuthToken()) {
      const ready = await waitForSessionReady();
      if (!ready) {
        return { success: false, logs: this.getActivityLogs(), message: 'نشست کاربری معتبر نیست.' };
      }
    }
    try {
      const res = await apiFetch('/api/activity-logs', {
        method: 'DELETE',
        headers: { 'Cache-Control': 'no-cache' },
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        const nextLogs = mergeActivityLogsClient([], Array.isArray(json.logs) ? json.logs : []);
        this._fullActivityLogsCache = nextLogs;
        safeLocalStorageSet(
          STORAGE_KEYS.ACTIVITY_LOGS,
          JSON.stringify(nextLogs.slice(0, LOCAL_ACTIVITY_LOGS_LIMIT))
        );
        this.notifyChange();
        return {
          success: true,
          logs: nextLogs,
          message: json.message || 'آرشیو لاگ‌های فعالیت با موفقیت پاکسازی شد.',
        };
      }
      return {
        success: false,
        logs: this.getActivityLogs(),
        message: json?.message || 'شما مجوز پاکسازی لاگ‌های فعالیت را ندارید.',
      };
    } catch {
      return {
        success: false,
        logs: this.getActivityLogs(),
        message: 'ارتباط با سرور برای پاکسازی لاگ‌ها برقرار نشد.',
      };
    }
  },

};
