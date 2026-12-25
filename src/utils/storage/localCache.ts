import LZString from 'lz-string';
import { DEFAULT_PRINT_LAYOUT, ExitSlipData, Invoice, Product, StoreSettings } from '../../types';

export function isReadOnlyRole(role?: string): boolean {
  return role === 'accountant';
}

export const LZ_PREFIX = 'LZ1:';
export const LZ_MIN_CHARS = 1024;
export const LOCAL_ACTIVITY_LOGS_LIMIT = 150;
export const LOCAL_TOMBSTONE_LIMIT = 500;

export const LEGACY_DUPLICATE_KEYS = [
  'factor_app_deleted_invoices_v1',
  'sepehr_last_view_template',
  'invoice_paper_size',
  'invoice_orientation',
  'exit_slip_template',
  'exit_slip_paper_size',
  'exit_slip_orientation',
  'exit_slip_print_layout',
];

const _jsonCache = new Map<string, string>();
let _storageListenerBound = false;

function ensureCrossTabCacheSync() {
  if (_storageListenerBound || typeof window === 'undefined') return;
  _storageListenerBound = true;
  window.addEventListener('storage', (e) => {
    if (!e.key) {
      _jsonCache.clear();
    } else {
      _jsonCache.delete(e.key);
    }
  });
}

export function safeLocalStorageGet(key: string): string | null {
  ensureCrossTabCacheSync();
  if (_jsonCache.has(key)) {
    return _jsonCache.get(key) ?? null;
  }
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    let decoded = raw;
    if (raw.startsWith(LZ_PREFIX)) {
      const decompressed = LZString.decompressFromUTF16(raw.slice(LZ_PREFIX.length));
      if (typeof decompressed !== 'string' || decompressed.length === 0) {
        return null;
      }
      decoded = decompressed;
    }
    _jsonCache.set(key, decoded);
    return decoded;
  } catch {
    return null;
  }
}

export function encodeStorageValue(key: string, value: string): string {
  if (key !== 'factor_app_current_user_id_v1' && value.length >= LZ_MIN_CHARS) {
    try {
      const compressed = LZString.compressToUTF16(value);
      if (compressed && LZ_PREFIX.length + compressed.length < value.length) {
        return LZ_PREFIX + compressed;
      }
    } catch {
      // Fallback to raw JSON string if compression fails
    }
  }
  return value;
}

export function safeLocalStorageSet(key: string, value: string): boolean {
  ensureCrossTabCacheSync();
  _jsonCache.set(key, value);
  const payload = encodeStorageValue(key, value);
  try {
    localStorage.setItem(key, payload);
    return true;
  } catch (err: any) {
    // Handle QuotaExceededError by purging legacy duplicates & trimming cached activity logs
    if (
      err &&
      (err.name === 'QuotaExceededError' ||
        err.code === 22 ||
        err.code === 1014 ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED')
    ) {
      try {
        LEGACY_DUPLICATE_KEYS.forEach((lk) => {
          _jsonCache.delete(lk);
          localStorage.removeItem(lk);
        });
        _jsonCache.delete('sepehr_live_preview_data');
        localStorage.removeItem('sepehr_live_preview_data');

        const logsDecoded = safeLocalStorageGet('factor_app_activity_logs_v1');
        if (logsDecoded) {
          const parsed = JSON.parse(logsDecoded);
          if (Array.isArray(parsed) && parsed.length > 40) {
            const trimmedJson = JSON.stringify(parsed.slice(0, 40));
            _jsonCache.set('factor_app_activity_logs_v1', trimmedJson);
            localStorage.setItem(
              'factor_app_activity_logs_v1',
              encodeStorageValue('factor_app_activity_logs_v1', trimmedJson)
            );
          }
        }
        localStorage.setItem(key, payload);
        return true;
      } catch {
        console.warn(`[Storage] Quota exceeded while writing key "${key}". Data will still sync to server.`);
      }
    }
    return false;
  }
}

export function safeLocalStorageRemove(key: string): void {
  _jsonCache.delete(key);
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function compactProductsForLocalStorage(products: Product[]): Product[] {
  return (Array.isArray(products) ? products : []).map((p) => {
    if (!p || typeof p !== 'object') return p;
    if (p.purchasePrice !== undefined && Number(p.purchasePrice) === Number(p.buyPrice)) {
      const { purchasePrice: _dup, ...rest } = p;
      return rest;
    }
    return p;
  });
}

export function compactSettingsForLocalStorage(settings: StoreSettings): StoreSettings {
  const out: any = { ...settings };
  if (out.printLayout && typeof out.printLayout === 'object') {
    const compactLayout: Record<string, any> = {};
    const rawLayout = out.printLayout as Record<string, any>;
    const defaults = DEFAULT_PRINT_LAYOUT as unknown as Record<string, any>;
    for (const [k, v] of Object.entries(rawLayout)) {
      if (v === undefined) continue;
      if (k === 'customLogoUrl' && out.logo && v === out.logo) {
        // Avoid duplicating the base64 store logo inside printLayout.customLogoUrl
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(defaults, k) && v === defaults[k]) {
        continue;
      }
      compactLayout[k] = v;
    }
    out.printLayout = compactLayout;
  }
  return out;
}

export function filterNonDuplicateExitSlipLogs(
  logs: Record<string, ExitSlipData>,
  invoices: Invoice[]
): Record<string, ExitSlipData> {
  const invById = new Map<string, Invoice>();
  for (const inv of invoices) {
    if (inv?.id && !inv.isProforma) {
      invById.set(inv.id, inv);
    }
  }
  const extraOnly: Record<string, ExitSlipData> = {};
  for (const [invId, slip] of Object.entries(logs || {})) {
    if (!slip || typeof slip !== 'object') continue;
    const matched = invById.get(invId);
    if (matched?.exitSlip && JSON.stringify(matched.exitSlip) === JSON.stringify(slip)) {
      continue;
    }
    if (!matched && invoices.some((i) => i.id === invId && i.isProforma)) {
      continue;
    }
    extraOnly[invId] = slip;
  }
  return extraOnly;
}
