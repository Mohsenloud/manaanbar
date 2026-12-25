import { ActivityLog, ActivityLogSeverity } from '../../types';
import { jalaliToGregorian, toEnglishDigits } from '../jalali';

export function detectClientDeviceInfo(): string {
  if (typeof navigator === 'undefined') return 'مرورگر وب';
  const ua = navigator.userAgent || '';
  if (!ua) return 'مرورگر وب';

  let os = 'نامشخص';
  let form = typeof window !== 'undefined' && window.innerWidth < 768 ? 'موبایل' : 'رایانه';
  if (/Android/i.test(ua)) {
    os = 'Android';
    form = 'موبایل';
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    os = 'iOS';
    form = /iPad/i.test(ua) ? 'تبلت' : 'موبایل';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
  } else if (/Mac OS X|Macintosh/i.test(ua)) {
    os = 'macOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser = 'مرورگر';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return `${browser} • ${os} (${form})`;
}

export function inferClientLogSeverity(actionType?: string, category?: string): ActivityLogSeverity {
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

export function isLegacyDemoSeedLogClient(log: any): boolean {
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

export function computeLogSortMsClient(log: Partial<ActivityLog>): number {
  if (typeof log.createdAtMs === 'number' && Number.isFinite(log.createdAtMs) && log.createdAtMs > 0) {
    return log.createdAtMs;
  }
  const idMatch = String(log.id || '').match(/^log-(\d{12,15})(?:-|$)/);
  if (idMatch) {
    return Number(idMatch[1]);
  }
  const ts = toEnglishDigits(String(log.timestamp || log.dateOnly || ''));
  const m = ts.match(/(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\D+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (m) {
    const [gy, gm, gd] = jalaliToGregorian(Number(m[1]), Number(m[2]), Number(m[3]));
    return (
      Date.UTC(gy, gm - 1, gd, Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)) -
      3.5 * 3600 * 1000
    );
  }
  return 0;
}

export function mergeActivityLogsClient(existing: ActivityLog[], incoming: ActivityLog[], maxItems = 2000): ActivityLog[] {
  const map = new Map<string, ActivityLog>();
  const add = (list: ActivityLog[]) => {
    for (const raw of Array.isArray(list) ? list : []) {
      if (!raw || typeof raw !== 'object' || !raw.id || isLegacyDemoSeedLogClient(raw)) continue;
      const prev = map.get(raw.id);
      const normalized: ActivityLog = {
        ...raw,
        severity: raw.severity || inferClientLogSeverity(raw.actionType, raw.category),
      };
      if (!prev) {
        map.set(raw.id, normalized);
      } else {
        map.set(raw.id, {
          ...prev,
          ...normalized,
          ipAddress: normalized.ipAddress || prev.ipAddress,
          source: prev.source === 'server' || normalized.source === 'server' ? 'server' : (normalized.source || prev.source),
          createdAtMs: normalized.createdAtMs || prev.createdAtMs,
        });
      }
    }
  };
  add(existing);
  add(incoming);
  return Array.from(map.values())
    .sort((a, b) => computeLogSortMsClient(b) - computeLogSortMsClient(a))
    .slice(0, maxItems);
}
