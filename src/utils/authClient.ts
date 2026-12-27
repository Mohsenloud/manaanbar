import { AppUser } from '../types';
import { isAppApiUrl, resolveApiUrl } from './nativeAndroid';

const LEGACY_AUTH_TOKEN_KEY = 'factor_app_auth_token_v1';
export const AUTH_EXPIRED_EVENT = 'factor-auth-expired';

// Hold Bearer session token strictly in JS memory; HttpOnly cookie restores sessions across reloads via /api/auth/me
let inMemoryAuthToken: string | null = null;
let inFlightSessionVerification: Promise<{ valid: boolean; user?: AppUser; networkError?: boolean }> | null = null;
let pendingLogoutPromise: Promise<void> | null = null;
let sessionEpoch = 0;
let bootstrapSettled = false;

export function markSessionBootstrapSettled() {
  bootstrapSettled = true;
}

try {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem(LEGACY_AUTH_TOKEN_KEY);
  }
} catch {
  // ignore storage access errors
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function setAuthToken(token: string | null) {
  inMemoryAuthToken = token && token.trim() ? token.trim() : null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(LEGACY_AUTH_TOKEN_KEY);
    }
  } catch {
    // ignore storage access errors
  }
}

export function hasAuthToken(): boolean {
  return Boolean(inMemoryAuthToken);
}

export async function waitForSessionReady(): Promise<boolean> {
  if (inMemoryAuthToken) return true;
  if (inFlightSessionVerification) {
    const res = await inFlightSessionVerification;
    return Boolean(res.valid && inMemoryAuthToken);
  }
  if (!bootstrapSettled && typeof window !== 'undefined') {
    try {
      if (window.localStorage?.getItem('factor_app_current_user_id_v1')) {
        const res = await verifySessionWithServer();
        return Boolean(res.valid && inMemoryAuthToken);
      }
    } catch {
      // ignore storage access errors
    }
  }
  return Boolean(inMemoryAuthToken);
}

/**
 * Authenticated fetch wrapper for same-origin /api/* requests.
 * Does NOT mutate window.fetch (safe in sandboxed iframes where window.fetch is getter-only).
 * Automatically attaches Authorization: Bearer <token> + same-origin credentials,
 * and dispatches AUTH_EXPIRED_EVENT when a protected endpoint returns HTTP 401.
 */
export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const rawUrlStr =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url;

  const isSameOriginApi = isAppApiUrl(rawUrlStr);

  if (!isSameOriginApi) {
    return globalThis.fetch(input, init);
  }

  const resolvedUrl =
    typeof input === 'string' && rawUrlStr.startsWith('/api')
      ? resolveApiUrl(rawUrlStr)
      : input;

  const requestToken = getAuthToken();
  const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  if (requestToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${requestToken}`);
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }

  const response = await globalThis.fetch(resolvedUrl, {
    ...init,
    credentials: init?.credentials ?? 'same-origin',
    headers,
  });

  const urlStr = typeof resolvedUrl === 'string' ? resolvedUrl : rawUrlStr;

  if (response.status === 401) {
    const isPublicOrAuthEndpoint =
      urlStr.includes('/api/auth/login') ||
      urlStr.includes('/api/auth/bootstrap') ||
      urlStr.includes('/api/auth/logout') ||
      urlStr.includes('/api/auth/switch-user') ||
      urlStr.includes('/api/public/');

    // Only expire the session if this 401 belongs to the currently active token
    if (!isPublicOrAuthEndpoint && requestToken && getAuthToken() === requestToken) {
      sessionEpoch += 1;
      setAuthToken(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
      }
    }
  }

  return response;
}

/**
 * Downloads a protected server file using apiFetch (so Bearer auth works even inside cross-site iframes).
 */
export async function downloadAuthenticatedFile(url: string, filename: string): Promise<boolean> {
  try {
    const res = await apiFetch(url, { cache: 'no-store' });
    if (!res.ok) return false;
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return true;
  } catch {
    return false;
  }
}

export interface AuthBootstrapBranding {
  appName?: string;
  storeName?: string;
  tagline?: string;
  showStoreEditionBadge?: boolean;
  telegramRecoveryEnabled?: boolean;
  needsInitialSetup?: boolean;
}

export async function fetchAuthBootstrap(): Promise<AuthBootstrapBranding | null> {
  try {
    const res = await apiFetch('/api/auth/bootstrap', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.success && data?.branding) {
      return {
        ...data.branding,
        telegramRecoveryEnabled: Boolean(data?.recovery?.telegramEnabled),
        needsInitialSetup: Boolean(data?.needsInitialSetup),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function requestAdminTelegramRecovery(username: string): Promise<{
  success: boolean;
  message: string;
  expiresInSeconds?: number;
  retryAfterSeconds?: number;
}> {
  try {
    const res = await apiFetch('/api/auth/recovery/request-telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: username.trim() || 'admin' }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      message: data?.message || (res.ok ? 'کد تأیید ارسال شد.' : 'خطا در ارسال کد بازیابی.'),
      expiresInSeconds: data?.expiresInSeconds,
      retryAfterSeconds: data?.retryAfterSeconds,
    };
  } catch {
    return {
      success: false,
      message: 'ارتباط با سرور برقرار نشد.',
    };
  }
}

export async function confirmAdminTelegramRecovery(
  username: string,
  code: string,
  newPassword: string
): Promise<{ success: boolean; message: string }> {
  try {
    const res = await apiFetch('/api/auth/recovery/confirm-telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: username.trim() || 'admin',
        code: code.trim(),
        newPassword: newPassword.trim(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(res.ok && data?.success),
      message: data?.message || (res.ok ? 'رمز عبور با موفقیت تغییر یافت.' : 'خطا در تأیید کد بازیابی.'),
    };
  } catch {
    return {
      success: false,
      message: 'ارتباط با سرور برقرار نشد.',
    };
  }
}

export interface ServerAuthResult {
  success: boolean;
  user?: AppUser;
  token?: string;
  message?: string;
  attemptsLeft?: number;
  retryAfterSeconds?: number;
  networkError?: boolean;
}

export async function loginWithServer(username: string, password: string): Promise<ServerAuthResult> {
  try {
    // Wait for any in-flight logout to finish so it cannot clear the cookie issued by this login
    if (pendingLogoutPromise) {
      await pendingLogoutPromise;
    }
    const epochBefore = sessionEpoch;
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (epochBefore !== sessionEpoch) {
      return {
        success: false,
        message: 'نشست تغییر کرده است. لطفاً مجدداً تلاش کنید.',
      };
    }
    if (res.ok && data?.success && data?.user) {
      sessionEpoch += 1;
      inFlightSessionVerification = null;
      setAuthToken(data.token || null);
      bootstrapSettled = true;
      return {
        success: true,
        user: data.user,
        token: data.token,
      };
    }
    return {
      success: false,
      message: data?.message || 'نام کاربری یا رمز عبور اشتباه است.',
      attemptsLeft: data?.attemptsLeft,
      retryAfterSeconds: data?.retryAfterSeconds,
    };
  } catch {
    return {
      success: false,
      networkError: true,
      message: 'ارتباط با سرور برقرار نشد.',
    };
  }
}

export async function setupInitialAdmin(payload: {
  username: string;
  fullName?: string;
  password: string;
}): Promise<ServerAuthResult> {
  try {
    if (pendingLogoutPromise) {
      await pendingLogoutPromise;
    }
    const res = await apiFetch('/api/auth/setup-admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success && data?.user) {
      sessionEpoch += 1;
      inFlightSessionVerification = null;
      setAuthToken(data.token || null);
      bootstrapSettled = true;
      return {
        success: true,
        user: data.user,
        token: data.token,
        message: data.message,
      };
    }
    return {
      success: false,
      message: data?.message || 'خطا در راه‌اندازی حساب مدیر.',
    };
  } catch {
    return {
      success: false,
      networkError: true,
      message: 'ارتباط با سرور برقرار نشد.',
    };
  }
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<ServerAuthResult> {
  try {
    const res = await apiFetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success && data?.user) {
      if (data.token) {
        setAuthToken(data.token);
      }
      return {
        success: true,
        user: data.user,
        token: data.token,
        message: data.message,
      };
    }
    return {
      success: false,
      message: data?.message || 'تغییر رمز عبور با خطا مواجه شد.',
    };
  } catch {
    return {
      success: false,
      networkError: true,
      message: 'ارتباط با سرور برقرار نشد.',
    };
  }
}

export async function switchUserWithServer(payload: {
  targetUserId?: string;
  username?: string;
  password?: string;
  directAdminSwitch?: boolean;
}): Promise<ServerAuthResult> {
  try {
    if (pendingLogoutPromise) {
      await pendingLogoutPromise;
    }
    const epochBefore = sessionEpoch;
    const res = await apiFetch('/api/auth/switch-user', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (epochBefore !== sessionEpoch) {
      return {
        success: false,
        message: 'نشست تغییر کرده است. لطفاً مجدداً تلاش کنید.',
      };
    }
    if (res.ok && data?.success && data?.user) {
      sessionEpoch += 1;
      inFlightSessionVerification = null;
      setAuthToken(data.token || null);
      bootstrapSettled = true;
      return {
        success: true,
        user: data.user,
        token: data.token,
      };
    }
    return {
      success: false,
      message: data?.message || 'تغییر حساب کاربری با خطا مواجه شد.',
      attemptsLeft: data?.attemptsLeft,
      retryAfterSeconds: data?.retryAfterSeconds,
    };
  } catch {
    return {
      success: false,
      networkError: true,
      message: 'ارتباط با سرور برقرار نشد.',
    };
  }
}

export async function verifySessionWithServer(): Promise<{ valid: boolean; user?: AppUser; networkError?: boolean }> {
  if (inFlightSessionVerification) {
    return inFlightSessionVerification;
  }
  const verifyEpoch = sessionEpoch;
  let currentPromise!: Promise<{ valid: boolean; user?: AppUser; networkError?: boolean }>;
  currentPromise = (async () => {
    try {
      const res = await apiFetch('/api/auth/me', { cache: 'no-store' });
      if (verifyEpoch !== sessionEpoch) {
        return { valid: false };
      }
      if (res.status === 401) {
        setAuthToken(null);
        return { valid: false };
      }
      if (!res.ok) {
        return { valid: false };
      }
      const data = await res.json();
      if (verifyEpoch !== sessionEpoch) {
        return { valid: false };
      }
      if (data?.success && data?.user) {
        if (data.token) {
          setAuthToken(data.token);
        }
        return { valid: true, user: data.user };
      }
      return { valid: false };
    } catch {
      return { valid: false, networkError: true };
    } finally {
      if (verifyEpoch === sessionEpoch) {
        bootstrapSettled = true;
      }
      if (inFlightSessionVerification === currentPromise) {
        inFlightSessionVerification = null;
      }
    }
  })();
  inFlightSessionVerification = currentPromise;
  return currentPromise;
}

export async function logoutFromServer(): Promise<void> {
  const outgoingToken = getAuthToken();
  // Synchronously invalidate client auth state before awaiting network logout
  sessionEpoch += 1;
  inFlightSessionVerification = null;
  setAuthToken(null);
  bootstrapSettled = true;

  let logoutTask!: Promise<void>;
  logoutTask = (async () => {
    try {
      const headers: Record<string, string> = {};
      if (outgoingToken) {
        headers['Authorization'] = `Bearer ${outgoingToken}`;
      }
      await globalThis.fetch(resolveApiUrl('/api/auth/logout'), {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers,
      });
    } catch {
      // ignore network failure on logout
    } finally {
      if (pendingLogoutPromise === logoutTask) {
        pendingLogoutPromise = null;
      }
    }
  })();

  pendingLogoutPromise = logoutTask;
  return logoutTask;
}
