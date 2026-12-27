import { isNativeApp, resolveApiUrl } from './nativeAndroid';

/**
 * ابزار کمکی بررسی نسخه و بروزرسانی هوشمند برنامه و پاکسازی کش مرورگر
 * App Update Checker & Browser Cache Buster Utility
 */

export interface UpdateAppProgress {
  step: 'checking' | 'init' | 'service_worker' | 'caches' | 'session' | 'complete' | 'error';
  message: string;
}

export interface AppUpdateCheckResult {
  status: 'update_available' | 'up_to_date' | 'offline' | 'error';
  hasUpdate: boolean;
  serverReachable: boolean;
  currentAssets: string[];
  latestAssets: string[];
  message: string;
}

const LAST_UPDATE_KEY = 'app_last_cache_update';

// Clean up legacy `?_v=` query parameter if present from earlier reloads
if (typeof window !== 'undefined') {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('_v')) {
      url.searchParams.delete('_v');
      const clean = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', clean);
    }
  } catch {}
}

function normalizePathname(rawUrl: string | null): string | null {
  if (!rawUrl || typeof window === 'undefined') return null;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.origin !== window.location.origin) return null;
    return parsed.pathname;
  } catch {
    return null;
  }
}

function getCurrentDocumentAssets(): string[] {
  if (typeof document === 'undefined') return [];
  const assets: string[] = [];
  document
    .querySelectorAll('script[type="module"][src], link[rel="stylesheet"][href]')
    .forEach((el) => {
      const raw = el.getAttribute('src') || el.getAttribute('href');
      const path = normalizePathname(raw);
      if (path && path.startsWith('/assets/')) {
        assets.push(path);
      }
    });
  return Array.from(new Set(assets)).sort();
}

function extractAssetsFromHtml(html: string): string[] {
  if (typeof DOMParser === 'undefined') return [];
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const assets: string[] = [];
    doc
      .querySelectorAll('script[type="module"][src], link[rel="stylesheet"][href]')
      .forEach((el) => {
        const raw = el.getAttribute('src') || el.getAttribute('href');
        const path = normalizePathname(raw);
        if (path && path.startsWith('/assets/')) {
          assets.push(path);
        }
      });
    return Array.from(new Set(assets)).sort();
  } catch {
    return [];
  }
}

async function checkServerHealth(timeoutMs = 4500): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(resolveApiUrl(`/api/health?_t=${Date.now()}`), {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store',
        Pragma: 'no-cache',
      },
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * بررسی وجود نسخه جدید روی سرور و Service Worker بدون ریست کردن صفحه
 */
export async function checkForAppUpdate(): Promise<AppUpdateCheckResult> {
  const currentAssets = getCurrentDocumentAssets();

  if (typeof window === 'undefined' || isNativeApp()) {
    const reachable = typeof window === 'undefined' ? true : await checkServerHealth();
    return {
      status: reachable ? 'up_to_date' : 'offline',
      hasUpdate: false,
      serverReachable: reachable,
      currentAssets,
      latestAssets: currentAssets,
      message: 'نسخه برنامه به‌روز است.',
    };
  }

  const serverReachable = await checkServerHealth(4500);
  if (!serverReachable) {
    return {
      status: 'offline',
      hasUpdate: false,
      serverReachable: false,
      currentAssets,
      latestAssets: [],
      message: 'ارتباط با سرور برقرار نشد؛ لطفاً اتصال اینترنت یا وضعیت سرور را بررسی کنید.',
    };
  }

  let hasSwUpdate = false;
  if ('serviceWorker' in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const reg of registrations) {
        if (reg.waiting || reg.installing) {
          hasSwUpdate = true;
        }
        await reg.update().catch(() => {});
        if (reg.waiting || reg.installing) {
          hasSwUpdate = true;
        }
      }
    } catch {}
  }

  let latestAssets: string[] = [];
  let hasHtmlUpdate = false;
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const htmlRes = await fetch(`/index.html?_t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store',
          Pragma: 'no-cache',
        },
        signal: controller.signal,
      });
      if (htmlRes.ok) {
        const html = await htmlRes.text();
        latestAssets = extractAssetsFromHtml(html);
        if (currentAssets.length > 0 && latestAssets.length > 0) {
          hasHtmlUpdate =
            currentAssets.length !== latestAssets.length ||
            latestAssets.some((asset, idx) => asset !== currentAssets[idx]);
        }
      }
    } finally {
      window.clearTimeout(timer);
    }
  } catch {}

  const hasUpdate = hasSwUpdate || hasHtmlUpdate;
  return {
    status: hasUpdate ? 'update_available' : 'up_to_date',
    hasUpdate,
    serverReachable: true,
    currentAssets,
    latestAssets,
    message: hasUpdate
      ? 'نسخه جدیدی از سامانه آماده نصب است.'
      : 'شما در حال استفاده از آخرین نسخه سامانه هستید.',
  };
}

/**
 * فعال‌سازی نسخه جدید Service Worker، پاکسازی کش‌های مرورگر و بارگذاری مجدد آخرین نسخه
 * بدون دستکاری یا حذف اطلاعات فاکتورها، مشتریان، انبار و نشست کاربر در localStorage
 */
export async function clearAppCacheAndReload(
  onProgress?: (progress: UpdateAppProgress) => void,
  options?: { force?: boolean }
): Promise<boolean> {
  try {
    onProgress?.({
      step: 'init',
      message: 'بررسی آمادگی سرور برای دریافت آخرین نسخه...',
    });

    // ۱. اطمینان از در دسترس بودن سرور قبل از پاکسازی کش و ریلود (جلوگیری از صفحه خطا هنگام ریستارت کانتینر)
    const serverReady = await checkServerHealth(5000);
    if (!serverReady) {
      onProgress?.({
        step: 'error',
        message: 'سرور در دسترس نیست یا در حال راه‌اندازی مجدد است؛ کمی بعد دوباره تلاش کنید.',
      });
      return false;
    }

    // ۲. بروزرسانی و فعال‌سازی Service Worker جدید بدون حذف دسترسی آفلاین
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      onProgress?.({
        step: 'service_worker',
        message: 'در حال بررسی و فعال‌سازی سرویس‌ورکر نسخه جدید...',
      });

      try {
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (const registration of registrations) {
          await registration.update().catch(() => {});

          if (registration.waiting) {
            const controllerChanged = new Promise<void>((resolve) => {
              const timer = window.setTimeout(resolve, 1200);
              navigator.serviceWorker.addEventListener(
                'controllerchange',
                () => {
                  window.clearTimeout(timer);
                  resolve();
                },
                { once: true }
              );
            });
            registration.waiting.postMessage({ type: 'SKIP_WAITING' });
            await controllerChanged;
          }

          // در حالت نوسازی اجباری کش، سرویس‌ورکر قبلی را لغو ثبت کن تا در بارگذاری مجدد دوباره ثبت شود
          if (options?.force) {
            await registration.unregister().catch(() => {});
          }
        }
      } catch (swErr) {
        console.warn('Service worker update notice:', swErr);
      }
    }

    // ۳. حذف کامل کش‌های CacheStorage نسخه قبلی
    if (typeof window !== 'undefined' && 'caches' in window) {
      onProgress?.({
        step: 'caches',
        message: 'در حال پاکسازی فایل‌های کش‌شده نسخه قبلی...',
      });

      try {
        const cacheKeys = await window.caches.keys();
        await Promise.all(cacheKeys.map((key) => window.caches.delete(key)));
      } catch (cacheErr) {
        console.warn('CacheStorage deletion notice:', cacheErr);
      }
    }

    // ۴. تازه‌سازی فایل ورودی index.html در کش HTTP مرورگر (بدون تغییر داده‌های localStorage)
    onProgress?.({
      step: 'session',
      message: 'در حال دریافت فایل‌های تازه برنامه...',
    });

    try {
      const targetPath = window.location.pathname || '/';
      await fetch(targetPath, {
        method: 'GET',
        cache: 'reload',
        headers: {
          'Cache-Control': 'no-cache, no-store',
          Pragma: 'no-cache',
        },
      }).catch(() => {});
    } catch {}

    // ذخیره زمان آخرین بروزرسانی جهت نمایش در داشبورد و سایدبار
    try {
      localStorage.setItem(LAST_UPDATE_KEY, Date.now().toString());
    } catch {}

    onProgress?.({
      step: 'complete',
      message: 'نسخه جدید آماده است؛ در حال بارگذاری مجدد...',
    });

    // ۵. بارگذاری مجدد صفحه با آدرس تمیز (بدون پارامترهای مزاحم _v در نوار آدرس)
    window.setTimeout(() => {
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('_v');
        const nextHref = cleanUrl.toString();
        if (nextHref !== window.location.href) {
          window.location.replace(nextHref);
        } else {
          window.location.reload();
        }
      } catch {
        window.location.reload();
      }
    }, 550);

    return true;
  } catch (error: any) {
    console.error('Failed to update app and clear cache:', error);
    onProgress?.({
      step: 'error',
      message: 'خطایی در بررسی بروزرسانی رخ داد؛ لطفاً دوباره تلاش کنید.',
    });
    return false;
  }
}

/**
 * دریافت تاریخ/زمان آخرین پاکسازی کش به فرمت ساعت فارسی
 */
export function getLastCacheUpdatedTime(): string | null {
  try {
    const raw = localStorage.getItem(LAST_UPDATE_KEY);
    if (!raw) return null;
    const date = new Date(parseInt(raw, 10));
    return date.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return null;
  }
}
