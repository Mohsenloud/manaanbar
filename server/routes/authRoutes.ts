import crypto from 'crypto';
import express from 'express';
import {
  ALLOWED_ORIGINS,
  DEFAULT_INITIAL_DATA,
  WEAK_PASSWORDS_SET,
  escapeTelegramHtml,
  normalizePersianDigitsServer,
  sanitizeHostHeaderServer,
} from '../config';
import { getPostgresStatus, saveStateToPostgres } from '../db';
import {
  enqueueDbWrite,
  getLatestConvergedDatabase,
  getRequestConvergedDatabase,
  recordServerActivityLog,
  writeDatabaseAsync,
} from '../persistence';
import { appendLogToDbObject } from '../audit';
import {
  AuthenticatedRequest,
  SESSION_COOKIE_NAME,
  authLoginLimiter,
  checkLoginLockout,
  clearLoginAttempts,
  clearSessionCookie,
  computeSessionFingerprint,
  ensureUsersPasswordsHashed,
  extractAuthToken,
  getLoginAttemptKey,
  hashSecret,
  isAdminUser,
  isHashedSecret,
  isReadOnlyRoleUser,
  loginAttemptsMap,
  normalizeUserPermissionsServer,
  parseCookies,
  recordFailedLoginAttempt,
  sanitizeUserForClient,
  setSessionCookie,
  signSessionToken,
  verifySecret,
  verifySessionToken,
  verifyUserPasswordServer,
} from '../security';
import {
  sanitizeTelegramBotToken,
  setNoCacheHeaders,
  toPersianDigitsServer,
} from '../utils/netAndDates';

export interface AuthRouteDeps {
  callTelegramApi: (
    endpoint: string,
    options?: {
      token?: string;
      apiUrl?: string;
      proxyUrl?: string;
      method?: 'GET' | 'POST';
      body?: any;
      formData?: any;
      timeoutMs?: number;
    }
  ) => Promise<{ ok: boolean; status: number; data: any }>;
}

const ADMIN_RECOVERY_TTL_MS = 5 * 60 * 1000; // 5 minutes
const ADMIN_RECOVERY_COOLDOWN_MS = 60 * 1000; // 60 seconds between sends
const ADMIN_RECOVERY_MAX_ATTEMPTS = 5;

export const authGuardMiddleware: express.RequestHandler = async (req, res, next) => {
  try {
    if (req.method === 'OPTIONS') return next();
    const p = req.path;
    if (
      p === '/health' ||
      p === '/auth/bootstrap' ||
      p === '/auth/login' ||
      p === '/auth/logout' ||
      p === '/auth/recovery/request-telegram' ||
      p === '/auth/recovery/confirm-telegram' ||
      p === '/telegram/webhook' ||
      p.startsWith('/peer-sync/') ||
      p.startsWith('/public/invoice/')
    ) {
      return next();
    }

    const hasBearerToken =
      typeof req.headers.authorization === 'string' &&
      req.headers.authorization.startsWith('Bearer ') &&
      req.headers.authorization.slice(7).trim().length > 0;
    const methodUpper = req.method.toUpperCase();
    if (!hasBearerToken && !['GET', 'HEAD', 'OPTIONS'].includes(methodUpper)) {
      const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
      const refererHeader = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
      const sourceOrigin =
        originHeader ||
        (() => {
          if (!refererHeader) return '';
          try {
            return new URL(refererHeader).origin;
          } catch {
            return '';
          }
        })();
      if (sourceOrigin) {
        const host = sanitizeHostHeaderServer(req.headers.host);
        const forwardedHost = sanitizeHostHeaderServer(req.headers['x-forwarded-host']);
        const matchesHost = Boolean(
          (host && (sourceOrigin === `https://${host}` || sourceOrigin === `http://${host}`)) ||
            (forwardedHost &&
              (sourceOrigin === `https://${forwardedHost}` || sourceOrigin === `http://${forwardedHost}`)) ||
            ALLOWED_ORIGINS.includes(sourceOrigin)
        );
        if (!matchesHost) {
          return res.status(403).json({
            success: false,
            code: 'CSRF_ORIGIN_MISMATCH',
            message: 'درخواست تغییر داده از مبدا نامعتبر مسدود شد.',
          });
        }
      } else {
        const xrw = String(req.headers['x-requested-with'] || '').trim();
        if (!xrw) {
          return res.status(403).json({
            success: false,
            code: 'CSRF_HEADER_REQUIRED',
            message: 'درخواست تغییر داده فاقد هدر امنیتی معتبر است.',
          });
        }
      }
    }

    const token = extractAuthToken(req);
    const payload = verifySessionToken(token);
    if (!payload) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'نشست کاربری معتبر نیست یا منقضی شده است. لطفاً مجدداً وارد سیستم شوید.',
      });
    }

    const converged = await getLatestConvergedDatabase();
    (req as any)._convergedDb = converged;
    const { data: dbData } = converged;
    const usersList =
      Array.isArray(dbData?.users) && dbData.users.length > 0 ? dbData.users : DEFAULT_INITIAL_DATA.users;
    const liveUser = usersList.find((u: any) => u?.id === payload.userId);

    if (!liveUser || liveUser.isActive === false) {
      clearSessionCookie(res, req);
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'حساب کاربری غیرفعال یا حذف شده است. لطفاً مجدداً وارد سیستم شوید.',
      });
    }

    if (payload.pwSig && payload.pwSig !== computeSessionFingerprint(liveUser)) {
      clearSessionCookie(res, req);
      return res.status(401).json({
        success: false,
        code: 'SESSION_REVOKED',
        message: 'رمز عبور تغییر کرده است و نشست قبلی منقضی شد. لطفاً مجدداً وارد شوید.',
      });
    }

    (req as AuthenticatedRequest).authUser = {
      ...payload,
      username: String(liveUser.username || payload.username),
      role: String(liveUser.role || payload.role),
      permissions: normalizeUserPermissionsServer(liveUser.role, liveUser.permissions),
    };
    next();
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const readOnlyAccountantGuard: express.RequestHandler = async (req, res, next) => {
  try {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      return next();
    }
    const p = req.path;
    if (
      p === '/auth/login' ||
      p === '/auth/logout' ||
      p === '/auth/switch-user' ||
      p === '/auth/recovery/request-telegram' ||
      p === '/auth/recovery/confirm-telegram' ||
      p === '/telegram/webhook' ||
      p.startsWith('/peer-sync/') ||
      p.startsWith('/messages') ||
      p.startsWith('/public/invoice/')
    ) {
      return next();
    }

    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) return next();

    if (isReadOnlyRoleUser(authUser)) {
      return res.status(403).json({
        success: false,
        code: 'READ_ONLY_ACCOUNTANT',
        message: 'حساب کاربری با سطح دسترسی حسابدار فقط مجاز به مشاهده اطلاعات است و امکان ثبت، ویرایش یا حذف ندارد.',
      });
    }

    return next();
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const requireAdmin: express.RequestHandler = async (req, res, next) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }
    if (!isAdminUser(authUser)) {
      return res.status(403).json({
        success: false,
        message: 'این عملیات منحصراً برای مدیر سیستم مجاز است.',
      });
    }
    next();
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

export const requireAdminOrInventory: express.RequestHandler = async (req, res, next) => {
  try {
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser) {
      return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
    }
    if (!isAdminUser(authUser) && !authUser.permissions?.canManageInventory) {
      return res.status(403).json({
        success: false,
        message: 'این عملیات فقط برای مدیر سیستم یا مسئول انبار مجاز است.',
      });
    }
    next();
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

export function registerPublicAuthRoutes(app: express.Express, deps: AuthRouteDeps): { stopAuthCleanupTimer: () => void } {
  const adminRecoveryCodesMap = new Map<
    string,
    { codeHash: string; expiresAt: number; attempts: number; lastSentAt: number }
  >();

  const authCleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of adminRecoveryCodesMap.entries()) {
      if (now > v.expiresAt) {
        adminRecoveryCodesMap.delete(k);
      }
    }
    for (const [k, v] of loginAttemptsMap.entries()) {
      if ((v.lockedUntil > 0 && now > v.lockedUntil) || now - v.updatedAt > 15 * 60 * 1000) {
        loginAttemptsMap.delete(k);
      }
    }
  }, 5 * 60 * 1000);
  authCleanupTimer.unref();

  // 1.0 Public Auth Bootstrap (non-sensitive login screen branding & recovery availability only)
  app.get('/api/auth/bootstrap', async (_req, res) => {
    try {
      setNoCacheHeaders(res);
      const { data } = await getLatestConvergedDatabase();
      const s = data?.settings || {};
      const tgToken = sanitizeTelegramBotToken(s.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
      const tgChatId = String(s.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();
      res.json({
        success: true,
        requiresAuth: true,
        branding: {
          appName: s.appName || DEFAULT_INITIAL_DATA.settings.appName,
          storeName: s.storeName || DEFAULT_INITIAL_DATA.settings.storeName,
          tagline: s.tagline || DEFAULT_INITIAL_DATA.settings.tagline,
          showStoreEditionBadge: s.showStoreEditionBadge !== false,
        },
        recovery: {
          telegramEnabled: Boolean(tgToken && tgChatId),
        },
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  // 1.0.0a Public Admin Recovery Step 1: Send 6-digit OTP to configured Admin Telegram Chat
  app.post('/api/auth/recovery/request-telegram', authLoginLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const rawUsername = String(req.body?.username || 'admin').trim().toLowerCase();
      if (!rawUsername) {
        return res.status(400).json({ success: false, message: 'لطفاً نام کاربری ادمین را وارد نمایید.' });
      }

      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(
        serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN
      );
      const adminChatId = String(
        serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || ''
      ).trim();

      if (!botToken || !adminChatId) {
        return res.status(400).json({
          success: false,
          message: 'ربات تلگرام یا شناسه چت مدیر در سیستم پیکربندی نشده است. لطفاً از طریق ترمینال سرور (./reset-admin.sh) اقدام کنید.',
        });
      }

      const usersList =
        Array.isArray(dbData?.users) && dbData.users.length > 0 ? dbData.users : DEFAULT_INITIAL_DATA.users;

      const targetAdmin = usersList.find(
        (u: any) => String(u?.username || '').trim().toLowerCase() === rawUsername && isAdminUser(u)
      );

      const genericSuccessResponse = {
        success: true,
        expiresInSeconds: Math.floor(ADMIN_RECOVERY_TTL_MS / 1000),
        message: 'در صورت معتبر بودن نام کاربری مدیر، کد تأیید ۶ رقمی به تلگرام مدیر سیستم ارسال شد.',
      };

      if (!targetAdmin) {
        return res.json(genericSuccessResponse);
      }

      const existing = adminRecoveryCodesMap.get(rawUsername);
      const now = Date.now();
      if (existing && now - existing.lastSentAt < ADMIN_RECOVERY_COOLDOWN_MS) {
        return res.json(genericSuccessResponse);
      }

      const otpCode = String(crypto.randomInt(100000, 1000000));
      const storeName = escapeTelegramHtml(
        serverSettings?.storeName || serverSettings?.appName || 'سامانه فاکتور و انبارداری'
      );
      const safeUser = escapeTelegramHtml(targetAdmin.username || rawUsername);
      const tgMessage = [
        `🔐 <b>کد بازیابی رمز عبور مدیر سیستم</b>`,
        `🏪 سامانه: <b>${storeName}</b>`,
        `👤 نام کاربری: <code>${safeUser}</code>`,
        ``,
        `🔑 کد تأیید ۶ رقمی شما:`,
        `<code>${otpCode}</code>`,
        ``,
        `⏱ اعتبار این کد <b>۵ دقیقه</b> است و فقط یک بار قابل استفاده می‌باشد.`,
        `⚠️ اگر این درخواست توسط شما انجام نشده، این پیام را نادیده بگیرید.`,
      ].join('\n');

      const tgResult = await deps.callTelegramApi('sendMessage', {
        token: botToken,
        body: {
          chat_id: adminChatId,
          text: tgMessage,
          parse_mode: 'HTML',
        },
      });

      if (!tgResult.ok || tgResult.data?.ok === false) {
        return res.status(502).json({
          success: false,
          message: 'ارسال پیام به تلگرام با خطا مواجه شد. لطفاً اتصال ربات تلگرام را بررسی کرده یا از دستور ./reset-admin.sh در ترمینال VPS استفاده کنید.',
        });
      }

      if (adminRecoveryCodesMap.size >= 200 && !adminRecoveryCodesMap.has(rawUsername)) {
        for (const [k, v] of adminRecoveryCodesMap.entries()) {
          if (now > v.expiresAt) adminRecoveryCodesMap.delete(k);
        }
        if (adminRecoveryCodesMap.size >= 200) {
          const oldestKey = adminRecoveryCodesMap.keys().next().value;
          if (oldestKey) adminRecoveryCodesMap.delete(oldestKey);
        }
      }
      adminRecoveryCodesMap.set(rawUsername, {
        codeHash: hashSecret(otpCode),
        expiresAt: now + ADMIN_RECOVERY_TTL_MS,
        attempts: 0,
        lastSentAt: now,
      });

      await recordServerActivityLog(req, {
        userId: targetAdmin.id,
        userName: targetAdmin.fullName || targetAdmin.username,
        userRole: targetAdmin.role,
        userRoleTitle: targetAdmin.roleTitle || 'مدیر سیستم',
        category: 'auth',
        actionType: 'password_recovery_request',
        actionTitle: 'درخواست کد بازیابی رمز مدیر',
        details: `ارسال کد تأیید ۶ رقمی بازیابی رمز عبور برای نام کاربری «${rawUsername}» به تلگرام`,
        severity: 'warning',
        entityType: 'user',
        entityId: targetAdmin.id,
        entityLabel: targetAdmin.username,
      });

      return res.json(genericSuccessResponse);
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'خطا در ارسال کد بازیابی به تلگرام.',
      });
    }
  });

  // 1.0.0b Public Admin Recovery Step 2: Verify OTP and set new scrypt-hashed admin password
  app.post('/api/auth/recovery/confirm-telegram', authLoginLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const rawUsername = String(req.body?.username || 'admin').trim().toLowerCase();
      const rawCode = normalizePersianDigitsServer(String(req.body?.code || '')).replace(/\s+/g, '');
      const rawNewPassword = String(req.body?.newPassword || '').trim();

      if (!rawUsername || !rawCode || !rawNewPassword) {
        return res.status(400).json({
          success: false,
          message: 'لطفاً نام کاربری، کد تأیید ۶ رقمی و رمز عبور جدید را کامل وارد نمایید.',
        });
      }

      if (rawNewPassword.length < 6) {
        return res.status(400).json({
          success: false,
          message: 'رمز عبور جدید باید حداقل ۶ کاراکتر باشد.',
        });
      }
      if (WEAK_PASSWORDS_SET.has(normalizePersianDigitsServer(rawNewPassword).toLowerCase())) {
        return res.status(400).json({
          success: false,
          message: 'استفاده از رمزهای ساده و پیش‌فرض مجاز نیست. لطفاً رمز قویتری انتخاب کنید.',
        });
      }

      const record = adminRecoveryCodesMap.get(rawUsername);
      if (!record || Date.now() > record.expiresAt) {
        adminRecoveryCodesMap.delete(rawUsername);
        return res.status(400).json({
          success: false,
          message: 'کد تأیید منقضی شده یا نامعتبر است. لطفاً مجدداً درخواست ارسال کد دهید.',
        });
      }

      if (!verifySecret(rawCode, record.codeHash)) {
        record.attempts += 1;
        if (record.attempts >= ADMIN_RECOVERY_MAX_ATTEMPTS) {
          adminRecoveryCodesMap.delete(rawUsername);
          return res.status(429).json({
            success: false,
            message: 'تعداد تلاش‌های اشتباه بیش از حد مجاز شد. کد قبلی باطل گردید؛ لطفاً کد جدید دریافت کنید.',
          });
        }
        adminRecoveryCodesMap.set(rawUsername, record);
        return res.status(401).json({
          success: false,
          message: `کد تأیید اشتباه است. (${toPersianDigitsServer(ADMIN_RECOVERY_MAX_ATTEMPTS - record.attempts)} تلاش باقی‌مانده)`,
        });
      }

      adminRecoveryCodesMap.delete(rawUsername);

      const newHash = hashSecret(rawNewPassword);
      let updatedAdminName = rawUsername;

      await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const users =
          Array.isArray(currentDb.users) && currentDb.users.length > 0
            ? [...currentDb.users]
            : [...DEFAULT_INITIAL_DATA.users];

        const idx = users.findIndex(
          (u: any) => String(u?.username || '').trim().toLowerCase() === rawUsername && isAdminUser(u)
        );
        if (idx === -1) {
          throw new Error('حساب مدیر با این نام کاربری یافت نشد.');
        }

        updatedAdminName = users[idx].fullName || users[idx].username;
        users[idx] = {
          ...users[idx],
          password: newHash,
          pin: newHash,
          isActive: true,
        };

        const nextRev = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
        const nowIso = new Date().toISOString();
        const nextDb: any = {
          ...currentDb,
          users,
          revision: nextRev,
          updatedAt: nowIso,
          lastUpdated: Date.now(),
        };
        appendLogToDbObject(nextDb, req, {
          userId: users[idx].id,
          userName: updatedAdminName,
          userRole: users[idx].role,
          userRoleTitle: users[idx].roleTitle || 'مدیر سیستم',
          category: 'auth',
          actionType: 'password_recovery_reset',
          actionTitle: 'بازنشانی رمز مدیر از طریق تلگرام',
          details: `تغییر و بازنشانی رمز عبور حساب مدیر «${updatedAdminName}» (${rawUsername}) با تأیید کد تلگرام`,
          severity: 'critical',
          entityType: 'user',
          entityId: users[idx].id,
          entityLabel: rawUsername,
        });
        await writeDatabaseAsync(nextDb, false, false);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(nextDb);
        }
      });

      for (const key of Array.from(loginAttemptsMap.keys())) {
        if (key.endsWith(`:${rawUsername}`)) {
          loginAttemptsMap.delete(key);
        }
      }

      console.log(`[Security Recovery] Admin password reset via Telegram OTP for user: ${rawUsername} (${updatedAdminName})`);
      return res.json({
        success: true,
        message: 'رمز عبور مدیر با موفقیت بازنشانی شد. اکنون می‌توانید با رمز جدید وارد شوید.',
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message || 'خطا در ثبت رمز عبور جدید.',
      });
    }
  });

  // 1.0.1 Public Login Endpoint with server-side scrypt verification & brute-force lockout
  app.post('/api/auth/login', authLoginLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const rawUsername = String(req.body?.username || '').trim().toLowerCase();
      const rawPassword = String(req.body?.password || '').trim();

      if (!rawUsername || !rawPassword) {
        return res.status(400).json({
          success: false,
          message: 'لطفاً نام کاربری و رمز عبور را وارد نمایید.',
        });
      }

      const attemptKey = getLoginAttemptKey(req, rawUsername);
      const lockedSeconds = checkLoginLockout(attemptKey);
      if (lockedSeconds > 0) {
        return res.status(429).json({
          success: false,
          retryAfterSeconds: lockedSeconds,
          message: `به دلیل ۵ تلاش ناموفق پیاپی، دسترسی ورود به مدت ${toPersianDigitsServer(lockedSeconds)} ثانیه مسدود است.`,
        });
      }

      const { data: dbData } = await getLatestConvergedDatabase();
      const usersList =
        Array.isArray(dbData?.users) && dbData.users.length > 0 ? dbData.users : DEFAULT_INITIAL_DATA.users;

      const matchedUser = usersList.find(
        (u: any) => String(u?.username || '').trim().toLowerCase() === rawUsername
      );

      if (!matchedUser) {
        const fail = recordFailedLoginAttempt(attemptKey);
        await recordServerActivityLog(req, {
          userId: 'unknown',
          userName: `کاربر ناشناس (${rawUsername})`,
          userRole: 'unknown',
          category: 'auth',
          actionType: fail.lockedSeconds > 0 ? 'failed_login_lockout' : 'failed_login',
          actionTitle: fail.lockedSeconds > 0 ? 'مسدودسازی موقت ورود به سامانه' : 'تلاش ناموفق برای ورود',
          details:
            fail.lockedSeconds > 0
              ? `مسدودسازی ۶۰ ثانیه‌ای به دلیل ۵ تلاش ناموفق با نام کاربری نامعتبر «${rawUsername}»`
              : `تلاش ناموفق ورود با نام کاربری یافت‌نشده «${rawUsername}» (${toPersianDigitsServer(fail.attemptsLeft)} تلاش باقی‌مانده)`,
          severity: fail.lockedSeconds > 0 ? 'critical' : 'warning',
        });
        return res.status(fail.lockedSeconds > 0 ? 429 : 401).json({
          success: false,
          attemptsLeft: fail.attemptsLeft,
          retryAfterSeconds: fail.lockedSeconds,
          message:
            fail.lockedSeconds > 0
              ? 'به دلیل ۵ تلاش ناموفق پیاپی، دسترسی ورود موقتاً به مدت ۶۰ ثانیه مسدود گردید.'
              : `نام کاربری یا رمز عبور اشتباه است. (${toPersianDigitsServer(fail.attemptsLeft)} تلاش باقی‌مانده)`,
        });
      }

      if (matchedUser.isActive === false) {
        await recordServerActivityLog(req, {
          userId: matchedUser.id,
          userName: matchedUser.fullName || matchedUser.username,
          userRole: matchedUser.role,
          userRoleTitle: matchedUser.roleTitle,
          category: 'auth',
          actionType: 'failed_login',
          actionTitle: 'تلاش ورود به حساب غیرفعال',
          details: `جلوگیری از ورود حساب کاربری غیرفعال «${matchedUser.fullName || matchedUser.username}» (${matchedUser.username})`,
          severity: 'warning',
        });
        return res.status(403).json({
          success: false,
          message: 'این حساب کاربری غیرفعال شده است. لطفاً با مدیر سیستم تماس بگیرید.',
        });
      }

      const isPasswordMatch = verifyUserPasswordServer(matchedUser, rawPassword);

      if (!isPasswordMatch) {
        const fail = recordFailedLoginAttempt(attemptKey);
        await recordServerActivityLog(req, {
          userId: matchedUser.id,
          userName: matchedUser.fullName || matchedUser.username,
          userRole: matchedUser.role,
          userRoleTitle: matchedUser.roleTitle,
          category: 'auth',
          actionType: fail.lockedSeconds > 0 ? 'failed_login_lockout' : 'failed_login',
          actionTitle: fail.lockedSeconds > 0 ? 'قفل شدن ورود به دلیل رمز اشتباه' : 'ورود ناموفق (رمز عبور نادرست)',
          details:
            fail.lockedSeconds > 0
              ? `مسدودسازی موقت ورود حساب «${matchedUser.fullName || matchedUser.username}» (${matchedUser.username}) پس از ۵ بار رمز اشتباه`
              : `وارد کردن رمز عبور اشتباه برای «${matchedUser.fullName || matchedUser.username}» (${toPersianDigitsServer(fail.attemptsLeft)} تلاش باقی‌مانده)`,
          severity: fail.lockedSeconds > 0 ? 'critical' : 'warning',
        });
        return res.status(fail.lockedSeconds > 0 ? 429 : 401).json({
          success: false,
          attemptsLeft: fail.attemptsLeft,
          retryAfterSeconds: fail.lockedSeconds,
          message:
            fail.lockedSeconds > 0
              ? 'به دلیل ۵ تلاش ناموفق پیاپی، دسترسی ورود موقتاً به مدت ۶۰ ثانیه مسدود گردید.'
              : `نام کاربری یا رمز عبور اشتباه است. (${toPersianDigitsServer(fail.attemptsLeft)} تلاش باقی‌مانده)`,
        });
      }

      clearLoginAttempts(attemptKey);

      await enqueueDbWrite(async () => {
        const { data: latestDb } = await getLatestConvergedDatabase(true);
        const hashedResult = !isHashedSecret(matchedUser.password)
          ? ensureUsersPasswordsHashed(latestDb.users || [])
          : { changed: false, users: latestDb.users };
        if (hashedResult.changed) {
          latestDb.users = hashedResult.users;
        }
        appendLogToDbObject(latestDb, req, {
          userId: matchedUser.id,
          userName: matchedUser.fullName || matchedUser.username,
          userRole: matchedUser.role,
          userRoleTitle: matchedUser.roleTitle,
          category: 'auth',
          actionType: 'login',
          actionTitle: 'ورود موفق به سامانه',
          details: `ورود موفق کاربر «${matchedUser.fullName || matchedUser.username}» (${matchedUser.username}) با نقش ${matchedUser.roleTitle || matchedUser.role}`,
          severity: 'info',
          entityType: 'user',
          entityId: matchedUser.id,
          entityLabel: matchedUser.username,
        });
        if (hashedResult.changed) {
          latestDb.revision = (typeof latestDb.revision === 'number' ? latestDb.revision : 1) + 1;
        }
        latestDb.updatedAt = new Date().toISOString();
        await writeDatabaseAsync(latestDb, true, false);
        if (getPostgresStatus().connected) {
          saveStateToPostgres(latestDb).catch(() => {});
        }
      }).catch(() => {});

      const token = signSessionToken(matchedUser);
      setSessionCookie(req, res, token);

      return res.json({
        success: true,
        token,
        user: sanitizeUserForClient(matchedUser),
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // 1.0.2 Public Logout Endpoint (logs authenticated user logout cleanly before clearing cookie)
  app.post('/api/auth/logout', async (req, res) => {
    setNoCacheHeaders(res);
    try {
      const token = extractAuthToken(req);
      const payload = verifySessionToken(token);
      if (payload) {
        const { data: dbData } = await getLatestConvergedDatabase();
        const liveUser = (dbData?.users || []).find((u: any) => u.id === payload.userId);
        await recordServerActivityLog(req, {
          userId: payload.userId,
          userName: liveUser?.fullName || payload.username,
          userRole: liveUser?.role || payload.role,
          userRoleTitle: liveUser?.roleTitle,
          category: 'auth',
          actionType: 'logout',
          actionTitle: 'خروج از حساب کاربری',
          details: `خروج کاربر «${liveUser?.fullName || payload.username}» (${payload.username}) از سامانه`,
          severity: 'info',
          entityType: 'user',
          entityId: payload.userId,
          entityLabel: payload.username,
        });
      }
    } catch {
      // Do not block logout if logging fails
    }
    const authHeader = req.headers.authorization;
    const bearerToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME] || '';
    if (!bearerToken || !cookieToken || bearerToken === cookieToken) {
      clearSessionCookie(res, req);
    }
    res.json({ success: true });
  });

  return {
    stopAuthCleanupTimer: () => clearInterval(authCleanupTimer),
  };
}

export function registerAuthenticatedAuthRoutes(app: express.Express): void {
  // 1.0.4 Authenticated Session Verification Endpoint
  app.get('/api/auth/me', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser!;
      const { data: dbData } = await getRequestConvergedDatabase(req);
      const liveUser = (dbData?.users || []).find((u: any) => u.id === authUser.userId);
      if (!liveUser || liveUser.isActive === false) {
        clearSessionCookie(res, req);
        return res.status(401).json({
          success: false,
          code: 'UNAUTHORIZED',
          message: 'حساب کاربری غیرفعال یا حذف شده است.',
        });
      }
      const refreshedToken = signSessionToken(liveUser);
      setSessionCookie(req, res, refreshedToken);
      return res.json({
        success: true,
        token: refreshedToken,
        user: sanitizeUserForClient(liveUser),
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  // 1.0.5 Authenticated Switch-User Endpoint
  app.post('/api/auth/switch-user', authLoginLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser!;
      const { targetUserId, username, password, directAdminSwitch } = req.body || {};

      const { data: dbData } = await getLatestConvergedDatabase();
      const usersList = Array.isArray(dbData?.users) ? dbData.users : DEFAULT_INITIAL_DATA.users;
      const callerUser = usersList.find((u: any) => u.id === authUser.userId);
      const callerIsAdmin = Boolean(callerUser && callerUser.isActive !== false && callerUser.role === 'admin');

      let targetUser: any = null;
      if (targetUserId) {
        targetUser = usersList.find((u: any) => u.id === targetUserId);
      } else if (username) {
        const cleanU = String(username).trim().toLowerCase();
        targetUser = usersList.find((u: any) => String(u?.username || '').trim().toLowerCase() === cleanU);
      }

      if (!targetUser) {
        return res.status(401).json({ success: false, message: 'نام کاربری یا رمز عبور اشتباه است.' });
      }
      if (targetUser.isActive === false) {
        return res.status(403).json({ success: false, message: 'این حساب کاربری غیرفعال است.' });
      }

      if (directAdminSwitch === true) {
        if (!callerIsAdmin) {
          return res.status(403).json({ success: false, message: 'فقط مدیر کل مجاز به تغییر مستقیم نشست است.' });
        }
      } else {
        const rawPass = String(password || '').trim();
        const attemptKey = getLoginAttemptKey(req, targetUser.username || String(targetUserId || 'switch'));
        const lockedSeconds = checkLoginLockout(attemptKey);
        if (lockedSeconds > 0) {
          return res.status(429).json({
            success: false,
            retryAfterSeconds: lockedSeconds,
            message: `به دلیل تلاش‌های ناموفق پیاپی، ورود به مدت ${toPersianDigitsServer(lockedSeconds)} ثانیه قفل است.`,
          });
        }

        const matchesTarget = verifyUserPasswordServer(targetUser, rawPass);
        const matchesCallerAdmin =
          callerIsAdmin && callerUser ? verifyUserPasswordServer(callerUser, rawPass) : false;

        if (!matchesTarget && !matchesCallerAdmin) {
          const fail = recordFailedLoginAttempt(attemptKey);
          await recordServerActivityLog(req, {
            userId: targetUser.id,
            userName: targetUser.fullName || targetUser.username,
            userRole: targetUser.role,
            userRoleTitle: targetUser.roleTitle,
            category: 'auth',
            actionType: fail.lockedSeconds > 0 ? 'failed_login_lockout' : 'failed_login',
            actionTitle: fail.lockedSeconds > 0 ? 'قفل موقت تعویض کاربر' : 'تلاش ناموفق برای تعویض کاربر',
            details: `رمز عبور اشتباه هنگام تعویض نشست به کاربر «${targetUser.fullName || targetUser.username}» توسط «${callerUser?.fullName || authUser.username}»`,
            severity: fail.lockedSeconds > 0 ? 'critical' : 'warning',
          });
          return res.status(fail.lockedSeconds > 0 ? 429 : 401).json({
            success: false,
            attemptsLeft: fail.attemptsLeft,
            retryAfterSeconds: fail.lockedSeconds,
            message:
              fail.lockedSeconds > 0
                ? 'به دلیل ۵ تلاش ناموفق پیاپی، ورود به مدت ۶۰ ثانیه قفل گردید.'
                : `رمز عبور وارد شده نادرست است. (${toPersianDigitsServer(fail.attemptsLeft)} تلاش باقی‌مانده)`,
          });
        }
        clearLoginAttempts(attemptKey);
      }

      await recordServerActivityLog(req, {
        userId: targetUser.id,
        userName: targetUser.fullName || targetUser.username,
        userRole: targetUser.role,
        userRoleTitle: targetUser.roleTitle,
        category: 'auth',
        actionType: 'switch_user',
        actionTitle: directAdminSwitch ? 'تغییر مستقیم نشست کاربر توسط مدیر' : 'ورود / تعویض نشست کاربری',
        details: `تغییر کاربر فعال از «${callerUser?.fullName || authUser.username}» به «${targetUser.fullName || targetUser.username}» (${targetUser.roleTitle || targetUser.role})`,
        severity: directAdminSwitch ? 'warning' : 'info',
        entityType: 'user',
        entityId: targetUser.id,
        entityLabel: targetUser.username,
      });

      const token = signSessionToken(targetUser);
      setSessionCookie(req, res, token);
      return res.json({
        success: true,
        token,
        user: sanitizeUserForClient(targetUser),
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });
}
