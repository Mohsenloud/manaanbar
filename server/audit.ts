import crypto from 'crypto';
import express from 'express';
import { normalizePersianDigitsServer } from './config';
import {
  jalaliToGregorianServer,
  getTehranJalaliDateTime,
  getRequestClientIp,
  parseUserAgentSummary,
} from './utils/netAndDates';

export const MAX_ACTIVITY_LOGS = 2000;

export function inferActivitySeverityServer(actionType?: string, category?: string): 'info' | 'warning' | 'critical' {
  const act = String(actionType || '').toLowerCase();
  const cat = String(category || '').toLowerCase();
  if (
    act.includes('delete') ||
    act.includes('restore') ||
    act.includes('clear_logs') ||
    act.includes('import_sql') ||
    act.includes('lockout') ||
    act.includes('recovery_reset') ||
    act.includes('return')
  ) {
    return 'critical';
  }
  if (
    act.includes('failed_login') ||
    act.includes('edit') ||
    act.includes('update') ||
    act.includes('adjust') ||
    act.includes('recovery_request') ||
    act.includes('share_link') ||
    act.includes('prune') ||
    cat === 'settings' ||
    cat === 'users'
  ) {
    return 'warning';
  }
  return 'info';
}

export function isLegacyDemoSeedLog(log: any): boolean {
  if (!log || typeof log !== 'object') return false;
  const id = String(log.id || '');
  if (!['log-1', 'log-2', 'log-3', 'log-4'].includes(id)) return false;
  const details = String(log.details || '');
  return (
    details.includes('شماره INV-1001 برای مشتری شرکت فناوران') ||
    details.includes('REC-1001 مربوط به فاکتور خرید PUR-1001') ||
    details.includes('احراز هویت مدیر ارشد') ||
    details.includes('کسر خودکار موجودی انبار هنگام صدور فاکتور')
  );
}

export function normalizeLogMetadata(rawMeta: any): Record<string, string | number | boolean | null> | undefined {
  if (!rawMeta || typeof rawMeta !== 'object' || Array.isArray(rawMeta)) return undefined;
  const cleaned: Record<string, string | number | boolean | null> = {};
  let count = 0;
  for (const [k, v] of Object.entries(rawMeta)) {
    if (count >= 16) break;
    const key = String(k || '').trim().slice(0, 60);
    if (!key) continue;
    if (v === null) {
      cleaned[key] = null;
      count++;
    } else if (typeof v === 'string') {
      cleaned[key] = v.slice(0, 300);
      count++;
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      cleaned[key] = v;
      count++;
    }
  }
  return count > 0 ? cleaned : undefined;
}

export function computeLogSortMs(log: any): number {
  if (typeof log?.createdAtMs === 'number' && Number.isFinite(log.createdAtMs) && log.createdAtMs > 0) {
    return log.createdAtMs;
  }
  const idMatch = String(log?.id || '').match(/^log-(\d{12,15})(?:-|$)/);
  if (idMatch) {
    return Number(idMatch[1]);
  }
  const ts = normalizePersianDigitsServer(String(log?.timestamp || log?.dateOnly || ''));
  const match = ts.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\D+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (match) {
    const [gy, gm, gd] = jalaliToGregorianServer(Number(match[1]), Number(match[2]), Number(match[3]));
    const hh = Number(match[4] || 0);
    const mm = Number(match[5] || 0);
    const ss = Number(match[6] || 0);
    return Date.UTC(gy, gm - 1, gd, hh, mm, ss) - 3.5 * 3600 * 1000;
  }
  return 0;
}

export function mergeActivityLogs(existingArr: any, incomingArr: any, maxItems: number = MAX_ACTIVITY_LOGS): any[] {
  const map = new Map<string, any>();
  const addItems = (arr: any) => {
    if (!Array.isArray(arr)) return;
    for (const raw of arr) {
      if (!raw || typeof raw !== 'object' || !raw.id || isLegacyDemoSeedLog(raw)) continue;
      const id = String(raw.id);
      const prev = map.get(id);
      const normalized = {
        ...raw,
        id,
        severity: raw.severity || inferActivitySeverityServer(raw.actionType, raw.category),
        ...(typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs) ? { createdAtMs: raw.createdAtMs } : {}),
      };
      if (!prev) {
        map.set(id, normalized);
      } else if (prev.source === 'server') {
        map.set(id, { ...prev });
      } else {
        map.set(id, {
          ...prev,
          ...normalized,
          ipAddress: prev.ipAddress || normalized.ipAddress,
          source: normalized.source === 'server' ? 'server' : (normalized.source || prev.source),
          createdAtMs: prev.createdAtMs || normalized.createdAtMs,
        });
      }
    }
  };

  addItems(existingArr);
  addItems(incomingArr);

  return Array.from(map.values())
    .sort((a, b) => computeLogSortMs(b) - computeLogSortMs(a))
    .slice(0, maxItems);
}

export function buildServerLogEntry(
  req: express.Request | undefined,
  params: {
    userId?: string;
    userName?: string;
    userRole?: string;
    userRoleTitle?: string;
    category: string;
    actionType: string;
    actionTitle: string;
    details: string;
    severity?: 'info' | 'warning' | 'critical';
    source?: 'client' | 'server';
    entityType?: string;
    entityId?: string;
    entityLabel?: string;
    metadata?: Record<string, string | number | boolean | null>;
    deviceInfo?: string;
  }
) {
  const dt = getTehranJalaliDateTime();
  return {
    id: `log-${dt.createdAtMs}-${crypto.randomBytes(3).toString('hex')}`,
    userId: params.userId || 'system',
    userName: params.userName || 'سیستم',
    userRole: params.userRole || 'system',
    userRoleTitle: params.userRoleTitle,
    category: params.category,
    actionType: params.actionType,
    actionTitle: String(params.actionTitle || '').slice(0, 140),
    details: String(params.details || '').slice(0, 800),
    timestamp: dt.timestamp,
    dateOnly: dt.dateOnly,
    createdAtMs: dt.createdAtMs,
    severity: params.severity || inferActivitySeverityServer(params.actionType, params.category),
    source: params.source || 'server',
    ipAddress: getRequestClientIp(req),
    deviceInfo: params.deviceInfo || parseUserAgentSummary(req),
    ...(params.entityType ? { entityType: params.entityType } : {}),
    ...(params.entityId ? { entityId: params.entityId } : {}),
    ...(params.entityLabel ? { entityLabel: params.entityLabel } : {}),
    ...(params.metadata ? { metadata: normalizeLogMetadata(params.metadata) } : {}),
  };
}

export function appendLogToDbObject(
  dbObj: any,
  req: express.Request | undefined,
  params: Parameters<typeof buildServerLogEntry>[1]
) {
  const entry = buildServerLogEntry(req, params);
  dbObj.activityLogs = mergeActivityLogs([entry], dbObj.activityLogs);
  return entry;
}
