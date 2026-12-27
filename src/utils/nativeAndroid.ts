import { Capacitor } from '@capacitor/core';

export const NATIVE_SERVER_URL_KEY = 'factor_native_server_url_v1';
export const NATIVE_SERVER_URL_CHANGED_EVENT = 'factor-native-server-url-changed';

/**
 * Returns true when running inside the native Capacitor Android shell (APK/AAB).
 */
export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/**
 * Returns true when running inside any native Capacitor shell (Android or iOS).
 */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Validates and normalizes a user-provided backend server URL.
 * Accepts http:// or https:// origins without embedded credentials, strips trailing slashes and accidental /api suffix.
 */
export function normalizeServerUrl(raw: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      valid: false,
      normalized: '',
      error: 'آدرس سرور نامعتبر است. مثال صحیح: https://invoice.example.com',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      normalized: '',
      error: 'فقط پروتکل‌های https:// یا http:// مجاز هستند.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalized: '',
      error: 'نام کاربری یا رمز عبور نباید داخل آدرس سرور قرار گیرد.',
    };
  }

  const pathname = parsed.pathname.replace(/\/+$/, '').replace(/\/api$/i, '');
  const normalized = `${parsed.origin}${pathname}`;
  return { valid: true, normalized };
}

/**
 * Reads the configured backend server base URL.
 * On regular web/PWA returns '' so all API calls stay strictly same-origin relative (/api/*).
 * On native Capacitor app checks saved localStorage value, then VITE_API_BASE_URL build env.
 */
export function getApiBaseUrl(): string {
  if (!isNativeApp()) return '';

  try {
    const saved = window.localStorage.getItem(NATIVE_SERVER_URL_KEY) || '';
    if (saved) {
      const check = normalizeServerUrl(saved);
      if (check.valid && check.normalized) return check.normalized;
    }
  } catch {
    // ignore storage errors
  }

  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL)
      : '';
  if (envUrl) {
    const check = normalizeServerUrl(envUrl);
    if (check.valid && check.normalized) return check.normalized;
  }

  return '';
}

/**
 * Persists the backend server base URL on native Capacitor apps and notifies listeners.
 */
export function setApiBaseUrl(rawUrl: string): { valid: boolean; normalized: string; error?: string } {
  const result = normalizeServerUrl(rawUrl);
  if (!result.valid) return result;

  try {
    if (result.normalized) {
      window.localStorage.setItem(NATIVE_SERVER_URL_KEY, result.normalized);
    } else {
      window.localStorage.removeItem(NATIVE_SERVER_URL_KEY);
    }
    window.dispatchEvent(
      new CustomEvent(NATIVE_SERVER_URL_CHANGED_EVENT, { detail: { baseUrl: result.normalized } })
    );
  } catch {
    return {
      valid: false,
      normalized: '',
      error: 'ذخیره آدرس سرور در حافظه دستگاه با خطا مواجه شد.',
    };
  }

  return result;
}

/**
 * Resolves a relative /api/* path against the configured native server URL.
 * Leaves absolute URLs and web/PWA requests completely unchanged.
 */
export function resolveApiUrl(path: string): string {
  if (!path.startsWith('/api/') && path !== '/api') {
    return path;
  }
  const baseUrl = getApiBaseUrl();
  return baseUrl ? `${baseUrl}${path}` : path;
}

/**
 * Checks whether a URL string points to this app's backend /api/* endpoints.
 */
export function isAppApiUrl(urlStr: string): boolean {
  if (urlStr.startsWith('/api/') || urlStr === '/api') return true;
  if (typeof window !== 'undefined' && urlStr.startsWith(`${window.location.origin}/api/`)) {
    return true;
  }
  const baseUrl = getApiBaseUrl();
  if (baseUrl && (urlStr.startsWith(`${baseUrl}/api/`) || urlStr === `${baseUrl}/api`)) {
    return true;
  }
  return false;
}

/**
 * Tests reachability of a candidate backend server URL via /api/health.
 */
export async function testServerConnection(rawUrl: string): Promise<{
  ok: boolean;
  normalized: string;
  latencyMs?: number;
  message: string;
}> {
  const check = normalizeServerUrl(rawUrl);
  if (!check.valid || !check.normalized) {
    return {
      ok: false,
      normalized: '',
      message: check.error || 'لطفاً آدرس کامل سرور را وارد کنید.',
    };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 7000);
  const start = Date.now();
  try {
    const res = await globalThis.fetch(`${check.normalized}/api/health?_t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      return {
        ok: false,
        normalized: check.normalized,
        latencyMs,
        message: `سرور پاسخ داد اما کد وضعیت ${res.status} برگرداند.`,
      };
    }
    return {
      ok: true,
      normalized: check.normalized,
      latencyMs,
      message: `اتصال به سرور با موفقیت برقرار شد (${latencyMs}ms).`,
    };
  } catch {
    return {
      ok: false,
      normalized: check.normalized,
      message: 'ارتباط با سرور برقرار نشد. آدرس، HTTPS و اتصال اینترنت را بررسی کنید.',
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * Syncs Android system status bar color and icon contrast with current light/dark theme.
 */
export async function syncAndroidStatusBar(isDark: boolean): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({ color: isDark ? '#0f172a' : '#059669' });
    await StatusBar.setStyle({ style: Style.Dark });
  } catch {
    // ignore on platforms without StatusBar support
  }
}

/**
 * Registers Android hardware back button handling:
 * closes active Escape-aware modals first, navigates browser history, or minimizes the app cleanly.
 */
export async function initNativeAndroidIntegrations(): Promise<void> {
  if (!isNativeAndroid()) return;

  const isDark = document.documentElement.classList.contains('dark');
  void syncAndroidStatusBar(isDark);

  // Keep status bar synced when the user toggles dark/light theme
  const observer = new MutationObserver(() => {
    void syncAndroidStatusBar(document.documentElement.classList.contains('dark'));
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  try {
    const { App } = await import('@capacitor/app');
    await App.addListener('backButton', ({ canGoBack }) => {
      // First give open modals/drawers a chance to close via Escape
      const hasOpenDialog = Boolean(
        document.querySelector('[role="dialog"], .fixed.inset-0.z-50, .fixed.inset-0.z-60, .fixed.inset-0.z-70')
      );
      if (hasOpenDialog) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return;
      }

      if (canGoBack && window.history.length > 1) {
        window.history.back();
        return;
      }

      void App.minimizeApp();
    });
  } catch {
    // ignore if @capacitor/app plugin is unavailable
  }
}
